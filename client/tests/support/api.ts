import { APIRequestContext, expect } from '@playwright/test';
import { scenarioPng } from './png';
import { readSeedUser } from './seed-user';

/**
 * Direct API calls for test setup, through the client's dev-server proxy (/api → the API), as the
 * dev seed user. Keeps the UI steps of a test about the feature under test.
 */
export async function seedUserApi(request: APIRequestContext): Promise<SeedApi> {
  const user = readSeedUser();
  const login = await request.post('/api/account/login', {
    data: { email: user.Email, password: user.Password },
  });
  expect(login.ok(), 'API login with the dev seed user').toBeTruthy();
  const { token } = await login.json();
  return new SeedApi(request, { Authorization: `Bearer ${token}` });
}

export class SeedApi {
  constructor(
    private readonly request: APIRequestContext,
    private readonly headers: Record<string, string>,
  ) {}

  async get<T>(url: string): Promise<T> {
    const res = await this.request.get(url, { headers: this.headers });
    expect(res.ok(), `GET ${url}: ${res.status()}`).toBeTruthy();
    return res.json();
  }

  /**
   * Upload → Fake extraction → save, the same path as the review screen, so the invoice is real
   * (with items, a supplier and its original file). Returns the new invoice id.
   */
  async createInvoice(invoiceNumber: string): Promise<number> {
    const upload = await this.request.post('/api/upload', {
      headers: this.headers,
      multipart: {
        file: { name: `${invoiceNumber}.png`, mimeType: 'image/png', buffer: scenarioPng('clean') },
      },
    });
    expect(upload.ok(), `upload: ${await upload.text()}`).toBeTruthy();
    const { uploadedDocumentId } = await upload.json();

    // The Fake extractor runs in the background worker; the draft is ready when it stops 409-ing.
    let draft: any;
    await expect
      .poll(
        async () => {
          const res = await this.request.get(`/api/ocr/draft/${uploadedDocumentId}`, {
            headers: this.headers,
          });
          if (res.ok()) draft = await res.json();
          return res.status();
        },
        { timeout: 30_000, message: 'the Fake extractor did not finish' },
      )
      .toBe(200);

    const categories = await this.get<{ id: number }[]>('/api/categories');
    const saved = await this.request.post('/api/ocr/validate', {
      headers: this.headers,
      data: {
        ...draft,
        invoiceNumber,
        items: draft.items.map((item: object) => ({ ...item, categoryId: categories[0].id })),
      },
    });
    expect(saved.ok(), `save: ${await saved.text()}`).toBeTruthy();
    return (await saved.json()).invoiceId;
  }
}
