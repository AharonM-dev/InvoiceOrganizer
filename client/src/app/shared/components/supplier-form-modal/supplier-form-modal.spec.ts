import { SimpleChange, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { Subject } from 'rxjs';
import { Supplier } from '../../data-access/suppliers/supplier.model';
import { SupplierService } from '../../data-access/suppliers/supplier.service';
import { SupplierFormModal } from './supplier-form-modal';
import { Device } from '../../../layout/shell/device';

describe('SupplierFormModal busy guard', () => {
  let response: Subject<Supplier>;
  let create: jasmine.Spy;
  let modal: SupplierFormModal;

  beforeEach(() => {
    response = new Subject<Supplier>();
    create = jasmine.createSpy('create').and.returnValue(response);
    modal = TestBed.runInInjectionContext(
      () => new SupplierFormModal(new FormBuilder(), { create } as unknown as SupplierService),
    );
    modal.form.setValue({
      name: 'Acme',
      taxId: '512345678',
      defaultCategoryId: null,
      contactEmail: '',
      phoneNumber: '',
      address: '',
    });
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

describe('SupplierFormModal edit', () => {
  const supplier: Supplier = {
    id: 7,
    name: 'Acme',
    taxId: '012345674',
    dealerType: 'Company',
    defaultCategoryId: 3,
  };

  function openModal(target: Supplier | null) {
    const create = jasmine.createSpy('create').and.returnValue(new Subject<Supplier>());
    const update = jasmine.createSpy('update').and.returnValue(new Subject<Supplier>());
    const modal = TestBed.runInInjectionContext(
      () =>
        new SupplierFormModal(new FormBuilder(), {
          create,
          update,
        } as unknown as SupplierService),
    );
    modal.supplier = target;
    modal.visible = true;
    modal.ngOnChanges({ visible: new SimpleChange(false, true, false) });
    return { modal, create, update };
  }

  it('opens with the supplier and saves it with PUT, keeping the leading zero', () => {
    const { modal, create, update } = openModal(supplier);
    modal.form.patchValue({ defaultCategoryId: 4 });
    modal.save();

    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      7,
      jasmine.objectContaining({ name: 'Acme', taxId: '012345674', defaultCategoryId: 4 }),
    );
  });

  it('sends the stored dealer type back unchanged; the form has no such field (G2-08)', () => {
    const { modal, update } = openModal(supplier);
    expect(modal.form.contains('dealerType')).toBeFalse();
    modal.save();
    expect(update.calls.mostRecent().args[1].dealerType).toBe('Company');
  });

  it('sends no dealer type for a new supplier', () => {
    const { modal, create } = openModal(null);
    modal.form.patchValue({ name: 'New one', taxId: '512345678' });
    modal.save();
    expect(create.calls.mostRecent().args[0].dealerType).toBeNull();
  });
});

describe('SupplierFormModal rendering', () => {
  let fixture: ComponentFixture<SupplierFormModal>;
  const phone = signal(false);
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: SupplierService, useValue: {} },
        { provide: Device, useValue: { phone: phone.asReadonly() } },
      ],
    });
    fixture = TestBed.createComponent(SupplierFormModal);
    document.body.appendChild(el());
  });

  afterEach(() => {
    fixture.destroy();
    el().remove();
  });

  async function show(sheetOnPhone: boolean, onPhone: boolean): Promise<void> {
    phone.set(onPhone);
    fixture.componentRef.setInput('sheetOnPhone', sheetOnPhone);
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
  }

  it('is a dialog by default, even on a phone, with no dealer-type field', async () => {
    await show(false, true);
    const dialog = el().querySelector('dialog.wf-dialog') as HTMLDialogElement;
    expect(dialog.open).toBeTrue();
    expect(el().querySelector('dialog.wf-sheet')).toBeNull();
    expect(el().querySelector('#supplier-dealer-type')).toBeNull();
  });

  it('stays a dialog with [sheetOnPhone] on a wider screen', async () => {
    await show(true, false);
    expect(el().querySelector('dialog.wf-dialog')).not.toBeNull();
    expect(el().querySelector('dialog.wf-sheet')).toBeNull();
  });

  it('is a bottom sheet with [sheetOnPhone] on a phone, the save button last', async () => {
    await show(true, true);
    const sheet = el().querySelector('dialog.wf-sheet') as HTMLDialogElement;
    expect(sheet.open).toBeTrue();
    expect(el().querySelector('dialog.wf-dialog')).toBeNull();
    expect(sheet.getAttribute('aria-label')).toBe('הוספת ספק חדש');
    const actions = sheet.querySelectorAll('.form-sheet-actions button');
    expect(actions.length).toBe(2);
    expect(actions[1].textContent).toContain('שמור ספק');
  });
});
