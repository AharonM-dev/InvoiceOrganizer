// Serves a built Angular app for the visual tests: files from the build folder, index.html for any
// other path (the app's routes). Started by playwright.config.ts when VISUAL_STATIC_BUILD is set,
// which tests/visual/docker.mjs does. The tests mock /api and /hubs in the browser, so no proxy.
//
//   node tests/visual/serve-static.mjs <build folder> <port>
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const [root, port] = [process.argv[2], Number(process.argv[3])];
if (!root || !port) {
  console.error('Usage: node tests/visual/serve-static.mjs <build folder> <port>');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
};

createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  let file = join(root, normalize(pathname));
  if (!file.startsWith(join(root, sep)) || !(await isFile(file))) file = join(root, 'index.html');
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Serving ${root} on http://127.0.0.1:${port}`));

async function isFile(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}
