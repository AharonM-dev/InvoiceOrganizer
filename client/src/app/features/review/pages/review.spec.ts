import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { Review, sharedLineCategory } from './review';
import { OCRService } from '../data-access/ocr.service';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import {
  ExtractedData,
  ExtractedItemDto,
} from '../../../shared/data-access/invoices/invoice.model';

const line = (categoryId: number | null): ExtractedItemDto => ({
  name: 'פריט',
  unitPrice: 10,
  quantity: 1,
  categoryId,
});

describe('sharedLineCategory', () => {
  it('returns the category when every line has the same one', () => {
    expect(sharedLineCategory([line(3), line(3)])).toBe(3);
  });

  it('returns null when the lines differ, a line has none, or there are no lines', () => {
    expect(sharedLineCategory([line(3), line(4)])).toBeNull();
    expect(sharedLineCategory([line(3), line(null)])).toBeNull();
    expect(sharedLineCategory([line(null), line(null)])).toBeNull();
    expect(sharedLineCategory([])).toBeNull();
  });
});

describe('Review: invoice category prefilled from the lines (D-5)', () => {
  let ocr: jasmine.SpyObj<OCRService>;

  /** Loads the review screen for a draft without rendering it (the logic is in the class). */
  function load(draft: Partial<ExtractedData>, supplierList: Supplier[] = []): Review {
    ocr = jasmine.createSpyObj<OCRService>('OCRService', ['getDraft', 'validate']);
    ocr.getDraft.and.returnValue(
      of({ uploadedDocumentId: 1, items: [], warnings: [], ...draft } as ExtractedData),
    );
    // A save that never answers: the test reads what was sent, and nothing navigates.
    ocr.validate.and.returnValue(NEVER);
    const suppliers = jasmine.createSpyObj<SupplierService>('SupplierService', ['getAll']);
    suppliers.getAll.and.returnValue(of(supplierList));
    const categories = jasmine.createSpyObj<CategoryService>('CategoryService', ['getAll']);
    categories.getAll.and.returnValue(of([]));

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: OCRService, useValue: ocr },
        { provide: SupplierService, useValue: suppliers },
        { provide: CategoryService, useValue: categories },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ documentId: '1' }) } },
        },
      ],
    });
    const review = TestBed.createComponent(Review).componentInstance;
    review.ngOnInit();
    return review;
  }

  const keys = (review: Review) => review.items().map((item) => item.key);
  const category = (review: Review) => review.draft()?.categoryId ?? null;

  it('prefills it when every line has the same category, and empties it when they differ', () => {
    const review = load({ items: [line(null), line(null)] });
    const [first, second] = keys(review);
    expect(category(review)).toBeNull();

    review.updateItem(first, { categoryId: 3 });
    expect(category(review)).toBeNull(); // one line still has none

    review.updateItem(second, { categoryId: 3 });
    expect(category(review)).toBe(3);

    review.updateItem(second, { categoryId: 4 });
    expect(category(review)).toBeNull(); // mixed

    review.removeItem(second);
    expect(category(review)).toBe(3);

    review.addItem();
    expect(category(review)).toBeNull(); // the new line has none
  });

  it('prefills it on load when the extracted lines share one category', () => {
    expect(category(load({ items: [line(5), line(5)] }))).toBe(5);
  });

  it('leaves it empty on load when the extracted lines differ', () => {
    expect(category(load({ items: [line(5), line(6)] }))).toBeNull();
  });

  it('never replaces a category the server already filled', () => {
    const review = load({ categoryId: 9, items: [line(null)] });

    review.updateItem(keys(review)[0], { categoryId: 3 });

    expect(category(review)).toBe(9);
  });

  it("keeps the user's own choice, or their clearing it, as the lines change", () => {
    const review = load({ items: [line(null), line(null)] });
    const [first, second] = keys(review);
    review.updateItem(first, { categoryId: 3 });
    review.updateItem(second, { categoryId: 3 });

    review.patchDraft({ categoryId: null }); // the user clears the prefill
    review.updateItem(second, { categoryId: 3 });
    expect(category(review)).toBeNull();

    review.patchDraft({ categoryId: 7 }); // the user picks another one
    review.updateItem(first, { categoryId: 4 });
    expect(category(review)).toBe(7);
  });

  it('does not stop prefilling when another invoice field changes', () => {
    const review = load({ items: [line(null)] });

    review.patchDraft({ total: 118 });
    review.updateItem(keys(review)[0], { categoryId: 3 });

    expect(category(review)).toBe(3);
  });

  describe('on supplier change (D-10)', () => {
    const supplier = (id: number, defaultCategoryId: number | null): Supplier =>
      ({ id, name: `ספק ${id}`, taxId: null, defaultCategoryId }) as Supplier;
    // The draft arrives with the matched supplier (1) and its default category (9).
    const matched = { supplierId: 1, categoryId: 9, items: [line(null), line(4)] };
    const list = [supplier(1, 9), supplier(2, 6), supplier(3, null)];

    it("sets the invoice category to the new supplier's default", () => {
      const review = load(matched, list);

      review.selectSupplier(2);

      expect(review.selectedSupplierId()).toBe(2);
      expect(category(review)).toBe(6);
    });

    it('empties it when the new supplier has no default', () => {
      const review = load(matched, list);

      review.selectSupplier(3);

      expect(category(review)).toBeNull();
    });

    it("replaces the user's own choice too", () => {
      const review = load(matched, list);
      review.patchDraft({ categoryId: 7 });

      review.selectSupplier(2);

      expect(category(review)).toBe(6);
    });

    it('keeps the category when the supplier is cleared or picked again', () => {
      const review = load(matched, list);

      review.selectSupplier(1);
      expect(category(review)).toBe(9);

      review.selectSupplier(null);
      expect(category(review)).toBe(9);
    });

    it('prefills from the lines again when the new supplier has no default', () => {
      const review = load({ ...matched, items: [line(4), line(4)] }, list);
      expect(category(review)).toBe(9); // the server's category, not the lines'

      review.selectSupplier(3);

      expect(category(review)).toBe(4);
    });
  });

  describe('on a supplier created from the modal (D-10)', () => {
    const supplier = (id: number, defaultCategoryId: number | null): Supplier =>
      ({ id, name: `ספק ${id}`, taxId: null, defaultCategoryId }) as Supplier;
    // The draft arrives with the matched supplier (1) and its default category (9).
    const matched = {
      supplierId: 1,
      supplierName: 'ספק מהמסמך',
      categoryId: 9,
      items: [line(null), line(4)],
    };
    const list = [supplier(1, 9), supplier(2, 6)];

    it("replaces a category from the previous supplier with the new one's default, or none", () => {
      const withDefault = load(matched, list);
      withDefault.onSupplierCreated(supplier(10, 5));
      expect(withDefault.selectedSupplierId()).toBe(10);
      expect(category(withDefault)).toBe(5);

      TestBed.resetTestingModule();
      const withoutDefault = load(matched, list);
      withoutDefault.onSupplierCreated(supplier(11, null));
      expect(category(withoutDefault)).toBeNull();
    });

    it('also replaces a default applied by an earlier supplier change', () => {
      const review = load(matched, list);
      review.selectSupplier(2);
      expect(category(review)).toBe(6);

      review.onSupplierCreated(supplier(10, null));

      expect(category(review)).toBeNull();
    });

    it('keeps the category the user picked', () => {
      const review = load(matched, list);
      review.patchDraft({ categoryId: 7 });

      review.onSupplierCreated(supplier(10, null));

      expect(category(review)).toBe(7);
    });

    it('keeps the category the user picked when saving creates the supplier', () => {
      // A new user: no supplier matched, so saving opens the modal and continues once it's created.
      const review = load({ supplierName: 'ספק מהמסמך', items: [line(null), line(null)] });
      review.patchDraft({ categoryId: 7 });

      review.save();
      expect(review.showSupplierModal()).toBeTrue();
      review.onSupplierCreated(supplier(10, null));

      expect(ocr.validate).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ supplierId: 10, categoryId: 7 }),
      );
    });

    it("saves the new supplier's category, not the previous supplier's, when saving creates it", () => {
      const review = load({ ...matched, items: [line(4), line(4)] }, list);
      review.selectSupplier(null); // the user clears the matched supplier; its default stays

      review.save();
      review.onSupplierCreated(supplier(10, null));

      // No default: the lines' shared category is prefilled again (D-5).
      expect(ocr.validate).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ supplierId: 10, categoryId: 4 }),
      );
    });
  });
});
