// Runs the visual suite inside the official Playwright Docker image, so screenshots are rendered
// by the same Linux Chromium and fonts locally and in CI.
//
//   npm run test:visual:docker               compare against the baselines
//   npm run test:visual:update               re-render the baselines
//   npm run test:visual:docker -- -g review  extra arguments go to `playwright test`
//
// The image tag is the @playwright/test version in package-lock.json. node_modules for Linux live
// in a Docker volume named after the lockfile and the image, so every checkout and worktree with
// the same lockfile shares one install. Never in the host's client/node_modules.
//
// One visual run at a time on this machine: every checkout and worktree takes a lock on a shared
// Docker volume before it builds and runs. A run that finds the lock taken says whose run it waits
// for, prints a line every 30s, and gives up after VISUAL_LOCK_WAIT_MINUTES (default 20) with exit
// code 75, so "did not run" never looks like a failed test. The lock is a flock held by the
// container, so it is released when the container ends, never left behind. Ctrl+C stops the
// container, but a caller killed hard (a closed terminal, taskkill /F) leaves it running to the
// end of the suite, and a waiting one runs it unwatched. Each container is named
// invoice-organizer-visual-<folder>-<pid>, and the waiting message names the holder's, for
// `docker stop`.
// Locally the container gets half of Docker's CPUs (VISUAL_DOCKER_CPUS overrides; 0 = no cap).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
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
// Hash the parsed lockfile, so CRLF and LF checkouts of the same lockfile share the volume.
const depsHash = createHash('sha256')
  .update(`${image}\n${JSON.stringify(lock)}`)
  .digest('hex')
  .slice(0, 12);
const volume = `invoice-organizer-visual-deps-${depsHash}`;

const args = process.argv
  .slice(2)
  .map((a) => `'${a.replace(/'/g, `'\\''`)}'`)
  .join(' ');

// Step 1, only the first time this volume is used: `npm ci` (npm 11, which wrote
// package-lock.json, as in the CI client job) into app/ inside the volume. Not straight into a
// node_modules mount point: npm ci cannot remove a mount point. A filled volume is never refilled
// (another lockfile means another volume). flock makes a second checkout that starts at the same
// time wait for the first one's install instead of running its own over it.
const install = [
  'set -e',
  'exec 9>/deps/.install-lock',
  'flock 9',
  'if [ -f /deps/app/.complete ]; then exit 0; fi',
  'rm -rf /deps/app && mkdir -p /deps/app && cp /src/package.json /src/package-lock.json /deps/app/',
  'cd /deps/app',
  'npm install --global --silent npm@11.17.0',
  'npm ci --no-audit --no-fund',
  'touch /deps/app/.complete',
].join('\n');

const lockVolume = 'invoice-organizer-visual-lock';
const waitMinutes = Number(process.env['VISUAL_LOCK_WAIT_MINUTES'] ?? 20);
if (!Number.isFinite(waitMinutes) || waitMinutes < 0) {
  console.error('VISUAL_LOCK_WAIT_MINUTES must be a number of minutes, 0 or more');
  process.exit(1);
}
// Half of the CPUs Docker has (its VM can have fewer than the host), else half the host's.
function defaultCpus() {
  const info = spawnSync('docker', ['info', '--format', '{{.NCPU}}'], { encoding: 'utf8' });
  const dockerCpus = Number.parseInt(info.stdout ?? '', 10);
  const total = dockerCpus > 0 ? dockerCpus : availableParallelism();
  return `${Math.max(1, Math.floor(total / 2))}`;
}
const cpus = process.env['VISUAL_DOCKER_CPUS'] ?? (process.env['CI'] ? '0' : defaultCpus());
if (!/^\d+(\.\d+)?$/.test(cpus)) {
  console.error('VISUAL_DOCKER_CPUS must be a number of CPUs (0 = no cap)');
  process.exit(1);
}

// Step 2: take the run lock (fd 8, kept open by `exec` until playwright exits), then the tests,
// with that node_modules mounted over the host's client/node_modules. The app is built once into
// the container's /tmp and served as static files (VISUAL_STATIC_BUILD, see playwright.config.ts):
// the same development bundles as `ng serve`, quicker to start and to load.
// /lock/holder: line 1 the holder's start (epoch seconds), line 2 its checkout's folder name,
// line 3 its container's name.
const tests = [
  'holder() {',
  '  since=$(sed -n 1p /lock/holder 2>/dev/null || true)',
  '  name=$(sed -n 2p /lock/holder 2>/dev/null || true)',
  '  if [ -z "$since" ]; then echo "another visual run"; return; fi',
  '  echo "the visual run of ${name:-another checkout} (running for $(( ($(date +%s) - since) / 60 )) min)"',
  '}',
  'exec 8>/lock/run.lock',
  'if ! flock -n 8; then',
  '  echo "Waiting for $(holder): one visual run at a time on this machine."',
  '  container=$(sed -n 3p /lock/holder 2>/dev/null || true)',
  '  if [ -n "$container" ]; then echo "Its container is $container. If nobody runs it any more: docker stop $container"; fi',
  '  waited=0',
  '  until flock -n 8; do',
  '    if [ "$waited" -ge "$VISUAL_LOCK_WAIT_SECONDS" ]; then',
  '      echo "Gave up after waiting $((waited / 60)) min $((waited % 60))s for $(holder). The visual tests did not run (exit 75)." >&2',
  '      exit 75',
  '    fi',
  '    sleep 5',
  '    waited=$((waited + 5))',
  '    if [ $((waited % 30)) -eq 0 ]; then echo "Still waiting ($((waited / 60)) min $((waited % 60))s) for $(holder)"; fi',
  '  done',
  'fi',
  'printf "%s\\n%s\\n%s\\n" "$(date +%s)" "$VISUAL_LOCK_HOLDER" "$VISUAL_LOCK_CONTAINER" > /lock/holder',
  'echo "Took the visual run lock as $VISUAL_LOCK_CONTAINER."',
  `exec node_modules/.bin/playwright test --project=visual ${args}`,
].join('\n');

// A name to find this run's container by, e.g. to stop it after its caller was killed.
const folderSlug =
  basename(repoDir)
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '-')
    .replace(/^[-_.]+|-+$/g, '') || 'checkout';
const containerName = `invoice-organizer-visual-${folderSlug}-${process.pid}`;

const docker = [
  'run',
  '--rm',
  '--init',
  '--ipc=host',
  '--name',
  containerName,
  ...(Number(cpus) > 0 ? ['--cpus', cpus] : []),
  '-v',
  `${repoDir}:/work`,
  '--mount',
  `type=volume,src=${volume},dst=/work/client/node_modules,volume-subpath=app/node_modules`,
  '-v',
  `${lockVolume}:/lock`,
  '-w',
  '/work/client',
  '-e',
  'CI',
  '-e',
  'NG_CLI_ANALYTICS=false',
  '-e',
  'E2E_BASE_URL=http://localhost:4224',
  '-e',
  'VISUAL_STATIC_BUILD=/tmp/visual-build',
  '-e',
  'VISUAL_LOCK_HOLDER',
  '-e',
  'VISUAL_LOCK_WAIT_SECONDS',
  '-e',
  'VISUAL_LOCK_CONTAINER',
  image,
  'bash',
  '-c',
  tests,
];
const testsEnv = {
  ...process.env,
  VISUAL_LOCK_HOLDER: basename(repoDir),
  VISUAL_LOCK_WAIT_SECONDS: `${Math.round(waitMinutes * 60)}`,
  VISUAL_LOCK_CONTAINER: containerName,
};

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
run(docker, testsEnv);

function run(dockerArgs, env = process.env) {
  const result = spawnSync('docker', dockerArgs, { stdio: 'inherit', env });
  if (result.error) {
    console.error(`Could not start docker: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}
