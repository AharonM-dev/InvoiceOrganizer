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
      supNum: '512345678',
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
