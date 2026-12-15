import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { COPY } from '../../../core/copy/he';
import { demoErrorMessage } from '../data-access/demo-error-message';
import { Alert } from '../../../shared/ui/alert/alert';
import { Brand } from '../../../shared/ui/brand/brand';

/**
 * The landing page a guest sees at `/` (REDESIGN_SPEC §4.6): who the app is for and what it does,
 * a sample document with the extraction's tags on it, sign-up as the main action and the demo
 * entry beside it.
 *
 * The demo entry makes a new demo account on the server (POST /api/account/demo, rate limited per
 * connection) and signs it in like login does, then goes to /dashboard.
 */
@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, Alert, Brand],
  styleUrls: ['./home.css'],
  templateUrl: './home.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly copy = COPY.landing;
  protected readonly demoCopy = COPY.auth.demo;
  protected readonly doc = COPY.landing.document;

  /** True from the click until the demo fails or the app has moved on: one request at a time. */
  protected readonly demoLoading = signal(false);
  protected readonly demoError = signal<string | null>(null);

  protected enterDemo(): void {
    if (this.demoLoading()) return;
    this.demoLoading.set(true);
    this.demoError.set(null);

    this.auth.enterDemo().subscribe({
      // Stays loading while the app navigates away, so a second click can't send another request.
      // A move that fails (a page chunk that doesn't load) or is refused frees the button again.
      next: () =>
        this.router.navigate(['/dashboard']).then(
          (moved) => {
            if (!moved) this.demoFailed(COPY.auth.demo.failed);
          },
          () => this.demoFailed(COPY.auth.demo.failed),
        ),
      error: (error) => this.demoFailed(demoErrorMessage(error)),
    });
  }

  private demoFailed(message: string): void {
    this.demoError.set(message);
    this.demoLoading.set(false);
  }
}
