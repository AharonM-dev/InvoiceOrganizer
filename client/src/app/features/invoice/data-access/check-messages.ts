import { COPY } from '../../../core/copy/he';
import { ExtractionCheck } from '../../../shared/data-access/invoices/invoice.model';

/**
 * Where a warning shows beside the form: a field, a line, or the "סכום הפריטים" row. The top of
 * the screen lists every warning; "עבור לשדה" moves focus to the control behind its anchor.
 */
export type WarningAnchor =
  | 'supplier'
  | 'invoiceNumber'
  | 'invoiceDate'
  | 'vatAmount'
  | 'total'
  | 'allocationNumber'
  | 'items'
  | 'itemsSum'
  | 'line';

export interface InvoiceWarning {
  code: ExtractionCheck['code'];
  anchor: WarningAnchor;
  /** 1-based, for a line's warning. */
  line?: number;
  /** The control that "עבור לשדה" focuses: the printed amount the lines are compared with. */
  focus?: 'subtotal' | 'total';
  /** The saved invoice a duplicate repeats: the card links to it ("פתח") instead of a field. */
  invoiceId?: number;
  /** The full text, at the top. */
  text: string;
  /** Beside the field; the same as `text` unless the field's label already says what it is about. */
  inline: string;
}

export interface WordingContext {
  /** ISO 4217 code of the invoice, for amounts. */
  currency: string;
  /** Typed by hand (no document was read): the allocation number is "לא הוזן". */
  manual: boolean;
}

/** The warnings for the checks, worded on the client (Q-10), in the checks' order. */
export function describeChecks(
  checks: readonly ExtractionCheck[],
  context: WordingContext,
): InvoiceWarning[] {
  return checks.map((check) => describeCheck(check, context));
}

export function describeCheck(check: ExtractionCheck, context: WordingContext): InvoiceWarning {
  const words = COPY.checks;
  const money = (value: number | undefined) => formatMoney(value ?? 0, context.currency);
  const plain = (anchor: WarningAnchor, text: string): InvoiceWarning => ({
    code: check.code,
    anchor,
    text,
    inline: text,
  });

  switch (check.code) {
    case 'no-lines':
      return plain('items', words['no-lines']);
    case 'line-mismatch': {
      const text = words['line-mismatch'](
        check.line ?? 0,
        money(check.computed),
        money(check.printed),
      );
      return { code: check.code, anchor: 'line', line: check.line, text, inline: text };
    }
    case 'lines-vs-subtotal':
      return {
        ...plain(
          'itemsSum',
          words['lines-vs-subtotal'](money(check.computed), money(check.printed)),
        ),
        focus: 'subtotal',
      };
    case 'lines-vs-total':
      return {
        ...plain('itemsSum', words['lines-vs-total'](money(check.computed), money(check.printed))),
        focus: 'total',
      };
    case 'totals-mismatch':
      return plain(
        'total',
        words['totals-mismatch'](
          money((check.subtotal ?? 0) + (check.vatAmount ?? 0)),
          money(check.total),
        ),
      );
    case 'tax-id-check-digit':
      return plain('supplier', words['tax-id-check-digit']);
    case 'no-date':
      return plain('invoiceDate', words['no-date']);
    case 'future-date':
      return plain('invoiceDate', words['future-date'](formatDate(check.date)));
    case 'old-date':
      return plain('invoiceDate', words['old-date'](formatDate(check.date), check.years ?? 0));
    case 'allocation-missing': {
      const allocation = words.allocation;
      const state = context.manual ? allocation.notEntered : allocation.notFound;
      const why = allocation.why(money(check.threshold));
      return {
        code: check.code,
        anchor: 'allocationNumber',
        text: `${COPY.invoice.fields.allocationNumber}: ${state}. ${why} ${allocation.canApprove}.`,
        inline: `${state} · ${allocation.canApprove}. ${why}`,
      };
    }
    case 'vat-missing':
      return plain('vatAmount', words['vat-missing']);
    case 'duplicate-invoice':
      return { ...plain('invoiceNumber', words['duplicate-invoice']), invoiceId: check.invoiceId };
  }
}

const formatters = new Map<string, Intl.NumberFormat>();

/** "₪1,234.56" in the invoice's currency; a code the browser doesn't know shows after the number. */
export function formatMoney(amount: number, currency: string): string {
  const code = (currency || 'ILS').toUpperCase();
  let formatter = formatters.get(code);
  if (!formatter) {
    try {
      formatter = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: code,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch {
      formatter = new Intl.NumberFormat('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      formatters.set(code, formatter);
      return `${formatter.format(amount)} ${code}`;
    }
    formatters.set(code, formatter);
  }
  const value = Math.abs(amount) < 0.005 ? 0 : amount;
  const text = formatter.format(value).replace('-', '−');
  return formatter.resolvedOptions().style === 'currency' ? text : `${text} ${code}`;
}

/** "28/11/2026", as dates are printed on an invoice. */
export function formatDate(value: string | undefined): string {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
