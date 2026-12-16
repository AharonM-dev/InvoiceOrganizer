import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, BehaviorSubject } from 'rxjs';
import { tap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

export interface UserDto {
  id: string;
  email: string;
  username: string;
  token: string;
  /** Backend currently omits IsAdmin from the login/register UserDto;
   *  kept optional so older payloads without it don't break the type. */
  isAdmin?: boolean;
}

interface StoredUser {
  id: string;
  email: string;
  username: string;
  token: string;
  isAdmin?: boolean;
  /** A demo account, deleted after 24 hours: Settings and the shell say so (D-30). */
  isDemo?: boolean;
}

/** The reporting period's length (server enum `ReportingPeriodLength`, serialized by name). */
export type ReportingPeriodLength = 'Month' | 'TwoMonths';

/** Server payload from GET and PUT /api/account/profile. */
export interface ProfileDto {
  id: string;
  email: string;
  username: string;
  reportingPeriod: ReportingPeriodLength;
  /** A demo account (POST /api/account/demo). */
  isDemo: boolean;
}

/** PUT /api/account/profile. An omitted `reportingPeriod` keeps the stored one. */
export interface UpdateProfileRequest {
  username: string;
  reportingPeriod?: ReportingPeriodLength;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private apiUrl = `${environment.apiUrl}/account`;

  private currentUserSubject = new BehaviorSubject<StoredUser | null>(this.getUserFromStorage());
  public currentUser$ = this.currentUserSubject.asObservable();

  login(email: string, password: string): Observable<UserDto> {
    return this.http
      .post<UserDto>(`${this.apiUrl}/login`, { email, password })
      .pipe(tap((user) => this.setCurrentUser(user)));
  }

  register(username: string, email: string, password: string): Observable<UserDto> {
    return this.http
      .post<UserDto>(`${this.apiUrl}/register`, { username, email, password })
      .pipe(tap((user) => this.setCurrentUser(user)));
  }

  /**
   * Makes a new demo account with ready data on the server and signs it in (same response and
   * storage as login). Rate limited per connection on the server: 429 when over the limit.
   */
  enterDemo(): Observable<UserDto> {
    return this.http
      .post<UserDto>(`${this.apiUrl}/demo`, null)
      .pipe(tap((user) => this.setCurrentUser(user, true)));
  }

  logout(): void {
    localStorage.removeItem('user');
    this.currentUserSubject.next(null);
    this.router.navigate(['/login']);
  }

  getCurrentUser(): StoredUser | null {
    return this.currentUserSubject.value;
  }

  getToken(): string | null {
    const user = this.getCurrentUser();
    return user ? user.token : null;
  }

  /**
   * Loads the latest profile from the server. Returns the response and
   * merges the fresh `username` + `email` into the stored user so other
   * subscribers (e.g. sidebar) stay in sync.
   */
  getProfile(): Observable<ProfileDto> {
    return this.http
      .get<ProfileDto>(`${this.apiUrl}/profile`)
      .pipe(tap((profile) => this.mergeProfileIntoStoredUser(profile)));
  }

  /**
   * Saves the profile. Updates the cached user on success so the new name appears everywhere it's
   * bound (the avatar) without needing a logout.
   */
  updateProfile(request: UpdateProfileRequest): Observable<ProfileDto> {
    return this.http
      .put<ProfileDto>(`${this.apiUrl}/profile`, request)
      .pipe(tap((profile) => this.mergeProfileIntoStoredUser(profile)));
  }

  /** `isDemo`: signed in through the demo endpoint, so a demo account; the profile confirms it. */
  private setCurrentUser(user: UserDto, isDemo = false): void {
    const loggedUser: StoredUser = {
      id: user.id,
      email: user.email,
      username: user.username,
      token: user.token,
      isAdmin: user.isAdmin,
      isDemo,
    };
    localStorage.setItem('user', JSON.stringify(loggedUser));
    this.currentUserSubject.next(loggedUser);
  }

  /** Keeps the token intact; only refreshes the profile fields. */
  private mergeProfileIntoStoredUser(profile: ProfileDto): void {
    const current = this.currentUserSubject.value;
    if (!current) return;
    const merged: StoredUser = {
      ...current,
      id: profile.id,
      email: profile.email,
      username: profile.username,
      isDemo: profile.isDemo,
    };
    localStorage.setItem('user', JSON.stringify(merged));
    this.currentUserSubject.next(merged);
  }

  getCurrentUserId(): string | null {
    const user = this.getCurrentUser();
    return user ? user.id : null;
  }
  private getUserFromStorage(): StoredUser | null {
    const userJson = localStorage.getItem('user');
    return userJson ? JSON.parse(userJson) : null;
  }
}
