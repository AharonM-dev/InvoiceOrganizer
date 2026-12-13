#!/usr/bin/env python3
"""Repository hygiene check for pull requests.

Checks a pull request against a shared policy:
  - branch-name:      the head branch name has no forbidden substring;
  - ai-attribution:   commit messages, the PR title and the PR body carry no
                      attribution trailers or footers;
  - forbidden-paths:  the PR diff adds or changes no forbidden path;
  - settings-secrets: no added line in a settings file sets a secret key to a
                      non-empty value;
  - author-email:     every commit author email has the required suffix.

The policy is one line of canonical JSON, read from --policy-file or from
the HYGIENE_POLICY environment variable (an Actions secret in CI). When it
comes from the environment, HYGIENE_POLICY_SHA256 (a repository variable) must
hold the lowercase sha256 hex of exactly those bytes; with --policy-file the
hash is checked only when --policy-sha256 is given.

The policy is never printed, in full or in part, including on errors: a
failure names the rule id and the offending item (a branch, a commit, a path),
never the pattern that matched, and a policy error names only the problem, the
error class and the rule id. Any problem with the policy fails closed (exit 2).

Exit codes: 0 clean, 1 violations found, 2 policy or runtime error.

Local use:
  python .github/scripts/repo_hygiene.py --base origin/main --head HEAD \
      --policy-file policy.json [--branch NAME] [--title T] [--body B]
In CI the branch, title and body come from HEAD_REF, PR_TITLE and PR_BODY.

Python standard library only.
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field

SUPPORTED_VERSIONS = {2}

# Every rule this checker enforces, with the fields it needs and their types.
# A policy that lacks one of these rules, or carries a rule this checker does
# not know, is rejected: the check fails closed instead of skipping a rule.
RULE_FIELDS: dict[str, dict[str, type]] = {
    "branch-name": {"forbidden_substrings": list},
    "ai-attribution": {"patterns": list, "flags": str},
    "forbidden-paths": {"patterns": list, "exceptions": list},
    "settings-secrets": {"file_glob": str, "added_line_pattern": str, "flags": str},
    "author-email": {"required_suffix": str, "case_insensitive": bool},
}
# Fields that may be absent; the value here is the default.
OPTIONAL_FIELDS: dict[tuple[str, str], object] = {
    ("ai-attribution", "flags"): "",
    ("forbidden-paths", "exceptions"): [],
    ("settings-secrets", "flags"): "",
    ("author-email", "case_insensitive"): False,
}
# Fields that may hold an empty value.
MAY_BE_EMPTY = {"flags", "exceptions"}
REGEX_FLAGS = {"i": re.IGNORECASE}

GIT_TIMEOUT_SECONDS = 60


class PolicyError(Exception):
    """The policy is missing or invalid. The message never quotes policy content."""


@dataclass(frozen=True)
class PathException:
    """Paths with one of these basenames are exempt from these patterns only."""

    basenames: frozenset[str]
    exempt_from: frozenset[str]


@dataclass
class Policy:
    version: int
    forbidden_substrings: list[str]
    attribution_res: list[re.Pattern[str]]
    forbidden_path_globs: list[str]
    path_exceptions: list[PathException]
    settings_glob: str
    settings_line_re: re.Pattern[str]
    required_email_suffix: str
    email_case_insensitive: bool


@dataclass
class Report:
    violations: list[tuple[str, str]] = field(default_factory=list)

    def add(self, rule_id: str, item: str) -> None:
        self.violations.append((rule_id, item))


# --------------------------------------------------------------------------
# Policy loading and validation
# --------------------------------------------------------------------------


_SHA256_RE = re.compile(r"[0-9a-f]{64}")


def _decode_text(raw: str) -> object:
    text = raw.strip()
    if not text:
        raise PolicyError("the policy is missing or empty")
    try:
        return json.loads(text)
    except ValueError as error:  # JSONDecodeError; its message would quote the text
        raise PolicyError(f"the policy is not valid JSON ({type(error).__name__})") from None


def verify_sha256(text: str, expected: str | None) -> None:
    """Fail unless expected is the lowercase sha256 hex of the policy bytes.

    Surrounding whitespace is ignored on both sides: the canonical value has
    none, so this only tolerates a newline added when the value was stored.
    """
    expected = (expected or "").strip()
    if not expected:
        raise PolicyError("the policy hash HYGIENE_POLICY_SHA256 is missing or empty")
    if not _SHA256_RE.fullmatch(expected):
        raise PolicyError("the policy hash is not a lowercase sha256 hex digest")
    actual = hashlib.sha256(text.strip().encode("utf-8")).hexdigest()
    if actual != expected:
        raise PolicyError("the policy does not match its hash HYGIENE_POLICY_SHA256")


def _compile(rule_id: str, what: str, pattern: str, flags: int) -> re.Pattern[str]:
    try:
        return re.compile(pattern, flags)
    except re.error as error:  # its message can quote the pattern
        raise PolicyError(f"rule {rule_id}: {what} is not a valid regex ({type(error).__name__})") from None


def parse_policy(doc: object) -> Policy:
    """Validate a policy document and compile it.

    Accepts the CI policy (the rules whose layers include "ci", as built by the
    sync script) and also a full shared policy file, from which it keeps only
    the rules whose layers include "ci".
    """
    if not isinstance(doc, dict):
        raise PolicyError("the policy is not a JSON object")
    version = doc.get("version")
    if isinstance(version, bool) or not isinstance(version, int) or version not in SUPPORTED_VERSIONS:
        raise PolicyError("the policy version is missing or not supported")
    sha = doc.get("source_sha256")
    if sha is not None and not (isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{64}", sha)):
        raise PolicyError("source_sha256 is not a sha256 hex digest")
    rules = doc.get("rules")
    if not isinstance(rules, list):
        raise PolicyError("the policy has no rules list")

    by_id: dict[str, dict] = {}
    for index, rule in enumerate(rules):
        if not isinstance(rule, dict) or not isinstance(rule.get("id"), str):
            raise PolicyError(f"rule #{index + 1} has no id")
        layers = rule.get("layers")
        if layers is not None and not isinstance(layers, list):
            raise PolicyError(f"rule {rule['id']}: field layers has the wrong type")
        if layers is not None and "ci" not in layers:
            continue  # a full shared policy: rules for other layers are not ours
        rule_id = rule["id"]
        if rule_id not in RULE_FIELDS:
            raise PolicyError(f"rule {rule_id} is not known to this checker")
        if rule_id in by_id:
            raise PolicyError(f"rule {rule_id} appears twice")
        by_id[rule_id] = rule

    for rule_id, fields in RULE_FIELDS.items():
        rule = by_id.get(rule_id)
        if rule is None:
            raise PolicyError(f"required rule {rule_id} is missing")
        for name, kind in fields.items():
            value = rule.get(name, OPTIONAL_FIELDS.get((rule_id, name)))
            if not isinstance(value, kind):
                raise PolicyError(f"rule {rule_id}: field {name} is missing or has the wrong type")
            if name in MAY_BE_EMPTY:
                continue
            if kind is list and (not value or not all(isinstance(v, str) and v for v in value)):
                raise PolicyError(f"rule {rule_id}: field {name} must be a non-empty list of non-empty strings")
            if kind is str and not value:
                raise PolicyError(f"rule {rule_id}: field {name} is empty")

    attribution = by_id["ai-attribution"]
    attribution_flags = _regex_flags("ai-attribution", attribution.get("flags", ""))
    attribution_res = [
        _compile("ai-attribution", f"pattern #{i + 1}", p, attribution_flags)
        for i, p in enumerate(attribution["patterns"])
    ]
    settings = by_id["settings-secrets"]
    settings_line_re = _compile(
        "settings-secrets",
        "added_line_pattern",
        settings["added_line_pattern"],
        _regex_flags("settings-secrets", settings.get("flags", "")),
    )
    paths = by_id["forbidden-paths"]
    globs = [p.lower() for p in paths["patterns"]]
    email = by_id["author-email"]
    case_insensitive = email.get("case_insensitive", False)
    suffix = email["required_suffix"]

    return Policy(
        version=version,
        forbidden_substrings=[s.lower() for s in by_id["branch-name"]["forbidden_substrings"]],
        attribution_res=attribution_res,
        forbidden_path_globs=globs,
        path_exceptions=_path_exceptions(paths.get("exceptions", []), set(globs)),
        settings_glob=settings["file_glob"].lower(),
        settings_line_re=settings_line_re,
        required_email_suffix=suffix.lower() if case_insensitive else suffix,
        email_case_insensitive=case_insensitive,
    )


def _regex_flags(rule_id: str, letters: str) -> int:
    flags = 0
    for letter in letters:
        if letter not in REGEX_FLAGS:
            raise PolicyError(f"rule {rule_id}: unknown regex flag")
        flags |= REGEX_FLAGS[letter]
    return flags


def _path_exceptions(items: list, globs: set[str]) -> list[PathException]:
    """Validate forbidden-paths exceptions. Each names basenames and the patterns they are exempt from."""
    result = []
    for index, item in enumerate(items):
        where = f"rule forbidden-paths: exception #{index + 1}"
        if not isinstance(item, dict):
            raise PolicyError(f"{where} is not an object")
        parts = {}
        for name in ("basenames", "exempt_from"):
            value = item.get(name)
            if not isinstance(value, list) or not value or not all(isinstance(v, str) and v for v in value):
                raise PolicyError(f"{where}: field {name} must be a non-empty list of non-empty strings")
            parts[name] = frozenset(v.lower() for v in value)
        if any("/" in b or "\\" in b for b in parts["basenames"]):
            raise PolicyError(f"{where}: a basename holds a path separator")
        if not parts["exempt_from"] <= globs:
            raise PolicyError(f"{where}: exempt_from names a pattern that is not in patterns")
        result.append(PathException(parts["basenames"], parts["exempt_from"]))
    return result


def load_policy(text: str | None, expected_sha256: str | None = None, require_hash: bool = False) -> Policy:
    """Parse the policy text. With require_hash, the hash must be given and match."""
    if text is None or not text.strip():
        raise PolicyError("the policy is missing or empty")
    if require_hash or expected_sha256:
        verify_sha256(text, expected_sha256)
    return parse_policy(_decode_text(text))


# --------------------------------------------------------------------------
# Atom checks: one value against one rule. Shared by the PR check and tests.
# --------------------------------------------------------------------------


def branch_denied(policy: Policy, branch: str) -> bool:
    lowered = branch.lower()
    return any(s in lowered for s in policy.forbidden_substrings)


def attribution_denied(policy: Policy, text: str) -> bool:
    return any(r.search(text) for r in policy.attribution_res)


def path_denied(policy: Policy, path: str) -> bool:
    """Denied when any pattern matches, unless an exception lists that pattern and the basename."""
    lowered = path.replace("\\", "/").lower()
    basename = lowered.rsplit("/", 1)[-1]
    exempt = set()
    for exception in policy.path_exceptions:
        if basename in exception.basenames:
            exempt |= exception.exempt_from
    return any(fnmatch.fnmatchcase(lowered, g) for g in policy.forbidden_path_globs if g not in exempt)


def is_settings_file(policy: Policy, path: str) -> bool:
    return fnmatch.fnmatchcase(path.replace("\\", "/").lower(), policy.settings_glob)


def settings_line_denied(policy: Policy, diff_line: str) -> bool:
    """diff_line is one line of a unified diff, with its leading +, - or space."""
    return diff_line.startswith("+") and bool(policy.settings_line_re.search(diff_line))


def email_denied(policy: Policy, email: str) -> bool:
    email = email.strip()
    if policy.email_case_insensitive:
        email = email.lower()
    return not email.endswith(policy.required_email_suffix)


_ATOMS = {
    "branch-name": branch_denied,
    "ai-attribution": attribution_denied,
    "forbidden-paths": path_denied,
    "settings-secrets": settings_line_denied,
    "author-email": email_denied,
}

_default_policy: Policy | None = None


def set_policy(policy: Policy | None) -> None:
    """Set the policy that check_atom uses when none is passed."""
    global _default_policy
    _default_policy = policy


def check_atom(rule_id: str, value: str, policy: Policy | None = None) -> str:
    """Classify one value under one rule: "deny" or "allow".

    The policy is the one passed in, else the one given to set_policy(), else
    the one in the HYGIENE_POLICY environment variable. An unknown rule id or
    a missing policy raises an error instead of answering "allow".
    """
    if rule_id not in _ATOMS:
        raise KeyError(f"unknown rule id: {rule_id}")
    if policy is None:
        policy = _default_policy
    if policy is None:
        policy = load_policy(os.environ.get("HYGIENE_POLICY"))
    return "deny" if _ATOMS[rule_id](policy, value) else "allow"


# --------------------------------------------------------------------------
# Git helpers
# --------------------------------------------------------------------------


def _git(*args: str) -> str:
    result = subprocess.run(
        ["git", "-c", "core.quotepath=false", *args],
        capture_output=True,
        timeout=GIT_TIMEOUT_SECONDS,
        check=False,
    )
    if result.returncode != 0:
        # git's own message names refs, not policy content.
        detail = result.stderr.decode("utf-8", "replace").strip().splitlines()
        raise RuntimeError(f"git {args[0]} failed: {detail[-1] if detail else result.returncode}")
    return result.stdout.decode("utf-8", "replace")


def pr_commits(base: str, head: str) -> list[tuple[str, str, str]]:
    """(sha, author email, message) for every commit in base..head."""
    out = _git("log", "-z", "--format=%H%x1f%ae%x1f%B", f"{base}..{head}")
    commits = []
    for record in out.split("\0"):
        if not record.strip():
            continue
        sha, email, message = (record.split("\x1f", 2) + ["", ""])[:3]
        commits.append((sha.strip(), email.strip(), message))
    return commits


def pr_paths(base: str, head: str) -> list[str]:
    """Paths the PR adds or changes (deletions excluded), from the merge base."""
    out = _git("diff", "--name-only", "-z", "--no-renames", "--diff-filter=d", f"{base}...{head}")
    return [p for p in out.split("\0") if p]


_HUNK_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")


def settings_violations(policy: Policy, diff_text: str) -> list[str]:
    """Locations (path:line) of added settings lines that set a secret value."""
    found = []
    path = None
    new_line = 0
    in_hunk = False
    for line in diff_text.splitlines():
        if line.startswith("diff --git "):
            path, in_hunk = None, False
            continue
        if not in_hunk and line.startswith("+++ "):
            target = line[4:]
            path = target[2:] if target.startswith("b/") else None
            continue
        match = _HUNK_RE.match(line)
        if match:
            in_hunk = True
            new_line = int(match.group(1))
            continue
        if not in_hunk or path is None:
            continue
        if line.startswith("+"):
            if is_settings_file(policy, path) and settings_line_denied(policy, line):
                found.append(f"{path}:{new_line}")
            new_line += 1
        elif line.startswith(" "):
            new_line += 1
    return found


def pr_settings_diff(base: str, head: str) -> str:
    return _git("diff", "-U0", "--no-renames", "--diff-filter=d", "--no-color", f"{base}...{head}")


# --------------------------------------------------------------------------
# The PR check
# --------------------------------------------------------------------------


def check_pull_request(policy: Policy, base: str, head: str, branch: str, title: str, body: str) -> Report:
    report = Report()

    if branch and branch_denied(policy, branch):
        report.add("branch-name", f"branch {branch}")
    if title and attribution_denied(policy, title):
        report.add("ai-attribution", "PR title")
    if body and attribution_denied(policy, body):
        report.add("ai-attribution", "PR body")

    for sha, email, message in pr_commits(base, head):
        if attribution_denied(policy, message):
            report.add("ai-attribution", f"commit {sha[:7]} message")
        if email_denied(policy, email):
            report.add("author-email", f"commit {sha[:7]} author email")

    for path in pr_paths(base, head):
        if path_denied(policy, path):
            report.add("forbidden-paths", path)

    for location in settings_violations(policy, pr_settings_diff(base, head)):
        report.add("settings-secrets", location)

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Repository hygiene check for a pull request.")
    parser.add_argument("--base", required=True, help="base commit or ref, e.g. origin/main")
    parser.add_argument("--head", required=True, help="head commit or ref, e.g. HEAD")
    parser.add_argument("--policy-file", help="policy JSON file (default: the HYGIENE_POLICY environment variable)")
    parser.add_argument("--policy-sha256", help="expected sha256 of the policy file (optional with --policy-file)")
    parser.add_argument("--branch", help="head branch name (default: HEAD_REF)")
    parser.add_argument("--title", help="PR title (default: PR_TITLE)")
    parser.add_argument("--body", help="PR body (default: PR_BODY)")
    args = parser.parse_args(argv)

    try:
        if args.policy_file:
            with open(args.policy_file, encoding="utf-8") as handle:
                text = handle.read()
            policy = load_policy(text, args.policy_sha256)
        else:
            policy = load_policy(
                os.environ.get("HYGIENE_POLICY"),
                os.environ.get("HYGIENE_POLICY_SHA256"),
                require_hash=True,
            )
    except PolicyError as error:
        print(f"repo hygiene: policy error: {error}")
        return 2
    except Exception as error:  # never let a traceback quote the policy
        print(f"repo hygiene: policy error: the policy cannot be read ({type(error).__name__})")
        return 2

    branch = args.branch if args.branch is not None else os.environ.get("HEAD_REF", "")
    title = args.title if args.title is not None else os.environ.get("PR_TITLE", "")
    body = args.body if args.body is not None else os.environ.get("PR_BODY", "")
    if not branch:
        if os.environ.get("GITHUB_ACTIONS") == "true":
            print("repo hygiene: error: the head branch name is missing")
            return 2
        print("repo hygiene: note: no branch name given, branch-name not checked")

    try:
        report = check_pull_request(policy, args.base, args.head, branch, title, body)
    except (RuntimeError, subprocess.TimeoutExpired, OSError) as error:
        print(f"repo hygiene: error: {error}")
        return 2
    except Exception as error:  # never let a traceback quote the policy
        print(f"repo hygiene: internal error ({type(error).__name__})")
        return 2

    if not report.violations:
        print("repo hygiene: OK")
        return 0
    print(f"repo hygiene: {len(report.violations)} problem(s) found")
    for rule_id, item in report.violations:
        print(f"  {rule_id}: {item}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
