import { TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { Category } from '../../data-access/categories/category.model';
import { CategoryService } from '../../data-access/categories/category.service';
import { CategoryFormModal } from './category-form-modal';

describe('CategoryFormModal busy guard', () => {
  let response: Subject<Category>;
  let create: jasmine.Spy;
  let modal: CategoryFormModal;

  beforeEach(() => {
    response = new Subject<Category>();
    create = jasmine.createSpy('create').and.returnValue(response);
    TestBed.configureTestingModule({
      providers: [{ provide: CategoryService, useValue: { create } }],
    });
    modal = TestBed.runInInjectionContext(() => new CategoryFormModal());
    modal.form.setValue({ name: 'Travel' });
  });

  it('sends one request on a double save', () => {
    modal.save();
    modal.save();

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('ignores cancel while saving, and allows it again after an error', () => {
    const cancelled = jasmine.createSpy('cancelled');
    modal.cancelled.subscribe(cancelled);

    modal.save();
    modal.cancel();
    expect(cancelled).not.toHaveBeenCalled();

    response.error(new Error('boom'));
    modal.cancel();
    expect(cancelled).toHaveBeenCalledTimes(1);
  });
});

describe('CategoryFormModal rename', () => {
  const category: Category = { id: 5, name: 'Travel', isGlobal: false };

  function openRename(update: jasmine.Spy) {
    const create = jasmine.createSpy('create');
    TestBed.configureTestingModule({
      providers: [{ provide: CategoryService, useValue: { create, update } }],
    });
    const modal = TestBed.runInInjectionContext(() => new CategoryFormModal());
    modal.category = category;
    modal.visible = true;
    modal.ngOnChanges({ visible: new SimpleChange(false, true, false) });
    return { modal, create };
  }

  it('opens with the name and saves the new one with PUT (204: no body)', () => {
    const update = jasmine.createSpy('update').and.returnValue(of(undefined));
    const { modal, create } = openRename(update);
    const saved = jasmine.createSpy('saved');
    modal.saved.subscribe(saved);

    expect(modal.title).toBe('שינוי שם קטגוריה');
    expect(modal.form.value.name).toBe('Travel');
    modal.form.setValue({ name: '  Trips ' });
    modal.save();

    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(5, { name: 'Trips' });
    expect(saved).toHaveBeenCalledWith({ id: 5, name: 'Trips', isGlobal: false });
  });

  it("shows the server's message when the new name already exists (409)", () => {
    const update = jasmine
      .createSpy('update')
      .and.returnValue(
        throwError(
          () => new HttpErrorResponse({ status: 409, error: { message: 'שם תפוס מהשרת' } }),
        ),
      );
    const { modal } = openRename(update);
    modal.form.setValue({ name: 'Food' });
    modal.save();

    expect(modal.errorMessage()).toBe('שם תפוס מהשרת');
    expect(modal.isSaving()).toBeFalse();
  });
});
