import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService, UserDto } from '../../../../core/auth/auth.service';
import { COPY } from '../../../../core/copy/he';
import { RegisterComponent } from './register';

describe('RegisterComponent', () => {
  let fixture: ComponentFixture<RegisterComponent>;
  let auth: jasmine.SpyObj<AuthService>;

  const el = () => fixture.nativeElement as HTMLElement;
  const input = (id: string) => el().querySelector<HTMLInputElement>(`#${id}`)!;
  const type = (id: string, value: string) => {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
  };
  const submit = async () => {
    el().querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['register']);
    auth.register.and.returnValue(new Subject<UserDto>());
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    fixture = TestBed.createComponent(RegisterComponent);
    await fixture.whenStable();
  });

  it('rejects a username of only spaces with a field message, and sends nothing', async () => {
    type('reg-username', '   ');
    type('reg-email', 'dana@example.com');
    type('reg-password', 'secret1');
    await submit();

    expect(auth.register).not.toHaveBeenCalled();
    expect(el().querySelector('#reg-username-error')?.textContent?.trim()).toBe(
      COPY.auth.register.usernameRequired,
    );
    expect(input('reg-username').getAttribute('aria-invalid')).toBe('true');
    expect(input('reg-username').getAttribute('aria-describedby')).toBe('reg-username-error');
  });

  it('accepts a username with spaces around it and sends it trimmed', async () => {
    type('reg-username', ' dana ');
    type('reg-email', 'dana@example.com');
    type('reg-password', 'secret1');
    await submit();

    expect(auth.register).toHaveBeenCalledOnceWith('dana', 'dana@example.com', 'secret1');
    expect(el().querySelector('#reg-username-error')).toBeNull();
  });
});
