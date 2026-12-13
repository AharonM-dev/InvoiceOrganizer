"""Tests for repo_hygiene.py (standard library unittest).

Run:  python -m unittest discover -s .github/scripts -p "test_*.py" -v

Most tests use a made-up policy (FIXTURE below), not the project policy.
SharedPolicyExamplesTest checks every example of the shared policy file
against the checker. It runs when GATE_JSON points to that file and is
skipped otherwise (the file is not in this repository).
"""

from __future__ import annotations

import base64
import contextlib
import copy
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / "repo_hygiene.py"
sys.path.insert(0, str(HERE))

import repo_hygiene as rh  # noqa: E402

# A made-up policy with the same shape as the real one.
FIXTURE = {
    "version": 2,
    "source_sha256": "0" * 64,
    "rules": [
        {"id": "branch-name", "forbidden_substrings": ["robot"]},
        {
            "id": "ai-attribution",
            "patterns": ["made-by:\\s*robot", "built with \\[?robot"],
            "flags": "i",
        },
        {
            "id": "forbidden-paths",
            "patterns": [
                "*.db",
                "notes.txt", "*/notes.txt",
                "private/*", "*/private/*",
                ".env", "*/.env",
                ".env.*", "*/.env.*",
            ],
            "exceptions": [{"basenames": [".env.sample"], "exempt_from": [".env.*", "*/.env.*"]}],
        },
        {
            "id": "settings-secrets",
            "file_glob": "*appsettings*.json",
            "added_line_pattern": '^\\+.*"(Password)"\\s*:\\s*"[^"\\s]+',
            "flags": "i",
        },
        {"id": "author-email", "required_suffix": "@users.example.test", "case_insensitive": True},
    ],
}
GOOD_EMAIL = "dev@users.example.test"


def fixture_text(doc: dict | None = None) -> str:
    """Canonical form: sorted keys, compact separators, ASCII, one line."""
    return json.dumps(doc if doc is not None else FIXTURE, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def rule(doc: dict, rule_id: str) -> dict:
    return next(r for r in doc["rules"] if r["id"] == rule_id)


class SharedPolicyExamplesTest(unittest.TestCase):
    """Every example of every ci rule in the shared policy is classified as listed."""

    def setUp(self) -> None:
        path = os.environ.get("GATE_JSON")
        if not path:
            self.skipTest("GATE_JSON is not set")
        with open(path, encoding="utf-8") as handle:
            self.gate = json.load(handle)
        self.policy = rh.parse_policy(self.gate)

    def test_every_ci_rule_has_an_atom_check(self) -> None:
        ci_ids = {r["id"] for r in self.gate["rules"] if "ci" in r["layers"]}
        self.assertEqual(ci_ids, set(rh.RULE_FIELDS))

    def test_examples(self) -> None:
        count = 0
        for gate_rule in self.gate["rules"]:
            if "ci" not in gate_rule["layers"]:
                continue
            for expected in ("deny", "allow"):
                for value in gate_rule["examples"].get(expected, []):
                    with self.subTest(rule=gate_rule["id"], value=value):
                        self.assertEqual(rh.check_atom(gate_rule["id"], value, self.policy), expected)
                        count += 1
        self.assertGreater(count, 0)


class PolicyFailsClosedTest(unittest.TestCase):
    def assert_policy_error(self, text: str | None, expected: str) -> None:
        with self.assertRaises(rh.PolicyError) as caught:
            rh.load_policy(text)
        self.assertIn(expected, str(caught.exception))

    def broken(self, change) -> str:
        doc = copy.deepcopy(FIXTURE)
        change(doc)
        return json.dumps(doc)

    def test_valid_fixture_loads(self) -> None:
        policy = rh.load_policy(fixture_text())
        self.assertEqual(policy.version, 2)

    def test_missing_or_empty(self) -> None:
        self.assert_policy_error(None, "missing or empty")
        self.assert_policy_error("", "missing or empty")
        self.assert_policy_error("   \n", "missing or empty")

    def test_not_json_reports_only_the_error_class(self) -> None:
        self.assert_policy_error("{not json", "not valid JSON (JSONDecodeError)")
        self.assert_policy_error("@@@", "not valid JSON")
        self.assert_policy_error("[]", "not a JSON object")
        with self.assertRaises(rh.PolicyError) as caught:
            rh.load_policy('{"version": 1, "rules": [ "robot-secret-pattern" ')
        self.assertNotIn("robot", str(caught.exception))
        self.assertNotIn("line", str(caught.exception))  # no position details either

    def test_base64_is_not_accepted(self) -> None:
        self.assert_policy_error(base64.b64encode(fixture_text().encode()).decode(), "not valid JSON")

    def test_version(self) -> None:
        self.assert_policy_error(self.broken(lambda d: d.pop("version")), "version")
        self.assert_policy_error(self.broken(lambda d: d.update(version=1)), "version")  # v1 fails closed
        self.assert_policy_error(self.broken(lambda d: d.update(version=3)), "version")
        self.assert_policy_error(self.broken(lambda d: d.update(version="2")), "version")
        self.assert_policy_error(self.broken(lambda d: d.update(version=True)), "version")

    def test_bad_source_hash(self) -> None:
        self.assert_policy_error(self.broken(lambda d: d.update(source_sha256="abc")), "source_sha256")

    def test_missing_rule(self) -> None:
        for rule_id in rh.RULE_FIELDS:
            with self.subTest(rule=rule_id):
                text = self.broken(lambda d: d.update(rules=[r for r in d["rules"] if r["id"] != rule_id]))
                self.assert_policy_error(text, f"required rule {rule_id} is missing")

    def test_unknown_or_duplicate_rule(self) -> None:
        self.assert_policy_error(
            self.broken(lambda d: d["rules"].append({"id": "new-rule"})), "not known"
        )
        self.assert_policy_error(
            self.broken(lambda d: d["rules"].append(copy.deepcopy(d["rules"][0]))), "appears twice"
        )

    def test_rule_without_its_fields(self) -> None:
        for rule_id, fields in rh.RULE_FIELDS.items():
            for name in fields:
                if (rule_id, name) in rh.OPTIONAL_FIELDS:
                    continue
                with self.subTest(rule=rule_id, field=name):
                    text = self.broken(lambda d: rule(d, rule_id).pop(name))
                    self.assert_policy_error(text, f"rule {rule_id}: field {name}")

    def test_wrong_field_types(self) -> None:
        self.assert_policy_error(
            self.broken(lambda d: rule(d, "branch-name").update(forbidden_substrings="robot")), "wrong type"
        )
        self.assert_policy_error(
            self.broken(lambda d: rule(d, "forbidden-paths").update(patterns=[])), "non-empty list"
        )
        self.assert_policy_error(
            self.broken(lambda d: rule(d, "forbidden-paths").update(patterns=["", "*.db"])), "non-empty list"
        )
        self.assert_policy_error(
            self.broken(lambda d: rule(d, "author-email").update(required_suffix="")), "is empty"
        )

    def test_invalid_regex_does_not_quote_the_pattern(self) -> None:
        bad = "made-by:(unclosed"
        with self.assertRaises(rh.PolicyError) as caught:
            rh.load_policy(self.broken(lambda d: rule(d, "ai-attribution")["patterns"].append(bad)))
        # re.error is named PatternError from Python 3.13.
        self.assertRegex(str(caught.exception), r"pattern #3 is not a valid regex \((error|PatternError)\)$")
        self.assertNotIn(bad, str(caught.exception))
        self.assert_policy_error(
            self.broken(lambda d: rule(d, "settings-secrets").update(added_line_pattern="([")),
            "added_line_pattern is not a valid regex",
        )

    def test_unknown_flag(self) -> None:
        self.assert_policy_error(self.broken(lambda d: rule(d, "ai-attribution").update(flags="x")), "flag")

    def test_flags_are_optional(self) -> None:
        policy = rh.load_policy(self.broken(lambda d: rule(d, "ai-attribution").pop("flags")))
        self.assertEqual(rh.check_atom("ai-attribution", "made-by: robot", policy), "deny")
        self.assertEqual(rh.check_atom("ai-attribution", "MADE-BY: robot", policy), "allow")

    def test_layers_must_be_a_list(self) -> None:
        self.assert_policy_error(self.broken(lambda d: d["rules"][0].update(layers="ci")), "layers")

    def test_full_shared_policy_keeps_only_ci_rules(self) -> None:
        doc = copy.deepcopy(FIXTURE)
        for r in doc["rules"]:
            r["layers"] = ["hook", "ci"]
        doc["rules"].append({"id": "hook-only", "layers": ["hook"]})
        self.assertEqual(rh.parse_policy(doc).version, 2)


class PolicyHashTest(unittest.TestCase):
    def setUp(self) -> None:
        self.text = fixture_text()

    def test_matching_hash(self) -> None:
        self.assertEqual(rh.load_policy(self.text, sha(self.text), require_hash=True).version, 2)

    def test_newline_added_when_stored_is_tolerated(self) -> None:
        rh.load_policy(self.text + "\n", sha(self.text) + "\n", require_hash=True)

    def test_hash_failures(self) -> None:
        cases = [
            (None, "missing or empty"),
            ("", "missing or empty"),
            ("  ", "missing or empty"),
            (sha(self.text).upper(), "lowercase sha256"),
            ("abc", "lowercase sha256"),
            (sha("other"), "does not match"),
        ]
        for expected, message in cases:
            with self.subTest(expected=expected):
                with self.assertRaises(rh.PolicyError) as caught:
                    rh.load_policy(self.text, expected, require_hash=True)
                self.assertIn(message, str(caught.exception))

    def test_hash_is_over_the_exact_bytes(self) -> None:
        # Same JSON, other spacing: a different byte string, so it does not match.
        spaced = json.dumps(FIXTURE)
        with self.assertRaises(rh.PolicyError):
            rh.load_policy(spaced, sha(self.text), require_hash=True)

    def test_hash_checked_before_parsing(self) -> None:
        with self.assertRaisesRegex(rh.PolicyError, "does not match"):
            rh.load_policy("{oops", sha(self.text), require_hash=True)

    def test_hash_optional_without_require(self) -> None:
        self.assertEqual(rh.load_policy(self.text).version, 2)

    def test_unexpected_error_prints_only_its_class(self) -> None:
        def boom(_doc):
            raise ValueError("robot-secret-pattern")

        env = {"HYGIENE_POLICY": self.text, "HYGIENE_POLICY_SHA256": sha(self.text)}
        out = io.StringIO()
        with mock.patch.dict(os.environ, env), mock.patch.object(rh, "parse_policy", boom), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = rh.main(["--base", "a", "--head", "b", "--branch", "x"])
        self.assertEqual(code, 2)
        self.assertIn("ValueError", out.getvalue())
        self.assertNotIn("robot", out.getvalue())


class Version2SemanticsTest(unittest.TestCase):
    """Positive and negative cases for each change in policy version 2."""

    def policy(self, change=None) -> rh.Policy:
        doc = copy.deepcopy(FIXTURE)
        if change:
            change(doc)
        return rh.parse_policy(doc)

    def classify(self, policy: rh.Policy, cases: list[tuple[str, str, str]]) -> None:
        for rule_id, value, expected in cases:
            with self.subTest(rule=rule_id, value=value):
                self.assertEqual(rh.check_atom(rule_id, value, policy), expected)

    # forbidden-paths: patterns at any depth, .env and .env.* ---------------

    def test_nested_patterns(self) -> None:
        self.classify(self.policy(), [
            ("forbidden-paths", ".env", "deny"),
            ("forbidden-paths", "client/.env", "deny"),
            ("forbidden-paths", "a/b/c/.ENV", "deny"),
            ("forbidden-paths", ".env.local", "deny"),
            ("forbidden-paths", "server/API/.Env.Production", "deny"),
            ("forbidden-paths", "a/b/private/c.txt", "deny"),
            ("forbidden-paths", "client/environment.ts", "allow"),
            ("forbidden-paths", "docs/env.md", "allow"),
            ("forbidden-paths", "client/x.env", "allow"),
            ("forbidden-paths", "client/.envrc", "allow"),
        ])

    def test_without_nested_patterns_only_the_root_is_denied(self) -> None:
        # Negative control: the root form alone does not reach deeper paths.
        policy = self.policy(lambda d: rule(d, "forbidden-paths").update(patterns=[".env"], exceptions=[]))
        self.classify(policy, [
            ("forbidden-paths", ".env", "deny"),
            ("forbidden-paths", "client/.env", "allow"),
        ])

    # forbidden-paths: exceptions ---------------------------------------------

    def test_exception_exempts_its_basename_from_its_patterns(self) -> None:
        self.classify(self.policy(), [
            ("forbidden-paths", ".env.sample", "allow"),
            ("forbidden-paths", "client/.ENV.Sample", "allow"),
            ("forbidden-paths", ".env.sample.local", "deny"),  # other basename
            ("forbidden-paths", "client/.env.sample.bak", "deny"),
            ("forbidden-paths", "private/.env.sample", "deny"),  # private/* is not exempted
            ("forbidden-paths", "a/private/.env.sample", "deny"),
        ])

    def test_without_the_exception_the_sample_is_denied(self) -> None:
        policy = self.policy(lambda d: rule(d, "forbidden-paths").pop("exceptions"))
        self.classify(policy, [("forbidden-paths", ".env.sample", "deny")])

    def test_exception_must_name_known_patterns(self) -> None:
        bad = [
            ({"basenames": [".env.sample"], "exempt_from": ["*.nope"]}, "not in patterns"),
            ({"basenames": [], "exempt_from": [".env.*"]}, "basenames"),
            ({"basenames": [".env.sample"]}, "exempt_from"),
            ({"basenames": ["a/.env.sample"], "exempt_from": [".env.*"]}, "path separator"),
            ("text", "not an object"),
        ]
        for item, message in bad:
            with self.subTest(message=message):
                with self.assertRaises(rh.PolicyError) as caught:
                    self.policy(lambda d: rule(d, "forbidden-paths").update(exceptions=[item]))
                self.assertIn(message, str(caught.exception))
        with self.assertRaisesRegex(rh.PolicyError, "wrong type"):
            self.policy(lambda d: rule(d, "forbidden-paths").update(exceptions={"basenames": []}))

    # settings-secrets: flags --------------------------------------------------

    def test_settings_flag_i_matches_any_case(self) -> None:
        self.classify(self.policy(), [
            ("settings-secrets", '+  "password": "x"', "deny"),
            ("settings-secrets", '+  "PASSWORD": "x"', "deny"),
            ("settings-secrets", '+  "password": ""', "allow"),
            ("settings-secrets", '-  "password": "x"', "allow"),
        ])

    def test_settings_without_flags_is_case_sensitive(self) -> None:
        policy = self.policy(lambda d: rule(d, "settings-secrets").pop("flags"))
        self.classify(policy, [
            ("settings-secrets", '+  "Password": "x"', "deny"),
            ("settings-secrets", '+  "password": "x"', "allow"),
        ])

    def test_settings_unknown_flag_fails_closed(self) -> None:
        with self.assertRaisesRegex(rh.PolicyError, "rule settings-secrets: unknown regex flag"):
            self.policy(lambda d: rule(d, "settings-secrets").update(flags="im"))
        with self.assertRaisesRegex(rh.PolicyError, "wrong type"):
            self.policy(lambda d: rule(d, "settings-secrets").update(flags=["i"]))

    # author-email: case_insensitive -----------------------------------------

    def test_email_case_insensitive(self) -> None:
        self.classify(self.policy(), [
            ("author-email", "Dev@USERS.Example.TEST", "allow"),
            ("author-email", "Dev@Gmail.com", "deny"),
        ])

    def test_email_case_sensitive_when_false_or_absent(self) -> None:
        for change in (lambda d: rule(d, "author-email").update(case_insensitive=False),
                       lambda d: rule(d, "author-email").pop("case_insensitive")):
            policy = self.policy(change)
            self.classify(policy, [
                ("author-email", "dev@users.example.test", "allow"),
                ("author-email", "dev@USERS.example.test", "deny"),
            ])

    def test_email_case_insensitive_must_be_a_boolean(self) -> None:
        for value in ("true", 1, None):
            with self.subTest(value=value):
                with self.assertRaisesRegex(rh.PolicyError, "case_insensitive"):
                    self.policy(lambda d: rule(d, "author-email").update(case_insensitive=value))


class CheckAtomTest(unittest.TestCase):
    def setUp(self) -> None:
        self.policy = rh.load_policy(fixture_text())

    def tearDown(self) -> None:
        rh.set_policy(None)

    def test_classification(self) -> None:
        cases = [
            ("branch-name", "feature/Robot-x", "deny"),
            ("branch-name", "feature/x", "allow"),
            ("ai-attribution", "Fix\n\nMade-By: ROBOT", "deny"),
            ("ai-attribution", "Add the robot-free check", "allow"),
            ("forbidden-paths", "server/API/app.DB", "deny"),
            ("forbidden-paths", "NOTES.txt", "deny"),
            ("forbidden-paths", "docs/notes.txt", "deny"),
            ("forbidden-paths", "docs/my-notes.txt", "allow"),
            ("forbidden-paths", "private/a/b.txt", "deny"),
            ("forbidden-paths", "server\\private\\x", "deny"),
            ("forbidden-paths", "server/privately.txt", "allow"),
            ("settings-secrets", '+  "Password": "x"', "deny"),
            ("settings-secrets", '+  "Password": ""', "allow"),
            ("settings-secrets", '-  "Password": "old"', "allow"),
            ("author-email", "dev@gmail.com", "deny"),
            ("author-email", "Dev@Users.Example.Test", "allow"),
        ]
        for rule_id, value, expected in cases:
            with self.subTest(rule=rule_id, value=value):
                self.assertEqual(rh.check_atom(rule_id, value, self.policy), expected)

    def test_default_policy_and_unknown_rule(self) -> None:
        rh.set_policy(self.policy)
        self.assertEqual(rh.check_atom("branch-name", "robot/x"), "deny")
        with self.assertRaises(KeyError):
            rh.check_atom("no-such-rule", "x")

    def test_policy_from_environment(self) -> None:
        old = os.environ.get("HYGIENE_POLICY")
        try:
            os.environ["HYGIENE_POLICY"] = fixture_text()
            self.assertEqual(rh.check_atom("branch-name", "robot/x"), "deny")
            os.environ["HYGIENE_POLICY"] = ""
            with self.assertRaises(rh.PolicyError):
                rh.check_atom("branch-name", "robot/x")
        finally:
            if old is None:
                os.environ.pop("HYGIENE_POLICY", None)
            else:
                os.environ["HYGIENE_POLICY"] = old

    def test_settings_diff_parser(self) -> None:
        diff = "\n".join(
            [
                "diff --git a/server/appsettings.json b/server/appsettings.json",
                "--- a/server/appsettings.json",
                "+++ b/server/appsettings.json",
                "@@ -3,0 +4,2 @@",
                '+  "Provider": "Fake",',
                '+  "Password": "hunter2"',
                "diff --git a/readme.md b/readme.md",
                "--- a/readme.md",
                "+++ b/readme.md",
                "@@ -1 +1 @@",
                '-  "Password": ""',
                '+  "Password": "not a settings file"',
            ]
        )
        self.assertEqual(rh.settings_violations(self.policy, diff), ["server/appsettings.json:5"])


class PullRequestRunTest(unittest.TestCase):
    """Runs the script as a process against a throwaway git repository."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name)
        self.policy_file = self.repo.parent / f"{self.repo.name}-policy.json"
        self.policy_file.write_text(fixture_text(), encoding="utf-8")
        self.git("init", "-q", "-b", "main")
        self.write("README.md", "hello\n")
        self.write("server/appsettings.json", '{\n  "Password": "",\n  "Provider": "Fake"\n}\n')
        self.write("notes.txt", "old\n")
        self.commit("Add the base files")
        self.git("checkout", "-q", "-b", "feature/x")

    def tearDown(self) -> None:
        self.tmp.cleanup()
        self.policy_file.unlink(missing_ok=True)

    def git(self, *args: str, email: str = GOOD_EMAIL) -> str:
        env = dict(os.environ)
        env.update(
            GIT_AUTHOR_NAME="Dev",
            GIT_AUTHOR_EMAIL=email,
            GIT_COMMITTER_NAME="Dev",
            GIT_COMMITTER_EMAIL=email,
            GIT_CONFIG_NOSYSTEM="1",
        )
        result = subprocess.run(
            ["git", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", *args],
            cwd=self.repo,
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
        return result.stdout

    def write(self, rel: str, text: str) -> None:
        path = self.repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")

    def commit(self, message: str, email: str = GOOD_EMAIL) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message, email=email)

    def run_check(self, branch: str = "feature/x", title: str = "Add x", body: str = "",
                  policy: str | None = None, policy_sha: str | None = None):
        """With policy, the policy and its hash (default: the right one) come from the environment."""
        env = {k: v for k, v in os.environ.items()
               if k not in ("HYGIENE_POLICY", "HYGIENE_POLICY_SHA256", "GITHUB_ACTIONS")}
        args = [sys.executable, str(SCRIPT), "--base", "main", "--head", "HEAD",
                "--branch", branch, "--title", title, "--body", body]
        if policy is None:
            args += ["--policy-file", str(self.policy_file)]
        else:
            env["HYGIENE_POLICY"] = policy
            env["HYGIENE_POLICY_SHA256"] = sha(policy) if policy_sha is None else policy_sha
        result = subprocess.run(args, cwd=self.repo, env=env, capture_output=True, text=True, timeout=60)
        return result.returncode, result.stdout + result.stderr

    def test_clean_pull_request_passes(self) -> None:
        self.write("client/app.ts", "x\n")
        self.write("server/appsettings.json", '{\n  "Password": "",\n  "Provider": "Real"\n}\n')
        self.git("rm", "-q", "notes.txt")  # deleting a forbidden path is fine
        self.commit("Add the client file")
        code, out = self.run_check()
        self.assertEqual(code, 0, out)
        self.assertIn("repo hygiene: OK", out)

    def test_policy_from_environment(self) -> None:
        self.write("client/app.ts", "x\n")
        self.commit("Add the client file")
        code, out = self.run_check(policy=fixture_text())
        self.assertEqual(code, 0, out)

    def test_environment_policy_needs_a_matching_hash(self) -> None:
        self.write("client/app.ts", "x\n")
        self.commit("Add the client file")
        for policy_sha, message in [("", "missing or empty"), (sha("other"), "does not match")]:
            with self.subTest(message=message):
                code, out = self.run_check(policy=fixture_text(), policy_sha=policy_sha)
                self.assertEqual(code, 2, out)
                self.assertIn(message, out)
                self.assertNotIn("robot", out)

    def test_policy_file_with_wrong_hash(self) -> None:
        args = [sys.executable, str(SCRIPT), "--base", "main", "--head", "HEAD", "--branch", "x",
                "--policy-file", str(self.policy_file), "--policy-sha256", sha("other")]
        result = subprocess.run(args, cwd=self.repo, capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertIn("does not match", result.stdout)

    def test_every_rule_reports_its_item(self) -> None:
        self.write("data/app.db", "x\n")
        self.write("private/key.txt", "x\n")
        self.write("server/appsettings.json", '{\n  "Password": "hunter2",\n  "Provider": "Fake"\n}\n')
        self.commit("Add data\n\nMade-by: robot")
        self.write("client/app.ts", "x\n")
        self.commit("Add the client file", email="dev@gmail.com")
        sha = self.git("rev-parse", "HEAD").strip()

        code, out = self.run_check(branch="robot/x", title="Built with [Robot", body="ok")
        self.assertEqual(code, 1, out)
        self.assertIn("branch-name: branch robot/x", out)
        self.assertIn("ai-attribution: PR title", out)
        self.assertNotIn("PR body", out)
        self.assertIn("ai-attribution: commit", out)
        self.assertIn(f"author-email: commit {sha[:7]} author email", out)
        self.assertIn("forbidden-paths: data/app.db", out)
        self.assertIn("forbidden-paths: private/key.txt", out)
        self.assertIn("settings-secrets: server/appsettings.json:2", out)
        # Never the secret value, never a policy pattern.
        self.assertNotIn("hunter2", out)
        self.assertNotIn("dev@gmail.com", out)
        for pattern in ("made-by", "built with", "*.db", "private/*", "@users.example.test"):
            self.assertNotIn(pattern, out)

    def test_renamed_into_forbidden_path(self) -> None:
        (self.repo / "private").mkdir()
        self.git("mv", "README.md", "private/README.md")
        self.commit("Move the readme")
        code, out = self.run_check()
        self.assertEqual(code, 1, out)
        self.assertIn("forbidden-paths: private/README.md", out)

    def test_bad_policy_fails_closed_without_content(self) -> None:
        self.write("client/app.ts", "x\n")
        self.commit("Add the client file")
        for policy, message in [
            ("", "missing or empty"),
            ("{oops", "not valid JSON"),
            (json.dumps({**FIXTURE, "version": 9}), "version"),
        ]:
            with self.subTest(message=message):
                code, out = self.run_check(policy=policy)
                self.assertEqual(code, 2, out)
                self.assertIn(message, out)
                self.assertNotIn("robot", out)

    def test_missing_branch_fails_in_actions(self) -> None:
        env = {k: v for k, v in os.environ.items() if k not in ("HEAD_REF",)}
        env.update(GITHUB_ACTIONS="true", HYGIENE_POLICY=fixture_text(), HYGIENE_POLICY_SHA256=sha(fixture_text()))
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--base", "main", "--head", "HEAD"],
            cwd=self.repo, env=env, capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertIn("branch name is missing", result.stdout)

    def test_bad_range_is_an_error(self) -> None:
        code, out = self.run_check()
        self.assertEqual(code, 0, out)  # empty range is clean
        args = [sys.executable, str(SCRIPT), "--base", "no-such-ref", "--head", "HEAD",
                "--branch", "feature/x", "--policy-file", str(self.policy_file)]
        result = subprocess.run(args, cwd=self.repo, capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 2, result.stdout)


if __name__ == "__main__":
    unittest.main()
