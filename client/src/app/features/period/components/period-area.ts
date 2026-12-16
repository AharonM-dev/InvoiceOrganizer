import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COPY } from '../../../core/copy/he';
import { CaptureInputs } from '../../../layout/capture/capture-inputs';
import { Device } from '../../../layout/shell/device';
import { ShellState } from '../../../layout/shell/shell-state';
import { CollapsibleArea } from '../../../shared/ui/collapsible-area/collapsible-area';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { StatusPill } from '../../../shared/ui/status-pill/status-pill';
import { formatIls, formatIlsSigned, periodLabel, splitIls } from '../data-access/period-format';
import type { PeriodChange } from '../data-access/period.models';
import { PeriodStore } from '../data-access/period.store';
import { LineAction, stateLine } from '../data-access/state-line';

type OpenDialog = 'export' | 'mark-sent' | 'unmark' | null;

/**
 * Home's area 2, "התקופה" (spec §4.1, §5.1, §5.2): the period's total including VAT, with the
 * pre-VAT and VAT amounts under it, what is still waiting and not in the total, and the state line
 * (tag, sentence, one action). The actions confirm first; each sends one request.
 */
@Component({
  selector: 'app-period-area',
  imports: [RouterLink, CaptureInputs, CollapsibleArea, ConfirmDialog, PageState, StatusPill],
  templateUrl: './period-area.html',
  styleUrl: './period-area.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeriodArea {
  protected readonly store = inject(PeriodStore);
  private readonly shell = inject(ShellState);
  protected readonly device = inject(Device);
  protected readonly copy = COPY.period;
  protected readonly statusCopy = COPY.status;
  protected readonly common = COPY.common;
  protected readonly captureCopy = COPY.capture;

  protected readonly summary = this.store.summary;
  protected readonly lead = computed(() => splitIls(this.summary()?.total ?? 0));

  /** No invoice and nothing waiting: "אין חשבוניות בתקופה" with the capture action. */
  protected readonly empty = computed(() => {
    const s = this.summary();
    if (!s) return false;
    const p = s.period;
    return (
      p.state === 'no-invoices' ||
      (p.invoiceCount === 0 && p.pendingCount === 0 && s.pending.count === 0 && !p.exportedAt)
    );
  });

  protected readonly pendingLine = computed(() => {
    const pending = this.summary()?.pending;
    if (!pending || pending.count === 0) return null;
    const estimate = pending.estimatedCount > 0 ? formatIls(pending.estimate) : null;
    return this.copy.pending(pending.count, estimate);
  });

  protected readonly line = computed(() => {
    const period = this.store.period();
    return period ? stateLine(period, this.shell.waitingItems(), this.store.today) : null;
  });

  protected readonly changes = computed(() => this.store.period()?.changes ?? []);
  protected readonly changesOpen = signal(false);

  protected readonly dialog = signal<OpenDialog>(null);
  /** The waiting items an export from this line leaves out. */
  protected readonly leftOut = signal(0);
  protected readonly fileName = computed(() => {
    const p = this.store.period();
    return p ? this.copy.export.fileName(periodLabel(p.start, p.end)) : '';
  });
  /** The export's confirmation, split around the file name so it can be isolated (B5). */
  protected readonly exportMessage = computed(() => {
    const rows = this.store.period()?.invoiceCount ?? 0;
    const name = this.fileName();
    const summary = this.copy.export.summary(name, rows);
    const text =
      this.leftOut() > 0 ? `${summary} ${this.copy.export.leftOut(this.leftOut())}` : summary;
    const at = text.indexOf(name);
    const lastSpace = name.lastIndexOf(' ');
    return {
      before: text.slice(0, at),
      name: { head: name.slice(0, lastSpace + 1), tail: name.slice(lastSpace + 1) },
      after: text.slice(at + name.length),
    };
  });

  /** "סמן כנשלח": the date, today by default, never in the future. */
  protected readonly sentAt = signal('');
  protected readonly sentAtError = signal<string | null>(null);
  protected readonly sentAtInvalid = computed(
    () => !this.sentAt() || this.sentAt() > this.store.today,
  );

  protected format(amount: number): string {
    return formatIls(amount);
  }

  protected run(action: LineAction): void {
    switch (action.kind) {
      case 'export':
        this.leftOut.set(action.leftOut);
        this.dialog.set('export');
        break;
      case 'mark-sent':
        this.sentAt.set(this.store.today);
        this.sentAtError.set(null);
        this.dialog.set('mark-sent');
        break;
      case 'unmark':
        this.dialog.set('unmark');
        break;
    }
  }

  protected async confirmExport(): Promise<void> {
    await this.store.export();
    this.dialog.set(null);
  }

  protected onSentAtInput(value: string): void {
    this.sentAt.set(value);
    this.sentAtError.set(value > this.store.today ? this.copy.markSent.future : null);
  }

  protected async confirmMarkSent(): Promise<void> {
    if (this.sentAtInvalid()) {
      this.sentAtError.set(this.copy.markSent.future);
      return;
    }
    const result = await this.store.markSent(this.sentAt());
    if (!result.ok && result.message) this.sentAtError.set(result.message);
    else this.dialog.set(null);
  }

  protected async confirmUnmark(): Promise<void> {
    await this.store.unmarkSent();
    this.dialog.set(null);
  }

  protected closeDialog(): void {
    this.dialog.set(null);
  }

  /** The empty state's capture action: the sheet on a phone, else the file picker. */
  protected capture(inputs: CaptureInputs): void {
    if (this.device.phone()) this.shell.captureSheetOpen.set(true);
    else inputs.pickFiles();
  }

  protected changeKind(change: PeriodChange): string {
    return this.copy.line.changeKind[change.kind];
  }

  /** The amount a changed invoice has now, or had when it was deleted. */
  protected changeTotal(change: PeriodChange): string {
    return formatIls(change.totalAfter ?? change.totalBefore ?? 0);
  }

  protected changeVat(change: PeriodChange): string {
    return this.copy.line.vatChange(formatIlsSigned(change.vatDifference));
  }

  protected vatDifference(): string {
    return this.copy.line.vatDifference(formatIlsSigned(this.store.period()?.vatDifference ?? 0));
  }
}
