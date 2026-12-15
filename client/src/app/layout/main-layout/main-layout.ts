import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ToastHost } from '../../shared/ui/toast/toast-host';
import { CaptureFab } from '../capture/capture-fab';
import { ShellHeader } from '../shell-header/shell-header';
import { ShellState } from '../shell/shell-state';

/**
 * The signed-in shell (spec §3): the top bar, the phone's floating capture button, the page, and
 * the global toasts. On an invoice, tablet and desktop show the way back above the page; the
 * phone shows it as an arrow in the bar.
 */
@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, ShellHeader, CaptureFab, ToastHost],
  providers: [ShellState],
  templateUrl: './main-layout.html',
  styleUrl: './main-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:focusin)': 'state.onFocusChange($event.target, true)',
    '(document:focusout)': 'state.onFocusChange($event.target, false)',
  },
})
export class MainLayout {
  protected readonly state = inject(ShellState);
}
