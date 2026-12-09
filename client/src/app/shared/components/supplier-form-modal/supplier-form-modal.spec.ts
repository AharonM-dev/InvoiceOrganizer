import { SimpleChange } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Subject } from 'rxjs';
import { Supplier } from '../../data-access/suppliers/supplier.model';
import { SupplierService } from '../../data-access/suppliers/supplier.service';
import { SupplierFormModal } from './supplier-form-modal';

describe('SupplierFormModal busy guard', () => {
  let response: Subject<Supplier>;
  let create: jasmine.Spy;
  let modal: SupplierFormModal;

  beforeEach(() => {
    response = new Subject<Supplier>();
    create = jasmine.createSpy('create').and.returnValue(response);
    modal = new SupplierFormModal(new FormBuilder(), { create } as unknown as SupplierService);
    modal.form.setValue({
      name: 'Acme',
      taxId: '512345678',
      dealerType: null,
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

  it('opens with the supplier and saves it with PUT, keeping the leading zero', () => {
    const create = jasmine.createSpy('create');
    const update = jasmine.createSpy('update').and.returnValue(new Subject<Supplier>());
    const modal = new SupplierFormModal(new FormBuilder(), {
      create,
      update,
    } as unknown as SupplierService);

    modal.supplier = supplier;
    modal.visible = true;
    modal.ngOnChanges({ visible: new SimpleChange(false, true, false) });
    modal.form.patchValue({ dealerType: 'Licensed' });
    modal.save();

    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      7,
      jasmine.objectContaining({
        name: 'Acme',
        taxId: '012345674',
        dealerType: 'Licensed',
        defaultCategoryId: 3,
      }),
    );
  });
});
