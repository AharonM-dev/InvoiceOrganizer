import * as fs from 'node:fs';
import * as path from 'node:path';
import { APIRequestContext, expect, test } from '@playwright/test';
import { readSeedUser } from '../../support/seed-user';
import { scenarioPng } from '../../support/png';
import type { ReviewDraft } from '../../support/api';
import { FIXTURES_DIR, FixtureMeta, appGetUrls } from '../support/fixtures';

/**
 * Captures the JSON fixtures of the visual suite from a running API (Development, fresh DB,
 * DevSeeder demo user, Fake extraction). Run it only when the fixtures need to change:
 *
 *   npm run test:visual:capture        (API_URL, default http://localhost:5042)
 *
 * It uploads three documents for the demo user (one is saved as an invoice with a file, two are
 * left awaiting review: a clean one and one with warnings), then records every GET the app makes
 * on the routed pages with the clock fixed at the capture date. The date is stored in meta.json,
 * and the visual tests freeze the browser clock to it, so the data never goes stale.
 */
const API = process.env['API_URL'] ?? 'http://localhost:5042';

test('capture visual fixtures from the dev API', async ({ playwright }) => {
  test.setTimeout(120_000);
  const seed = readSeedUser();

  const anon = await playwright.request.newContext({ baseURL: API });
  const login = await anon.post('/api/account/login', {
    data: { email: seed.Email, password: seed.Password },
  });
  expect(login.ok(), 'login with the dev seed user').toBeTruthy();
  const user = await login.json();

  const api = await playwright.request.newContext({
    baseURL: API,
    extraHTTPHeaders: { Authorization: `Bearer ${user.token}` },
  });

  // --- Documents: saved (with file), pending clean, pending with warnings -----------------------
  const savedDoc = await upload(
    api,
    'invoice-saved.png',
    scenarioPng('clean', { width: 480, height: 640 }),
  );
  const cleanDoc = await upload(
    api,
    'invoice-clean.png',
    scenarioPng('clean', { width: 480, height: 620 }),
  );
  const attentionDoc = await upload(
    api,
    'invoice-attention.png',
    scenarioPng('needs-attention', { width: 480, height: 640 }),
  );
  await waitForExtraction(api, [savedDoc, cleanDoc, attentionDoc]);

  const categories = await getJson<{ id: number }[]>(api, '/api/categories');
  const savedDraft = await getJson<ReviewDraft>(api, `/api/ocr/draft/${savedDoc}`);
  const saved = await api.post('/api/ocr/validate', {
    data: {
      ...savedDraft,
      invoiceNumber: 'VIS-0001',
      items: savedDraft.items.map((item, i) => ({
        ...item,
        categoryId: categories[i % categories.length].id,
      })),
    },
  });
  expect(saved.ok(), `save draft ${savedDoc}: ${await saved.text()}`).toBeTruthy();
  const { invoiceId } = await saved.json();

  // --- Every GET the routed pages make ---------------------------------------------------------
  const capturedAt = localDate(new Date());
  const meta: FixtureMeta = {
    capturedAt,
    user: { id: user.id, email: user.email, username: user.username },
    reviewDocuments: { clean: cleanDoc, attention: attentionDoc },
    invoiceWithFile: invoiceId,
  };

  const responses: Record<string, unknown> = {};
  for (const url of appGetUrls(meta)) {
    responses[`GET ${url}`] = await getJson(api, url);
  }

  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  fs.writeFileSync(path.join(FIXTURES_DIR, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  fs.writeFileSync(path.join(FIXTURES_DIR, 'api.json'), JSON.stringify(responses, null, 2) + '\n');
  for (const [name, url] of [
    ['document-clean.png', `/api/documents/${cleanDoc}/file`],
    ['document-attention.png', `/api/documents/${attentionDoc}/file`],
    ['document-invoice.png', `/api/documents/by-invoice/${invoiceId}/file`],
  ]) {
    const file = await api.get(url);
    expect(file.ok(), url).toBeTruthy();
    fs.writeFileSync(path.join(FIXTURES_DIR, name), await file.body());
  }
});

async function upload(api: APIRequestContext, name: string, buffer: Buffer): Promise<number> {
  const res = await api.post('/api/upload', {
    multipart: { file: { name, mimeType: 'image/png', buffer } },
  });
  expect(res.ok(), `upload ${name}: ${await res.text()}`).toBeTruthy();
  return (await res.json()).uploadedDocumentId;
}

async function waitForExtraction(api: APIRequestContext, ids: number[]): Promise<void> {
  await expect
    .poll(
      async () => {
        const docs = await getJson<{ id: number }[]>(
          api,
          '/api/documents?status=PendingValidation',
        );
        return ids.every((id) => docs.some((d) => d.id === id));
      },
      { timeout: 30_000, message: 'the Fake extractor did not finish' },
    )
    .toBe(true);
}

async function getJson<T = unknown>(api: APIRequestContext, url: string): Promise<T> {
  const res = await api.get(url);
  expect(res.ok(), `GET ${url}: ${res.status()}`).toBeTruthy();
  return res.json();
}

function localDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
