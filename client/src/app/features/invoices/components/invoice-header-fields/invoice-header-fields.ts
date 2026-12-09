import { Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Category } from '../../../../shared/data-access/categories/category.model';
import { DOCUMENT_TYPE_LABELS, DocumentType } from '../../models/invoice.model';
import { InvoiceHeaderValue } from '../../data-access/invoice-form';

const COMMON_CURRENCIES = ['ILS', 'USD', 'EUR', 'GBP'];

/**
 * Document details of an invoice: type, the amounts printed on it, currency, allocation number,
 * due date, paid, and the default category for lines without one. Used by the review screen and
 * by the invoice form. Stateless: it shows `value` and emits each change as a patch.
 */
@Component({
  selector: 'app-invoice-header-fields',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './invoice-header-fields.html',
  styleUrl: './invoice-header-fields.css',
})
export class InvoiceHeaderFields {
  readonly value = input.required<InvoiceHeaderValue>();
  readonly categories = input<Category[]>([]);
  readonly disabled = input(false);
  /** Prefix for the inputs' ids, so labels stay unique on a page. */
  readonly idPrefix = input('ih');

  readonly changed = output<Partial<InvoiceHeaderValue>>();

  readonly documentTypes = Object.entries(DOCUMENT_TYPE_LABELS) as [DocumentType, string][];

  /** The common codes, plus the invoice's own if it is another one. */
  readonly currencies = computed(() => {
    const current = this.value().currency?.toUpperCase();
    return current && !COMMON_CURRENCIES.includes(current)
      ? [...COMMON_CURRENCIES, current]
      : COMMON_CURRENCIES;
  });

  id(name: string): string {
    return `${this.idPrefix()}-${name}`;
  }

  patch(patch: Partial<InvoiceHeaderValue>): void {
    this.changed.emit(patch);
  }
}
