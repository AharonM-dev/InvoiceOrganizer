import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, forkJoin, map, of, switchMap } from 'rxjs';
import { COPY } from '../../../core/copy/he';
import { parseHttpError } from '../../../core/http/problem-details';
import { CaptureInputs } from '../../../layout/capture/capture-inputs';
import { Device } from '../../../layout/shell/device';
import { ShellState } from '../../../layout/shell/shell-state';
import { DocumentViewer } from '../../../shared/components/document-viewer/document-viewer';
import { Category } from '../../../shared/data-access/categories/category.model';
import { CategoryService } from '../../../shared/data-access/categories/category.service';
import {
  InvoiceSearchResult,
  InvoiceSearchRow,
  InvoiceSearchSummary,
} from '../../../shared/data-access/invoices/invoice.model';
import { Supplier } from '../../../shared/data-access/suppliers/supplier.model';
import { SupplierService } from '../../../shared/data-access/suppliers/supplier.service';
import {
  formatDmy,
  formatIls,
  formatMoney,
  periodLabel,
} from '../../../shared/format/dates-and-money';
import { BottomSheet } from '../../../shared/ui/bottom-sheet/bottom-sheet';
import { WfDialog } from '../../../shared/ui/dialog/wf-dialog';
import { Menu, MenuItem } from '../../../shared/ui/menu/menu';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { StatusPill } from '../../../shared/ui/status-pill/status-pill';
import {
  FilterOptions,
  InvoiceFilters,
  NO_FILTERS,
  activeFilterCount,
  filtersFromParams,
  filtersToParams,
  isNarrowed,
  sameFilters,
  toSearchQuery,
  withKnownValues,
} from '../data-access/invoice-filters';
import { InvoiceSearchService, PeriodOption } from '../data-access/invoice-search.service';

/** How long typing waits before it searches (spec §4.2: about 300 ms). */
export const SEARCH_DEBOUNCE_MS = 300;

type LoadState = 'loading' | 'ready' | 'error';
type FilterKey = 'period' | 'supplier' | 'category' | 'range';

interface Options {
  periods: PeriodOption[];
  suppliers: Supplier[];
  categories: Category[];
}

interface SearchRequest {
  filters: InvoiceFilters;
  offset: number;
}

interface SearchResponse {
  request: SearchRequest;
  result?: InvoiceSearchResult;
  error?: unknown;
}

/** A filter that is on, as a chip with ✕. */
interface ActiveChip {
  key: FilterKey;
  label: string;
}

/** A 400 from the search, shown beside the date range (spec §4.2). */
interface FilterError {
  message: string;
  /** The message is about the dates: the date fields are marked invalid. */
  range: boolean;
}

/** What a row shows, formatted once. */
interface Row {
  id: number;
  supplier: string;
  date: string;
  number: string;
  category: string;
  uncategorized: boolean;
  total: string;
  pending: boolean;
  hasFile: boolean;
}

/**
 * חשבוניות, the archive (spec §4.2, B3 §4). One search across every period, filters for period,
 * supplier, category and a date range, one summary card from the server, and "עוד 20". The search
 * and the filters live in the query string, so back, reload and a shared link keep them; a value
 * the user doesn't have is dropped quietly.
 *
 * Phone: a "מסננים (2)" button opens a bottom sheet, and the rows are two lines. Tablet: chips that
 * open menus, and a table. Desktop: the table gets a "מקור" column that opens the original file.
 * The whole row opens the invoice; delete lives inside the invoice, not here.
 */
@Component({
  selector: 'app-invoices-list',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    BottomSheet,
    CaptureInputs,
    DocumentViewer,
    Menu,
    MenuItem,
    PageState,
    StatusPill,
    WfDialog,
  ],
  templateUrl: './invoices.html',
  styleUrl: './invoices.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
  },
})
export class Invoices {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly search = inject(InvoiceSearchService);
  private readonly supplierService = inject(SupplierService);
  private readonly categoryService = inject(CategoryService);
  private readonly shell = inject(ShellState);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly device = inject(Device);

  protected readonly copy = COPY.invoices;
  protected readonly common = COPY.common;
  protected readonly status = COPY.status;
  protected readonly captureCopy = COPY.capture;

  /** The periods, suppliers and categories the filters offer; null until they load. */
  protected readonly options = signal<Options | null>(null);
  /** The filters the list shows, as validated from the URL. */
  protected readonly filters = signal<InvoiceFilters>(NO_FILTERS);
  /** The search field as typed; it reaches the URL after SEARCH_DEBOUNCE_MS. */
  protected readonly searchText = signal(filtersFromParams(this.route.snapshot.queryParamMap).q);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal('');
  protected readonly filterError = signal<FilterError | null>(null);
  /** A new search while rows are shown: they stay, dimmed, until it answers. */
  protected readonly refreshing = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly moreError = signal<string | null>(null);

  private readonly items = signal<InvoiceSearchRow[]>([]);
  protected readonly rowCount = signal(0);
  protected readonly nextOffset = signal<number | null>(null);
  protected readonly summary = signal<InvoiceSearchSummary | null>(null);

  protected readonly sheetOpen = signal(false);
  protected readonly rangeOpen = signal(false);
  /** The invoice whose original file is open in the side sheet. */
  protected readonly viewing = signal<Row | null>(null);

  private readonly rangeAnchor = viewChild<ElementRef<HTMLElement>>('rangeAnchor');
  private readonly rangeTrigger = viewChild<ElementRef<HTMLButtonElement>>('rangeTrigger');
  private readonly moreButton = viewChild<ElementRef<HTMLButtonElement>>('moreButton');

  private readonly queryParams = toSignal(this.route.queryParamMap, { requireSync: true });
  private readonly requests = new Subject<SearchRequest>();
  private readonly typed = new Subject<string>();
  private optionsFailed = false;
  private searched = false;
  /** The URL's search text when it was last applied: the field follows only a change of it. */
  private appliedQ = this.searchText();
  /** The text typing last sent to the URL, so its own echo doesn't overwrite newer typing. */
  private sentQ: string | null = null;

  protected readonly rows = computed(() => this.items().map((item) => this.toRow(item)));
  protected readonly filterCount = computed(() => activeFilterCount(this.filters()));
  protected readonly narrowed = computed(() => isNarrowed(this.filters()));

  protected readonly chips = computed<ActiveChip[]>(() => {
    const f = this.filters();
    const o = this.options();
    const chips: ActiveChip[] = [];
    if (f.period) {
      const p = o?.periods.find((x) => x.start === f.period);
      chips.push({ key: 'period', label: p ? periodLabel(p.start, p.end) : f.period });
    }
    if (f.supplierId !== null) {
      const s = o?.suppliers.find((x) => x.id === f.supplierId);
      chips.push({ key: 'supplier', label: s?.name ?? String(f.supplierId) });
    }
    if (f.noCategory) {
      chips.push({ key: 'category', label: this.copy.noCategory });
    } else if (f.categoryId !== null) {
      const c = o?.categories.find((x) => x.id === f.categoryId);
      chips.push({ key: 'category', label: c?.name ?? String(f.categoryId) });
    }
    if (f.from || f.to) {
      chips.push({
        key: 'range',
        label: this.copy.rangeChip(f.from && formatDmy(f.from), f.to && formatDmy(f.to)),
      });
    }
    return chips;
  });

  private readonly optionSets = computed<FilterOptions | null>(() => {
    const o = this.options();
    if (!o) return null;
    return {
      periodStarts: new Set(o.periods.map((p) => p.start)),
      supplierIds: new Set(o.suppliers.map((s) => s.id)),
      categoryIds: new Set(o.categories.map((c) => c.id)),
    };
  });

  constructor() {
    this.loadOptions();

    // The URL is the source of the filters: a link, back, reload or a filter change all land here.
    effect(() => {
      const params = this.queryParams();
      const options = this.optionSets();
      if (!options) return;
      untracked(() => this.applyUrl(params, options));
    });

    // One search at a time: a new one cancels the one still running.
    this.requests
      .pipe(
        switchMap((request) =>
          this.search.search(toSearchQuery(request.filters, request.offset)).pipe(
            map((result): SearchResponse => ({ request, result })),
            catchError((error: unknown) => of<SearchResponse>({ request, error })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((response) => this.onResponse(response));

    this.typed
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), takeUntilDestroyed())
      // The field's current text, not the debounced value: a clear in the meantime wins.
      .subscribe(() => {
        this.sentQ = this.searchText().trim();
        this.navigate({ ...this.navBase(), q: this.searchText() }, true);
      });
  }

  // ---- Search and filters --------------------------------------------------------------------

  protected onSearchInput(value: string): void {
    this.searchText.set(value);
    this.typed.next(value);
  }

  protected setPeriod(start: string | null): void {
    this.patch({ period: start || null });
  }

  protected setSupplier(value: number | string | null): void {
    const id = value === null || value === '' ? null : Number(value);
    this.patch({ supplierId: id });
  }

  /** `none` is "ללא קטגוריה"; '' or null clears the filter. */
  protected setCategory(value: number | string | null): void {
    if (value === 'none') this.patch({ categoryId: null, noCategory: true });
    else if (value === null || value === '') this.patch({ categoryId: null, noCategory: false });
    else this.patch({ categoryId: Number(value), noCategory: false });
  }

  protected setFrom(value: string): void {
    this.patch({ from: value || null });
  }

  protected setTo(value: string): void {
    this.patch({ to: value || null });
  }

  protected remove(key: FilterKey): void {
    switch (key) {
      case 'period':
        return this.patch({ period: null });
      case 'supplier':
        return this.patch({ supplierId: null });
      case 'category':
        return this.patch({ categoryId: null, noCategory: false });
      case 'range':
        return this.patch({ from: null, to: null });
    }
  }

  /** "ניקוי מסננים": every filter and the search text. */
  protected clearAll(): void {
    this.searchText.set('');
    this.navigate(NO_FILTERS);
  }

  protected categoryValue(): string {
    const f = this.filters();
    if (f.noCategory) return 'none';
    return f.categoryId === null ? '' : String(f.categoryId);
  }

  protected periodName(p: PeriodOption): string {
    return periodLabel(p.start, p.end);
  }

  // ---- The date range popover (tablet and desktop) -------------------------------------------

  protected toggleRange(): void {
    if (this.rangeOpen()) {
      this.closeRange(false);
      return;
    }
    this.rangeOpen.set(true);
    afterNextRender(
      () => this.rangeAnchor()?.nativeElement.querySelector<HTMLInputElement>('input')?.focus(),
      { injector: this.injector },
    );
  }

  protected closeRange(restoreFocus: boolean): void {
    if (!this.rangeOpen()) return;
    this.rangeOpen.set(false);
    if (restoreFocus) this.rangeTrigger()?.nativeElement.focus();
  }

  protected onRangeKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.closeRange(true);
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (!this.rangeOpen()) return;
    const target = event.target as Node | null;
    if (target && this.rangeAnchor()?.nativeElement.contains(target)) return;
    this.closeRange(false);
  }

  // ---- Rows ----------------------------------------------------------------------------------

  /** A click anywhere on a table row opens the invoice; its link and buttons act on their own. */
  protected onRowClick(row: Row, event: MouseEvent): void {
    if ((event.target as Element | null)?.closest('a, button')) return;
    void this.router.navigate(['/invoices', row.id]);
  }

  protected openFile(row: Row): void {
    this.viewing.set(row);
  }

  protected closeFile(): void {
    this.viewing.set(null);
  }

  protected loadMore(): void {
    const offset = this.nextOffset();
    // Not while a new search is on its way: its page 2 would be added to the old rows.
    if (offset === null || this.loadingMore() || this.refreshing()) return;
    this.loadingMore.set(true);
    this.moreError.set(null);
    this.requests.next({ filters: this.filters(), offset });
  }

  protected retry(): void {
    if (this.optionsFailed) this.loadOptions();
    else this.startSearch();
  }

  /** The empty state's capture action: the sheet on a phone, else the file picker. */
  protected capture(inputs: CaptureInputs): void {
    if (this.device.phone()) this.shell.captureSheetOpen.set(true);
    else inputs.pickFiles();
  }

  protected money(amount: number): string {
    return formatIls(amount);
  }

  // ---- Loading -------------------------------------------------------------------------------

  private loadOptions(): void {
    this.optionsFailed = false;
    this.state.set('loading');
    forkJoin({
      periods: this.search.periods(),
      suppliers: this.supplierService.getAll(),
      categories: this.categoryService.getAll(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (options) => this.options.set(options),
        error: (error: unknown) => {
          this.optionsFailed = true;
          this.errorMessage.set(parseHttpError(error, this.copy.loadFailed).message);
          this.state.set('error');
        },
      });
  }

  private applyUrl(params: ParamMap, options: FilterOptions): void {
    const filters = withKnownValues(filtersFromParams(params), options);
    // A value that isn't valid is dropped from the URL too, without a history entry.
    if (!urlMatches(params, filters)) {
      this.navigate(filters, true);
      return;
    }
    // The field follows the URL only when its search changed from outside (a link, back, a
    // clear), never on the echo of typing, so text typed meanwhile is kept.
    if (filters.q !== this.appliedQ) {
      if (filters.q !== this.sentQ && filters.q.trim() !== this.searchText().trim()) {
        this.searchText.set(filters.q);
      }
      this.appliedQ = filters.q;
    }
    if (filters.q === this.sentQ) this.sentQ = null;
    if (this.searched && sameFilters(filters, this.filters())) return;
    this.filters.set(filters);
    this.startSearch();
  }

  private startSearch(): void {
    this.searched = true;
    this.filterError.set(null);
    this.moreError.set(null);
    this.loadingMore.set(false);
    if (this.state() === 'ready') this.refreshing.set(true);
    else this.state.set('loading');
    this.requests.next({ filters: this.filters(), offset: 0 });
  }

  private onResponse({ request, result, error }: SearchResponse): void {
    const more = request.offset > 0;
    if (result) {
      const firstNew = this.items().length;
      const hadFocus = more && document.activeElement === this.moreButton()?.nativeElement;
      this.items.set(more ? [...this.items(), ...result.items] : result.items);
      this.rowCount.set(result.rowCount);
      this.nextOffset.set(result.nextOffset);
      this.summary.set(result.summary);
      this.state.set('ready');
      this.refreshing.set(false);
      this.loadingMore.set(false);
      if (hadFocus) this.focusAfterMore(firstNew);
      return;
    }

    const parsed = parseHttpError(error, this.copy.loadFailed);
    if (more) {
      this.loadingMore.set(false);
      this.moreError.set(parsed.message);
      return;
    }
    this.refreshing.set(false);
    if (parsed.status === 400) {
      // From after to, or a day that doesn't start a period: shown at the dates; the rest stays.
      const range = parsed.fieldErrors['To'] ?? parsed.fieldErrors['From'];
      this.filterError.set({
        message: range ?? parsed.fieldErrors['Period'] ?? parsed.message,
        range: range !== undefined,
      });
      this.state.set('ready');
      return;
    }
    this.errorMessage.set(parsed.message);
    this.state.set('error');
  }

  /** "עוד 20" keeps focus while it stays; on the last page focus moves to the first new row. */
  private focusAfterMore(firstNew: number): void {
    afterNextRender(
      () => {
        if (this.nextOffset() !== null) return;
        this.host.nativeElement.querySelector<HTMLElement>(`[data-row="${firstNew}"]`)?.focus();
      },
      { injector: this.injector },
    );
  }

  private patch(change: Partial<InvoiceFilters>): void {
    this.navigate({ ...this.navBase(), q: this.searchText(), ...change });
  }

  /**
   * The filters a change starts from. Until the filter lists load and the URL is applied,
   * `filters` is still empty, so input that early builds on the URL's own filters (a link from
   * home keeps its supplier and period); they're checked once the lists are in.
   */
  private navBase(): InvoiceFilters {
    return this.searched ? this.filters() : filtersFromParams(this.queryParams());
  }

  private navigate(filters: InvoiceFilters, replaceUrl = false): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: filtersToParams(filters),
      replaceUrl,
    });
  }

  private toRow(item: InvoiceSearchRow): Row {
    const category = item.categoryName?.trim();
    return {
      id: item.id,
      supplier: item.supplierName?.trim() || this.copy.unknownSupplier,
      date: formatDmy(item.invoiceDate),
      number: item.invoiceNumber,
      category: category || this.copy.uncategorized,
      uncategorized: !category,
      total: formatMoney(item.amount, item.currency),
      pending: item.status === 'PendingReview',
      hasFile: item.hasFile,
    };
  }
}

/** Whether the URL already says exactly these filters (other keys are ignored). */
function urlMatches(params: ParamMap, filters: InvoiceFilters): boolean {
  return Object.entries(filtersToParams(filters)).every(
    ([key, value]) => (params.get(key) ?? '') === (value === null ? '' : String(value)),
  );
}
