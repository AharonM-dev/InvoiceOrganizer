import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  computed,
  forwardRef,
  inject,
  input,
  model,
} from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { Select } from 'primeng/select';
import { COPY } from '../../../core/copy/he';
import {
  DOCUMENT_TYPE_LABELS,
  DocumentType,
  FieldSources,
} from '../../../shared/data-access/invoices/invoice.model';
import { Chip } from '../../../shared/ui/chip/chip';
import { Field, FieldControl } from '../../../shared/ui/field/field';
import { InvoiceWarning, WarningAnchor, formatMoney } from '../data-access/check-messages';
import { AMOUNT_TOLERANCE } from '../data-access/invoice-checks';
import { InvoiceEditor } from '../data-access/invoice-editor';
import { DraftField, DraftLine, lineAmount } from '../data-access/invoice-draft';

const COMMON_CURRENCIES = ['ILS', 'USD', 'EUR', 'GBP'];

/** The id of a field's control, so a warning or an error can move focus to it. */
export const FIELD_IDS = {
  supplier: 'inv-supplier',
  supplierName: 'inv-supplier-name',
  supplierTaxId: 'inv-supplier-tax-id',
  invoiceNumber: 'inv-number',
  invoiceDate: 'inv-date',
  documentType: 'inv-type',
  categoryId: 'inv-category',
  subtotal: 'inv-subtotal',
  vatAmount: 'inv-vat',
  total: 'inv-total',
  allocationNumber: 'inv-allocation',
  addLine: 'inv-add-line',
  currency: 'inv-currency',
  dueDate: 'inv-due',
  isPaid: 'inv-paid',
} as const;

export const lineFieldId = (key: number, part: 'name' | 'price' | 'quantity' | 'category') =>
  `inv-line-${key}-${part}`;

/** An amount as the fields show it: two decimals ("999.90"). */
export function amountText(value: number | null): string {
  return value == null ? '' : value.toFixed(2);
}

/** No part smaller than an agora: two decimals show it exactly. */
function inAgorot(value: number): boolean {
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

/**
 * An amount field (`type="number"`) that shows two decimals, "999.90", when the amount loads and
 * when the field loses focus (B6). Typing stays free: nothing is reformatted while the field has
 * focus, and an amount with more than two decimals is left as typed, so what is checked is what
 * shows. It replaces Angular's number accessor on the inputs that carry it (a custom accessor
 * wins), with the same parsing.
 */
@Directive({
  selector: 'input[type=number][appAmountInput]',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => AmountInput), multi: true },
  ],
  host: {
    '(input)': 'onInput()',
    '(blur)': 'onBlur()',
  },
})
export class AmountInput implements ControlValueAccessor {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private onChange: (value: number | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: number | null): void {
    // The model echoing what is being typed: rewriting it would turn "999.9" into "999.90" mid-word.
    if (this.el === this.el.ownerDocument.activeElement && this.parsed() === (value ?? null))
      return;
    this.el.value = value == null ? '' : inAgorot(value) ? amountText(value) : String(value);
  }

  registerOnChange(fn: (value: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.el.disabled = disabled;
  }

  protected onInput(): void {
    this.onChange(this.parsed());
  }

  protected onBlur(): void {
    this.onTouched();
    const value = this.parsed();
    if (value != null && inAgorot(value)) this.el.value = amountText(value);
  }

  private parsed(): number | null {
    return this.el.value === '' ? null : parseFloat(this.el.value);
  }
}

/**
 * The fields of an invoice, in the order of spec §4.3: supplier, number, date, document type,
 * category, the three amounts, the allocation number, the lines ("לא חובה") with "סכום הפריטים"
 * against the printed pre-VAT amount, and "פרטים נוספים" (currency, due date, paid), folded.
 * Each field shows its mark, its warnings and its error. Edits go to the editor.
 */
@Component({
  selector: 'app-invoice-fields',
  imports: [FormsModule, Select, Field, FieldControl, Chip, AmountInput],
  templateUrl: './invoice-fields.html',
  styleUrl: './invoice-fields.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvoiceFields {
  readonly editor = input.required<InvoiceEditor>();
  readonly errors = input<Partial<Record<DraftField, string>>>({});
  readonly disabled = input(false);
  /** "פרטים נוספים" is open: the page opens it to show an error inside. */
  readonly moreOpen = model(false);

  protected readonly copy = COPY.invoice.fields;
  protected readonly ids = FIELD_IDS;
  protected readonly lineId = lineFieldId;
  protected readonly documentTypes = Object.entries(DOCUMENT_TYPE_LABELS) as [
    DocumentType,
    string,
  ][];

  protected readonly draft = computed(() => this.editor().draft());
  /** p-select takes a mutable array. */
  protected readonly supplierOptions = computed(() => [...this.editor().suppliers()]);

  /** The common codes, plus the invoice's own if it is another one. */
  protected readonly currencies = computed(() => {
    const current = this.draft().currency?.toUpperCase();
    return current && !COMMON_CURRENCIES.includes(current)
      ? [...COMMON_CURRENCIES, current]
      : COMMON_CURRENCIES;
  });

  /** Under a supplier from the list: what the document named, when it named one. */
  protected readonly inDocument = computed(() => {
    const editor = this.editor();
    if (editor.kind !== 'draft') return '';
    const { supplierName, supplierTaxId } = editor.loaded;
    const parts = [supplierName, supplierTaxId ? this.copy.taxIdShort(supplierTaxId) : ''];
    const text = parts.filter(Boolean).join(' · ');
    return text ? this.copy.inDocument(text) : '';
  });

  /** "ספק חדש · יישמר עם האישור", while approving (a saved invoice saves with "שמור"). */
  protected readonly showNewSupplier = computed(
    () => this.editor().kind !== 'saved' && this.editor().newSupplier(),
  );
  /** Manual entry's button is "שמור", so its hint says "יישמר כשתשמור" (T-8 rr). */
  protected readonly newSupplierText = computed(() =>
    this.editor().kind === 'new' ? this.copy.newSupplierOnSave : this.copy.newSupplier,
  );

  /** The printed pre-VAT amount, and whether "סכום הפריטים" matches it. */
  protected readonly itemsAgainst = computed(() => {
    const printed = this.editor().printedPreVat();
    if (printed == null) return null;
    return {
      text: this.copy.itemsSumAgainst(this.money(printed)),
      matches: Math.abs(printed - this.editor().itemsTotal()) <= AMOUNT_TOLERANCE,
    };
  });

  protected money(amount: number): string {
    return formatMoney(amount, this.editor().currency());
  }

  protected lineAmountText(line: DraftLine): string {
    return this.money(lineAmount(line));
  }

  protected markText(field: keyof FieldSources): string {
    const mark = this.editor().mark(field);
    return mark && mark !== 'none' ? COPY.fieldMarks[mark] : '';
  }

  protected markIcon(field: keyof FieldSources): string {
    return this.editor().mark(field) === 'edited' ? 'pi-pencil' : 'pi-file';
  }

  protected warningsAt(anchor: WarningAnchor, line?: number): string[] {
    return this.editor()
      .warnings()
      .filter((w: InvoiceWarning) => w.anchor === anchor && (line == null || w.line === line))
      .map((w) => w.inline);
  }

  protected error(field: DraftField): string {
    return this.errors()[field] ?? '';
  }

  protected setDate(field: 'invoiceDate' | 'dueDate', value: string): void {
    this.editor().patch({ [field]: value || null });
  }

  protected setAmount(field: 'subtotal' | 'vatAmount' | 'total', value: number | null): void {
    this.editor().patch({ [field]: value ?? null });
  }

  protected addLine(): void {
    const key = this.editor().addLine();
    // The new line's name, once it renders.
    setTimeout(() => document.getElementById(lineFieldId(key, 'name'))?.focus());
  }

  protected removeLine(key: number, index: number): void {
    this.editor().removeLine(key);
    // Focus stays in the list: the line that took its place, else the add button.
    const next = this.draft().lines[index] ?? this.draft().lines[index - 1];
    setTimeout(() =>
      document.getElementById(next ? lineFieldId(next.key, 'name') : FIELD_IDS.addLine)?.focus(),
    );
  }

  protected onMoreToggle(event: Event): void {
    this.moreOpen.set((event.target as HTMLDetailsElement).open);
  }
}
