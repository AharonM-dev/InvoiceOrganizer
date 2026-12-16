import * as fs from 'node:fs';
import * as path from 'node:path';
import { Page, Route, WebSocketRoute } from '@playwright/test';
import { Fixtures, fixedNow, loadFixtures } from './fixtures';

/** A replacement response for one API request, keyed like the fixtures: "GET /api/...?query". */
export interface MockResponse {
  status?: number;
  body?: unknown;
}

export interface MockOptions {
  /** Put a logged-in user in localStorage (default true). */
  auth?: boolean;
  overrides?: Record<string, MockResponse>;
}

/** What the mock saw; a test fails if the app made an API request that has no fixture. */
export interface MockLog {
  unmatched: string[];
  blocked: string[];
}

const FONT_CSS_URL = /^https:\/\/fonts\.googleapis\.com\/css2/;
const LOCAL_FONT_PREFIX = 'https://fonts.gstatic.com/__visual-tests__/';

/**
 * Makes a page fully deterministic and offline:
 * - the browser clock starts at noon on the fixtures' capture date and runs normally. Not
 *   setFixedTime: Chart.js animates with Date.now(), so a frozen clock leaves charts at frame 0;
 * - the user is in localStorage before the app boots (no login);
 * - /api/** is answered from the captured fixtures (or `overrides`), the SignalR hub is faked;
 * - the Google Fonts stylesheet is answered with the same families from @fontsource;
 * - any other request off the dev server is aborted and logged.
 */
export async function mockApp(page: Page, options: MockOptions): Promise<MockLog> {
  const fixtures = loadFixtures();
  const log: MockLog = { unmatched: [], blocked: [] };
  const auth = options.auth ?? true;

  await page.clock.setSystemTime(fixedNow(fixtures.meta));

  await page.addInitScript(
    ({ user }) => {
      if (user) localStorage.setItem('user', JSON.stringify(user));
      else localStorage.removeItem('user');
    },
    {
      // JWT-shaped, with exp 2100-01-01: the route guards read exp and treat an unreadable or
      // past one as signed out. The signature is never checked (the API is mocked).
      user: auth
        ? {
            ...fixtures.meta.user,
            token:
              'eyJhbGciOiJIUzUxMiIsInR5cCI6IkpXVCJ9.eyJleHAiOjQxMDI0NDQ4MDB9.visual-test-signature',
          }
        : null,
    },
  );

  await page.context().route(
    (url) => url.hostname !== '127.0.0.1' && url.hostname !== 'localhost',
    (route) => routeExternal(route, log),
  );
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => routeApi(route, fixtures, options.overrides ?? {}, log),
  );
  await mockSignalR(page);

  return log;
}

// ---- API ---------------------------------------------------------------------------------------

async function routeApi(
  route: Route,
  fixtures: Fixtures,
  overrides: Record<string, MockResponse>,
  log: MockLog,
): Promise<void> {
  const request = route.request();
  const url = new URL(request.url());
  const key = `${request.method()} ${url.pathname}${decodeURIComponent(url.search)}`;

  const override = overrides[key];
  if (override) {
    const status = override.status ?? 200;
    return route.fulfill({
      status,
      contentType: status >= 400 ? 'application/problem+json' : 'application/json',
      body: override.body === undefined ? '' : JSON.stringify(override.body),
    });
  }

  const file = documentFile(url.pathname, fixtures);
  if (request.method() === 'GET' && file) {
    return route.fulfill({ status: 200, contentType: 'image/png', body: file });
  }

  if (key in fixtures.api) {
    return route.fulfill({ status: 200, json: fixtures.api[key] });
  }

  // The duplicate check (D-30 A1) asks again as the supplier or number changes: no duplicate,
  // unless a scenario overrides that exact question.
  if (request.method() === 'GET' && url.pathname === '/api/invoices/duplicate') {
    return route.fulfill({ status: 200, json: { invoiceId: null } });
  }

  log.unmatched.push(key);
  return route.fulfill({ status: 404, json: { title: `No visual fixture for ${key}` } });
}

function documentFile(pathname: string, { meta, file }: Fixtures): Buffer | null {
  switch (pathname) {
    case `/api/documents/${meta.reviewDocuments.clean}/file`:
      return file('document-clean.png');
    case `/api/documents/${meta.reviewDocuments.attention}/file`:
      return file('document-attention.png');
    case `/api/documents/by-invoice/${meta.invoiceWithFile}/file`:
      return file('document-invoice.png');
    default:
      return null;
  }
}

// ---- SignalR (/hubs/ocr) -----------------------------------------------------------------------

const RS = '\u001e'; // SignalR JSON protocol record separator

/** The page's open hub connection, once the app has joined; see sendOcrFinished. */
const hubs = new WeakMap<Page, WebSocketRoute>();

/**
 * A hub that accepts the connection and JoinUserGroup. It sends a notification only when a test
 * asks for one with sendOcrFinished.
 */
async function mockSignalR(page: Page): Promise<void> {
  await page.route('**/hubs/ocr/negotiate**', (route) =>
    route.fulfill({
      json: {
        negotiateVersion: 1,
        connectionId: 'visual-tests',
        connectionToken: 'visual-tests',
        availableTransports: [{ transport: 'WebSockets', transferFormats: ['Text', 'Binary'] }],
      },
    }),
  );
  await page.routeWebSocket(/\/hubs\/ocr/, (ws) => {
    hubs.set(page, ws);
    ws.onMessage((message) => {
      for (const record of String(message).split(RS).filter(Boolean)) {
        const msg = JSON.parse(record);
        if (msg.protocol)
          ws.send(`{}${RS}`); // handshake
        else if (msg.type === 1 && msg.invocationId) {
          ws.send(JSON.stringify({ type: 3, invocationId: msg.invocationId, result: null }) + RS);
        } else if (msg.type === 6) ws.send(`{"type":6}${RS}`); // ping
      }
    });
  });
}

/** Sends the hub's OcrFinished for a document, as the server does once it has read it. */
export function sendOcrFinished(
  page: Page,
  documentId: number,
  status = 'PendingValidation',
): void {
  const ws = hubs.get(page);
  if (!ws) throw new Error('The app has not connected to the OCR hub');
  ws.send(
    JSON.stringify({ type: 1, target: 'OcrFinished', arguments: [{ documentId, status }] }) + RS,
  );
}

// ---- Fonts and other external requests ---------------------------------------------------------

async function routeExternal(route: Route, log: MockLog): Promise<void> {
  const url = route.request().url();
  if (FONT_CSS_URL.test(url)) {
    return route.fulfill({ status: 200, contentType: 'text/css', body: localFontCss() });
  }
  if (url.startsWith(LOCAL_FONT_PREFIX)) {
    const [pkg, file] = url.slice(LOCAL_FONT_PREFIX.length).split('/');
    return route.fulfill({
      status: 200,
      contentType: 'font/woff2',
      body: fs.readFileSync(fontFile(pkg, file)),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  }
  log.blocked.push(url);
  return route.abort('blockedbyclient');
}

const FONTSOURCE_DIR = path.resolve(__dirname, '../../../node_modules/@fontsource');
let fontCss: string | undefined;

/**
 * The family and weights index.html asks Google Fonts for (Rubik 400–700), from the @fontsource
 * package, so the rendering never depends on the network or on Google updating the font files.
 */
function localFontCss(): string {
  fontCss ??= [...[400, 500, 600, 700].map((w) => ['rubik', w] as const)]
    .map(([pkg, weight]) =>
      fs
        .readFileSync(fontFile(pkg, `${weight}.css`), 'utf8')
        .replace(
          /url\(\.\/files\/([^)]+\.woff2)\) format\('woff2'\), url\([^)]+\) format\('woff'\)/g,
          (_, file) => `url(${LOCAL_FONT_PREFIX}${pkg}/${file}) format('woff2')`,
        ),
    )
    .join('\n');
  return fontCss;
}

function fontFile(pkg: string, file: string): string {
  const dir = path.join(FONTSOURCE_DIR, pkg);
  return file.endsWith('.css')
    ? path.join(dir, file)
    : path.join(dir, 'files', path.basename(file));
}
