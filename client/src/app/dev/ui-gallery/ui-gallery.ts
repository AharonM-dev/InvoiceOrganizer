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
  ChartThemeService,
  categoryColor,
  categoryDoughnutData,
  categoryDoughnutOptions,
  overviewTrendOptions,
  spendAreaStyle,
} from '../../core/theme/chart-theme';
import { Theme, ThemeService } from '../../core/theme/theme.service';
import { Alert } from '../../shared/ui/alert/alert';
import { Brand } from '../../shared/ui/brand/brand';
import { ChartComponent } from '../../shared/ui/chart/chart';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { WfDialog } from '../../shared/ui/dialog/wf-dialog';
import { KpiCard } from '../../shared/ui/kpi-card/kpi-card';
import { PageState, PageStateLayout } from '../../shared/ui/page-state/page-state';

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
    ChartComponent,
    ConfirmDialog,
    WfDialog,
    KpiCard,
    PageState,
  ],
  providers: [MessageService],
  templateUrl: './ui-gallery.html',
  styleUrl: './ui-gallery.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UiGallery {
  private readonly themeService = inject(ThemeService);
  private readonly messages = inject(MessageService);
  private readonly chartColors = inject(ChartThemeService).colors;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  protected readonly theme = this.themeService.theme;
  protected readonly themeOptions: { value: Theme; label: string; icon: string }[] = [
    { value: 'dark', label: 'כהה', icon: 'pi-moon' },
    { value: 'light', label: 'בהיר', icon: 'pi-sun' },
  ];

  protected readonly sections = [
    { id: 'buttons', label: 'כפתורים' },
    { id: 'inputs', label: 'שדות' },
    { id: 'segmented', label: 'Segmented' },
    { id: 'tags', label: 'תגיות' },
    { id: 'surface', label: 'כרטיס' },
    { id: 'table', label: 'טבלה' },
    { id: 'alert', label: 'app-alert' },
    { id: 'page-state', label: 'app-page-state' },
    { id: 'kpi-card', label: 'app-kpi-card' },
    { id: 'brand', label: 'app-brand' },
    { id: 'chart', label: 'app-chart' },
    { id: 'dialog', label: 'wf-dialog' },
    { id: 'confirm-dialog', label: 'app-confirm-dialog' },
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

  // ---- Dialogs ----

  protected readonly modalOpen = signal(false);
  protected readonly modalBusy = signal(false);
  protected readonly sheetOpen = signal(false);
  protected readonly confirmOpen = signal<ConfirmDemo | null>(null);
  protected readonly confirmBusy = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  protected setTheme(theme: Theme): void {
    this.themeService.setTheme(theme);
  }

  protected toast(severity: 'success' | 'info' | 'warn' | 'error'): void {
    this.messages.add({ severity, summary: 'הודעה לדוגמה', detail: `severity: ${severity}` });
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
