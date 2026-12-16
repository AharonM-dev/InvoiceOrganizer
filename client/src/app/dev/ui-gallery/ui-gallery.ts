import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { DatePicker } from 'primeng/datepicker';
import { Select } from 'primeng/select';
import { ToastModule } from 'primeng/toast';
import {
  ChartColorsService,
  categoryColor,
  categoryDoughnutData,
  categoryDoughnutOptions,
  overviewTrendOptions,
  spendAreaStyle,
} from '../../core/theme/chart-theme';
import { Alert } from '../../shared/ui/alert/alert';
import { BottomSheet } from '../../shared/ui/bottom-sheet/bottom-sheet';
import { Brand } from '../../shared/ui/brand/brand';
import { Chip } from '../../shared/ui/chip/chip';
import { ChartComponent } from '../../shared/ui/chart/chart';
import { CollapsibleArea } from '../../shared/ui/collapsible-area/collapsible-area';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { WfDialog } from '../../shared/ui/dialog/wf-dialog';
import { EmptyIllustration } from '../../shared/ui/empty-illustration/empty-illustration';
import { Field, FieldControl } from '../../shared/ui/field/field';
import { KpiCard } from '../../shared/ui/kpi-card/kpi-card';
import { Menu, MenuHeader, MenuItem } from '../../shared/ui/menu/menu';
import { PageState, PageStateLayout } from '../../shared/ui/page-state/page-state';
import { StatusPill } from '../../shared/ui/status-pill/status-pill';
import { ToastHost } from '../../shared/ui/toast/toast-host';
import { ToastService } from '../../shared/ui/toast/toast.service';

/** How long the gallery's fake async actions keep a dialog busy. */
const BUSY_MS = 1500;

type ConfirmDemo = 'primary' | 'danger' | 'disabled';

/**
 * Kitchen sink for the design system (FRONTEND_DESIGN_PLAN.md D7): every shared/ui component and
 * styles/primitives.css class in its states, plus the PrimeNG components the app keeps.
 *
 * Development only: the route comes from dev.routes.ts, which the production build replaces with
 * an empty list (angular.json `fileReplacements`), so neither the route nor this chunk ships.
 * Everything shown here is sample data for the gallery, never data from the API.
 */
@Component({
  selector: 'app-ui-gallery',
  imports: [
    FormsModule,
    Select,
    DatePicker,
    ToastModule,
    Alert,
    Brand,
    Chip,
    Field,
    FieldControl,
    ChartComponent,
    ConfirmDialog,
    WfDialog,
    KpiCard,
    PageState,
    Menu,
    MenuHeader,
    MenuItem,
    BottomSheet,
    ToastHost,
    StatusPill,
    CollapsibleArea,
    EmptyIllustration,
  ],
  providers: [MessageService],
  templateUrl: './ui-gallery.html',
  styleUrl: './ui-gallery.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UiGallery {
  private readonly messages = inject(MessageService);
  private readonly toasts = inject(ToastService);
  private readonly chartColors = inject(ChartColorsService).colors;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  protected readonly sections = [
    { id: 'buttons', label: 'כפתורים' },
    { id: 'inputs', label: 'שדות' },
    { id: 'segmented', label: 'Segmented' },
    { id: 'tags', label: 'תגיות' },
    { id: 'surface', label: 'כרטיס' },
    { id: 'table', label: 'טבלה' },
    { id: 'alert', label: 'app-alert' },
    { id: 'field', label: 'app-field' },
    { id: 'chip', label: 'app-chip' },
    { id: 'page-state', label: 'app-page-state' },
    { id: 'kpi-card', label: 'app-kpi-card' },
    { id: 'brand', label: 'app-brand' },
    { id: 'chart', label: 'app-chart' },
    { id: 'dialog', label: 'wf-dialog' },
    { id: 'confirm-dialog', label: 'app-confirm-dialog' },
    { id: 'menu', label: 'app-menu' },
    { id: 'bottom-sheet', label: 'app-bottom-sheet' },
    { id: 'toast', label: 'app-toast-host' },
    { id: 'status-pill', label: 'app-status-pill' },
    { id: 'collapsible-area', label: 'app-collapsible-area' },
    { id: 'empty-illustration', label: 'app-empty-illustration' },
    { id: 'sr-only', label: '.sr-only' },
    { id: 'primeng', label: 'PrimeNG' },
  ];

  protected readonly pageStateLayouts: PageStateLayout[] = ['stack', 'row', 'centered-row'];

  // ---- Sample data (gallery only) ----

  protected readonly rows = [
    { supplier: 'ספק לדוגמה א׳', date: '01/12/2026', amount: '₪1,250.00', status: 'success' },
    { supplier: 'ספק לדוגמה ב׳', date: '28/11/2026', amount: '₪89.90', status: 'warn' },
    { supplier: 'ספק לדוגמה ג׳', date: '15/11/2026', amount: '₪4,020.00', status: 'danger' },
  ] as const;

  protected readonly statusLabel = { success: 'אושר', warn: 'ממתין', danger: 'נכשל' } as const;

  protected readonly selectOptions = [
    { id: 1, name: 'אפשרות ראשונה' },
    { id: 2, name: 'אפשרות שנייה' },
    { id: 3, name: 'אפשרות שלישית' },
  ];

  protected readonly selected = signal<number | null>(null);
  protected readonly selectedPreset = signal<number | null>(2);
  protected readonly date = signal<Date | null>(null);
  protected readonly dateRange = signal<Date[] | null>(null);
  protected readonly segmented = signal('month');

  protected readonly lineData = computed(() => ({
    labels: ['יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'],
    datasets: [
      { label: 'סדרה לדוגמה', data: [3, 5, 4, 7, 6, 8], ...spendAreaStyle(this.chartColors()) },
    ],
  }));
  protected readonly lineOptions = computed(() => overviewTrendOptions(this.chartColors()));

  protected readonly doughnutData = computed(() => {
    const c = this.chartColors();
    return categoryDoughnutData(
      c,
      ['א׳', 'ב׳', 'ג׳', 'ד׳'].map((name, i) => ({
        name: `קטגוריה ${name}`,
        value: 4 - i,
        color: categoryColor(c, i),
      })),
    );
  });
  protected readonly doughnutOptions = categoryDoughnutOptions();

  // ---- Alerts ----

  protected readonly alertVisible = signal(true);
  /** app-field: the allocation number's warning, as on the invoice screen. */
  protected readonly galleryWarnings = ['לא נמצא בחשבונית · אפשר לאשר גם בלעדיו'];

  // ---- Dialogs ----

  protected readonly modalOpen = signal(false);
  protected readonly modalBusy = signal(false);
  protected readonly sheetOpen = signal(false);
  protected readonly confirmOpen = signal<ConfirmDemo | null>(null);
  protected readonly confirmBusy = signal(false);
  protected readonly bottomSheetOpen = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  protected toast(severity: 'success' | 'info' | 'warn' | 'error'): void {
    this.messages.add({ severity, summary: 'הודעה לדוגמה', detail: `severity: ${severity}` });
  }

  /** A global toast (ToastService), as the capture action shows them. */
  protected showToast(tone: 'info' | 'error'): void {
    if (tone === 'info') {
      this.toasts.show({
        text: 'הועלתה',
        detail: 'invoice-example.pdf',
        action: { label: 'פתח', run: () => undefined },
      });
    } else {
      this.toasts.show({ text: 'הקובץ "notes.docx" אינו נתמך.', tone: 'error' });
    }
  }

  /** Save in the modal: busy for a moment, then close. */
  protected saveModal(): void {
    this.modalBusy.set(true);
    this.later(() => {
      this.modalBusy.set(false);
      this.modalOpen.set(false);
    });
  }

  protected confirm(): void {
    this.confirmBusy.set(true);
    this.later(() => {
      this.confirmBusy.set(false);
      this.confirmOpen.set(null);
    });
  }

  private later(fn: () => void): void {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, BUSY_MS);
    this.timers.add(id);
  }
}
