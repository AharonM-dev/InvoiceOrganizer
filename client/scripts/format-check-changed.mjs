// Prettier check for the client files this branch changes, not for the whole codebase.
//
// FRONTEND_DESIGN_PLAN.md stage 0: formatting the whole client at once would touch every file and
// conflict with every open track, so Prettier is enforced only on changed files. A file you touch
// is formatted as a whole (`npx prettier --write <file>`).
//
// Changed = files that differ between the merge base with FORMAT_BASE (default origin/main) and
// the working tree, plus untracked files. Run `git fetch origin` first if origin/main is stale.
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const base = process.env.FORMAT_BASE || 'origin/main';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

let mergeBase;
try {
  mergeBase = git('merge-base', base, 'HEAD').trim();
} catch {
  console.error(`format:check: cannot find the merge base with ${base}. Run "git fetch origin".`);
  process.exit(2);
}

const lines = (output) =>
  output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
const files = [
  ...new Set([
    // --relative limits the diff to this folder (client/) and prints paths relative to it.
    ...lines(git('diff', '--name-only', '--diff-filter=ACMR', '--relative', mergeBase)),
    ...lines(git('ls-files', '--others', '--exclude-standard')),
  ]),
];

if (files.length === 0) {
  console.log(`format:check: no changed files since ${base}.`);
  process.exit(0);
}

console.log(`format:check: ${files.length} changed file(s) since ${base}.`);
const prettier = createRequire(import.meta.url).resolve('prettier/bin/prettier.cjs');
const result = spawnSync(process.execPath, [prettier, '--check', '--ignore-unknown', ...files], {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
