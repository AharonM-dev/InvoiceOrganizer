import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { COPY } from '../../../../core/copy/he';
import { authErrorMessage } from '../../data-access/auth-error-message';
import { AuthLayout } from '../../../../layout/auth-layout/auth-layout';
import { Alert } from '../../../../shared/ui/alert/alert';

/** Required, and more than spaces: "   " is as empty as "" (the server rejects both). */
function notBlank(control: AbstractControl<string | null>): ValidationErrors | null {
  return (control.value ?? '').trim() ? null : { required: true };
}

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, AuthLayout, Alert],
  templateUrl: './register.html',
  styleUrls: ['../auth-form.css'],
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
    username: ['', notBlank],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  /** A field's message shows once the field was left (or the form was sent) while invalid. */
  protected showError(name: 'username' | 'email' | 'password'): boolean {
    const control = this.registerForm.controls[name];
    return control.invalid && control.touched;
  }

  onSubmit() {
    this.errorMessage.set(null);
    this.successMessage.set('');
    if (this.registerForm.invalid) {
      this.errorMessage.set(this.copy.formInvalid);
      this.registerForm.markAllAsTouched();
      return;
    }
    const { username, email, password } = this.registerForm.getRawValue();
    this.authService.register(username!.trim(), email!, password!).subscribe({
      next: () => {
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
