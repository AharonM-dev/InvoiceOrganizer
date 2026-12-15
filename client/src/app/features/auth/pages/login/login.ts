import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { AuthService } from '../../../../core/auth/auth.service';
import { COPY } from '../../../../core/copy/he';
import { authErrorMessage } from '../../data-access/auth-error-message';
import { AuthLayout } from '../../../../layout/auth-layout/auth-layout';
import { Alert } from '../../../../shared/ui/alert/alert';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, AuthLayout, Alert],
  styleUrls: ['../auth-form.css'],
  templateUrl: './login.html',
})
export class LoginComponent {
  private router = inject(Router);
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);

  protected readonly copy = COPY.auth.login;
  protected readonly common = COPY.common;

  // Signal so the template updates from async callbacks (the app is zoneless).
  errorMessage = signal<string | null>(null);

  loggingForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  onSubmit() {
    if (this.loggingForm.valid) {
      this.errorMessage.set(null);
      const { email, password } = this.loggingForm.value;
      this.authService.login(email!, password!).subscribe({
        next: () => {
          this.router.navigate(['/dashboard']);
        },
        error: (error) => {
          this.errorMessage.set(authErrorMessage(error, 'login'));
        },
      });
    }
  }
}
