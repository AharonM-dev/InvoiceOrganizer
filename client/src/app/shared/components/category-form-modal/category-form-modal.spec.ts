import { FormBuilder } from '@angular/forms';
import { Subject } from 'rxjs';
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
    modal = new CategoryFormModal(new FormBuilder(), { create } as unknown as CategoryService);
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
