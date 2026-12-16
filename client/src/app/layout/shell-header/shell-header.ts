import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { COPY } from '../../core/copy/he';
import { BottomSheet } from '../../shared/ui/bottom-sheet/bottom-sheet';
import { Brand } from '../../shared/ui/brand/brand';
import { Chip } from '../../shared/ui/chip/chip';
import { Menu, MenuHeader, MenuItem } from '../../shared/ui/menu/menu';
import { CaptureButton } from '../capture/capture-button';
import { Device } from '../shell/device';
import { ShellSection, ShellState } from '../shell/shell-state';

/**
 * The shell's top bar (spec §3).
 * - Tablet and desktop: one bar, the brand · בית · חשבוניות · the capture button · the avatar.
 * - Phone: the brand · the avatar, and the two tabs on a second row. On an invoice a back arrow
 *   replaces the brand and the tabs are hidden.
 *
 * A demo account shows a quiet "הדגמה" chip after the brand (D-30, B7).
 *
 * Focus order: brand → tabs → capture → avatar. The avatar opens a menu (tablet, desktop) or a
 * sheet (phone) with the user's name and email, הגדרות and יציאה. A demo account shows
 * "חשבון הדגמה" there instead of its generated email (D-30, jj).
 */
@Component({
  selector: 'app-shell-header',
  imports: [RouterLink, Brand, Chip, Menu, MenuItem, MenuHeader, BottomSheet, CaptureButton],
  templateUrl: './shell-header.html',
  styleUrl: './shell-header.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellHeader {
  private readonly auth = inject(AuthService);
  protected readonly state = inject(ShellState);
  protected readonly device = inject(Device);
  protected readonly copy = COPY.shell;
  protected readonly user = toSignal(this.auth.currentUser$, { initialValue: null });

  private readonly menu = viewChild.required(Menu);

  constructor() {
    // Each overlay belongs to one layout: crossing 768 closes them.
    effect(() => {
      this.device.phone();
      const menu = this.menu();
      untracked(() => {
        menu.close(false);
        this.state.avatarSheetOpen.set(false);
      });
    });

    // A link in the sheet navigates; close it then.
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.state.avatarSheetOpen.set(false));
  }

  protected initial(name: string | undefined): string {
    return (name || '?').charAt(0).toUpperCase();
  }

  /** "page" on the tab's own page, "true" inside its section (e.g. an invoice), else none. */
  protected current(tab: ShellSection): 'page' | 'true' | null {
    if (this.state.section() !== tab) return null;
    return this.state.path() === `/${tab}` ? 'page' : 'true';
  }

  protected onAvatar(button: HTMLElement): void {
    if (this.device.phone()) this.state.avatarSheetOpen.set(true);
    else this.menu().toggle(button);
  }

  protected onAvatarKeydown(event: KeyboardEvent, button: HTMLElement): void {
    if (!this.device.phone()) this.menu().onTriggerKeydown(event, button);
  }

  protected closeSheet(): void {
    this.state.avatarSheetOpen.set(false);
  }

  protected logout(): void {
    this.closeSheet();
    this.auth.logout();
  }
}
