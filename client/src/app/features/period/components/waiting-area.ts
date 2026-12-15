import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { COPY } from '../../../core/copy/he';
import { ShellState } from '../../../layout/shell/shell-state';
import { CollapsibleArea } from '../../../shared/ui/collapsible-area/collapsible-area';
import { EmptyIllustration } from '../../../shared/ui/empty-illustration/empty-illustration';
import { PageState } from '../../../shared/ui/page-state/page-state';
import { StatusPill, StatusTone } from '../../../shared/ui/status-pill/status-pill';
import { formatIls, waitingName } from '../data-access/period-format';
import type { WaitingItem } from '../data-access/period.models';

/** Rows shown before "כל ה־N" (spec §4.1). */
export const WAITING_ROWS = 5;

interface WaitingRow {
  id: number;
  name: string;
  amount: string | null;
  tone: StatusTone;
  icon: string;
  status: string;
  reason: string | null;
  /** `/review/:id`, or null for a document still being read. */
  link: string | null;
}

function toRow(item: WaitingItem): WaitingRow {
  const base = {
    id: item.id,
    name: waitingName(item),
    amount: item.estimatedTotal === null ? null : formatIls(item.estimatedTotal),
    reason: null,
    link: `/review/${item.id}`,
  };
  switch (item.status) {
    case 'reading':
      return {
        ...base,
        tone: 'neutral',
        icon: 'pi-clock',
        status: COPY.status.reading,
        link: null,
      };
    case 'failed':
      return {
        ...base,
        tone: 'danger',
        icon: 'pi-times-circle',
        status: COPY.status.failed,
        reason: item.failureCode ? COPY.waiting.failure[item.failureCode] : null,
      };
    default:
      return item.checkCount > 0
        ? {
            ...base,
            tone: 'warn',
            icon: 'pi-exclamation-triangle',
            status: COPY.status.toCheck(item.checkCount),
          }
        : { ...base, tone: 'success', icon: 'pi-check', status: COPY.status.allMatch };
  }
}

/**
 * Home's area 1, "מחכה לך" (spec §4.1): every document not yet approved, of every period, newest
 * upload first. The items are ShellState's (the list behind the tab's count), so an upload or an
 * `OcrFinished` refreshes both at once and the list is fetched once.
 *
 * Up to five rows, then "כל ה־N", which opens the rest in place. A row to review or a failed one
 * opens the invoice for review; one still being read is not a link.
 */
@Component({
  selector: 'app-waiting-area',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    CollapsibleArea,
    EmptyIllustration,
    PageState,
    StatusPill,
  ],
  templateUrl: './waiting-area.html',
  styleUrl: './waiting-area.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaitingArea {
  private readonly shell = inject(ShellState);
  protected readonly copy = COPY.waiting;
  protected readonly retryLabel = COPY.common.retry;

  /** An older period is on screen: the title says the list is of every period. */
  readonly olderPeriod = input(false);

  protected readonly load = this.shell.waitingLoad;
  protected readonly rows = computed(() => this.shell.waitingItems().map(toRow));
  protected readonly expanded = signal(false);
  protected readonly visible = computed(() =>
    this.expanded() ? this.rows() : this.rows().slice(0, WAITING_ROWS),
  );
  protected readonly listId = 'waiting-list';
  protected readonly maxRows = WAITING_ROWS;

  protected retry(): void {
    this.shell.refresh();
  }
}
