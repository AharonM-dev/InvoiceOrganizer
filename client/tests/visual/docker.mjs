// Runs the visual suite inside the official Playwright Docker image, so screenshots are rendered
// by the same Linux Chromium and fonts locally and in CI.
//
//   npm run test:visual:docker               compare against the baselines
//   npm run test:visual:update               re-render the baselines
//   npm run test:visual:docker -- -g review  extra arguments go to `playwright test`
//
// The image tag is the @playwright/test version in package-lock.json. node_modules for Linux live
// in a Docker volume (one per checkout), never in the host's client/node_modules.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoDir = resolve(clientDir, '..');

const lock = JSON.parse(readFileSync(resolve(clientDir, 'package-lock.json'), 'utf8'));
const version = lock.packages['node_modules/@playwright/test']?.version;
if (!version) {
  console.error('@playwright/test is missing from client/package-lock.json');
  process.exit(1);
}
const image = `mcr.microsoft.com/playwright:v${version}-noble`;
const volume = `invoice-organizer-visual-${createHash('sha256').update(repoDir).digest('hex').slice(0, 10)}`;

const args = process.argv
  .slice(2)
  .map((a) => `'${a.replace(/'/g, `'\\''`)}'`)
  .join(' ');

// Step 1, only when the lockfile changed since the volume was last filled: `npm ci` (npm 11, which
// wrote package-lock.json, as in the CI client job) into app/ inside the volume. Not straight into
// a node_modules mount point: npm ci cannot remove a mount point.
const install = [
  'set -e',
  'stamp=/deps/app/.lock-sha',
  'sha=$(sha256sum /src/package-lock.json | cut -d" " -f1)',
  'if [ "$(cat $stamp 2>/dev/null)" = "$sha" ]; then exit 0; fi',
  'rm -rf /deps/app && mkdir -p /deps/app && cp /src/package.json /src/package-lock.json /deps/app/',
  'cd /deps/app',
  'npm install --global --silent npm@11.17.0',
  'npm ci --no-audit --no-fund',
  'echo "$sha" > $stamp',
].join('\n');

// Step 2: the tests, with that node_modules mounted over the host's client/node_modules.
const docker = [
  'run',
  '--rm',
  '--init',
  '--ipc=host',
  '-v',
  `${repoDir}:/work`,
  '--mount',
  `type=volume,src=${volume},dst=/work/client/node_modules,volume-subpath=app/node_modules`,
  '-w',
  '/work/client',
  '-e',
  'CI',
  '-e',
  'NG_CLI_ANALYTICS=false',
  '-e',
  'E2E_BASE_URL=http://localhost:4224',
  image,
  'bash',
  '-c',
  `node_modules/.bin/playwright test --project=visual ${args}`,
];

console.log(`Visual tests in ${image}`);
run([
  'run',
  '--rm',
  '-v',
  `${clientDir}:/src:ro`,
  '-v',
  `${volume}:/deps`,
  image,
  'bash',
  '-c',
  install,
]);
run(docker);

function run(dockerArgs) {
  const result = spawnSync('docker', dockerArgs, { stdio: 'inherit' });
  if (result.error) {
    console.error(`Could not start docker: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}
