import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { COPY } from '../../../../core/copy/he';
import { authErrorMessage } from '../../data-access/auth-error-message';
import { AuthLayout } from '../../../../layout/auth-layout/auth-layout';
import { Alert } from '../../../../shared/ui/alert/alert';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, AuthLayout, Alert],
  templateUrl: './register.html',
  styleUrls: ['./register.css'],
})
export class RegisterComponent {
  private router = inject(Router);
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);

  protected readonly copy = COPY.auth.register;
  protected readonly common = COPY.common;

  // Signals so the template updates from async callbacks (the app is zoneless).
  errorMessage = signal<string | null>(null);
  successMessage = signal('');

  registerForm = this.fb.group({
    username: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  onSubmit() {
    this.errorMessage.set(null);
    this.successMessage.set('');
    if (this.registerForm.invalid) {
      this.errorMessage.set(this.copy.formInvalid);
      this.registerForm.markAllAsTouched();
      return;
    }
    if (this.registerForm.valid) {
      const { username, email, password } = this.registerForm.value;
      this.authService.register(username!, email!, password!).subscribe({
        next: (_data: any) => {
          this.successMessage.set(this.copy.success);
          setTimeout(() => {
            this.router.navigate(['/dashboard']);
          }, 1500);
        },
        error: (error) => {
          this.errorMessage.set(authErrorMessage(error, 'register'));
        },
      });
    }
  }
}
