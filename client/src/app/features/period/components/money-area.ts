import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COPY } from '../../../core/copy/he';
import { Device } from '../../../layout/shell/device';
import { CollapsibleArea } from '../../../shared/ui/collapsible-area/collapsible-area';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { formatIls } from '../data-access/period-format';
import type { CategoryShare } from '../data-access/period.models';
import { PeriodStore } from '../data-access/period.store';

interface MoneyRow {
  key: string;
  name: string;
  amount: string;
  /** Share of the largest row, 0–100, for the neutral bar under the name. */
  share: number;
  /** A supplier's link to its invoices of the period. */
  query: Record<string, string> | null;
}

/**
 * Home's area 4, "לאן הלך הכסף" (spec §4.1, §5.3): categories as the server folds them (up to
 * five named, "אחר" and "ללא קטגוריה") and the top five suppliers, each a name and an amount
 * including VAT. No colour per category: one neutral bar shows the proportion. A supplier opens
 * the invoice list for it and the period; so does "כל N החשבוניות של התקופה" for the period.
 * The list reads those parameters from R6.1 on. On a phone it folds into a row.
 */
@Component({
  selector: 'app-money-area',
  imports: [NgTemplateOutlet, RouterLink, CollapsibleArea, PageState],
  templateUrl: './money-area.html',
  styleUrl: './money-area.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoneyArea {
  protected readonly store = inject(PeriodStore);
  protected readonly device = inject(Device);
  protected readonly copy = COPY.period.money;
  protected readonly loadFailed = COPY.period.loadFailed;
  protected readonly retry = COPY.common.retry;

  private readonly start = computed(() => this.store.summary()?.period.start ?? '');

  protected readonly categories = computed(() =>
    rows(
      (this.store.summary()?.categories ?? []).map((c) => ({
        key: `${c.kind}-${c.categoryId ?? ''}`,
        name: this.categoryName(c),
        amount: c.amount,
        query: null,
      })),
    ),
  );

  protected readonly suppliers = computed(() =>
    rows(
      (this.store.summary()?.suppliers ?? []).map((s) => ({
        key: String(s.supplierId),
        name: s.supplierName,
        amount: s.amount,
        query: { supplierId: String(s.supplierId), period: this.start() },
      })),
    ),
  );

  protected readonly invoiceCount = computed(() => this.store.summary()?.period.invoiceCount ?? 0);
  protected readonly allQuery = computed(() => ({ period: this.start() }));

  /** The folded row's line: the largest category and its amount. */
  protected readonly summaryLine = computed(() => {
    const top = this.categories()[0];
    return top ? `${top.name} · ${top.amount}` : this.copy.none;
  });

  private categoryName(c: CategoryShare): string {
    if (c.kind === 'other') return this.copy.other;
    if (c.kind === 'uncategorized' || !c.categoryName) return this.copy.uncategorized;
    return c.categoryName;
  }
}

function rows(
  items: { key: string; name: string; amount: number; query: Record<string, string> | null }[],
): MoneyRow[] {
  const max = Math.max(0, ...items.map((i) => i.amount));
  return items.map((i) => ({
    key: i.key,
    name: i.name,
    amount: formatIls(i.amount),
    share: max > 0 ? Math.max(0, Math.round((i.amount / max) * 100)) : 0,
    query: i.query,
  }));
}
