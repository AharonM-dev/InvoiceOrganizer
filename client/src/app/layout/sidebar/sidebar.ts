import { Component, DestroyRef, effect, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive, Router, NavigationEnd } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { COPY } from '../../core/copy/he';
import { SIDEBAR_LABELS } from '../../shared/constants/navigation.constants';
import { Brand } from '../../shared/ui/brand/brand';

const COLLAPSE_STORAGE_KEY = 'sidebar-collapsed';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, Brand],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.css',
})
export class SidebarComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  protected readonly copy = COPY.layout.sidebar;

  isOpen = signal(false);

  isCollapsed = signal(this.readPersistedCollapsed());

  user$ = this.auth.currentUser$;

  menuItems = [
    { label: SIDEBAR_LABELS.dashboard, icon: 'pi pi-home', route: '/dashboard' },
    { label: SIDEBAR_LABELS.upload, icon: 'pi pi-cloud-upload', route: '/upload' },
    { label: SIDEBAR_LABELS.invoices, icon: 'pi pi-file', route: '/invoices' },
    { label: SIDEBAR_LABELS.reports, icon: 'pi pi-chart-bar', route: '/reports' },
    { label: SIDEBAR_LABELS.settings, icon: 'pi pi-cog', route: '/settings' },
  ];

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.closeSidebar());

    effect(() => {
      document.body.classList.toggle('sidebar-lock', this.isOpen());
    });
  }
  toggleSidebar() {
    this.isOpen.update((v) => !v);
  }

  closeSidebar() {
    this.isOpen.set(false);
  }

  toggleCollapsed() {
    const next = !this.isCollapsed();
    this.isCollapsed.set(next);
    try {
      localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore (private mode, quota)
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.closeSidebar();
  }

  logout() {
    this.auth.logout();
  }

  private readPersistedCollapsed(): boolean {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
}
