import { APIRequestContext, expect } from '@playwright/test';
import { scenarioPng } from './png';
import { readSeedUser } from './seed-user';

/**
 * A review draft as the API returns it. The helpers change only its items; the rest goes back to
 * the API as it came.
 */
export interface ReviewDraft {
  items: object[];
  [field: string]: unknown;
}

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
  /** Invoices to delete in cleanup(): ids created here, and numbers registered by the test. */
  private readonly createdIds: number[] = [];
  private readonly createdNumbers: string[] = [];
  /** Suppliers created here, deleted in cleanup() after the invoices that use them. */
  private readonly createdSupplierIds: number[] = [];
  /** Documents uploaded here and left pending; cleanup() rejects them. */
  private readonly pendingDocumentIds: number[] = [];

  constructor(
    private readonly request: APIRequestContext,
    private readonly headers: Record<string, string>,
  ) {}

  /** Delete, in cleanup(), the invoice the test saves through the UI under this number. */
  deleteAfterTest(invoiceNumber: string): void {
    this.createdNumbers.push(invoiceNumber);
  }

  /**
   * Deletes the invoices this test created, so runs don't pile up E2E-* invoices in the dev
   * database. A 404 is fine (the test may have deleted it itself). Documents left pending are
   * rejected. The uploaded document rows stay: the API has no delete for them, and a saved or
   * rejected document is not listed anywhere.
   */
  async cleanup(): Promise<void> {
    const ids = [...this.createdIds];
    if (this.createdNumbers.length) {
      const invoices = await this.get<{ id: number; invoiceNumber: string }[]>('/api/invoices');
      ids.push(
        ...invoices
          .filter((inv) => this.createdNumbers.includes(inv.invoiceNumber))
          .map((inv) => inv.id),
      );
    }
    for (const id of new Set(ids)) {
      const res = await this.request.delete(`/api/invoices/${id}`, { headers: this.headers });
      expect([204, 404], `cleanup: DELETE /api/invoices/${id}`).toContain(res.status());
    }
    for (const id of this.createdSupplierIds) {
      const res = await this.request.delete(`/api/suppliers/${id}`, { headers: this.headers });
      expect([204, 404], `cleanup: DELETE /api/suppliers/${id}`).toContain(res.status());
    }
    // 409: the test already rejected or saved it.
    for (const id of this.pendingDocumentIds) {
      const res = await this.request.post(`/api/documents/${id}/reject`, { headers: this.headers });
      expect([204, 404, 409], `cleanup: reject document ${id}`).toContain(res.status());
    }
  }

  /** A supplier with a unique name and tax id, deleted when the test ends. */
  async createSupplier(name: string): Promise<{ id: number; name: string; taxId: string }> {
    // 9 digits with a leading zero (it must survive), unique enough per run: the server rejects
    // a second supplier with the same tax id.
    const taxId = '0' + String(Date.now() % 100_000_000).padStart(8, '0');
    const res = await this.request.post('/api/suppliers', {
      headers: this.headers,
      data: { name, taxId },
    });
    expect(res.ok(), `create supplier: ${await res.text()}`).toBeTruthy();
    const supplier = await res.json();
    this.createdSupplierIds.push(supplier.id);
    return supplier;
  }

  async get<T>(url: string): Promise<T> {
    const res = await this.request.get(url, { headers: this.headers });
    expect(res.ok(), `GET ${url}: ${res.status()}`).toBeTruthy();
    return res.json();
  }

  /**
   * Upload → Fake extraction, so the document waits for review (on Upload and at /review/:id).
   * Returns the document id and its draft. cleanup() rejects it, unless the test saved or
   * rejected it already.
   */
  async uploadDocument(name: string): Promise<{ documentId: number; draft: ReviewDraft }> {
    const upload = await this.request.post('/api/upload', {
      headers: this.headers,
      multipart: {
        file: { name: `${name}.png`, mimeType: 'image/png', buffer: scenarioPng('clean') },
      },
    });
    expect(upload.ok(), `upload: ${await upload.text()}`).toBeTruthy();
    const { uploadedDocumentId } = await upload.json();

    // The Fake extractor runs in the background worker; the draft is ready when it stops 409-ing.
    let draft!: ReviewDraft; // set by the poll below, which passes only on a 200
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

    this.pendingDocumentIds.push(uploadedDocumentId);
    return { documentId: uploadedDocumentId, draft };
  }

  /**
   * Upload → Fake extraction → save, the same path as the review screen, so the invoice is real
   * (with items, a supplier and its original file). Returns the new invoice id.
   */
  async createInvoice(invoiceNumber: string): Promise<number> {
    const { documentId, draft } = await this.uploadDocument(invoiceNumber);
    this.pendingDocumentIds.splice(this.pendingDocumentIds.indexOf(documentId), 1);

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
    const { invoiceId } = await saved.json();
    this.createdIds.push(invoiceId);
    return invoiceId;
  }
}
