import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

const GOOGLE_ICON = `<svg viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.27 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 014.83 12c0-.8.14-1.57.38-2.29V6.62H1.29A11.97 11.97 0 000 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.27 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"/></svg>`;

@Component({
  selector: 'app-signup',
  imports: [RouterLink],
  template: `
    <div class="card auth-card">
      @if (!submittedEmail()) {
        <h2>Create your account</h2>
        <p class="muted" style="margin-bottom:1.15rem">Start scheduling and publishing in minutes.</p>
        <a class="btn-google" href="/api/auth/google">${GOOGLE_ICON}Sign up with Google</a>
        <div class="auth-divider">or sign up with your email</div>

        <div class="field">
          <label for="su-biz">Business name</label>
          <input id="su-biz" #biz type="text" maxlength="150" placeholder="e.g. Studio Nova">
        </div>
        <div class="field">
          <label for="su-name">Your full name</label>
          <input id="su-name" #name type="text" maxlength="150" placeholder="First and last name">
        </div>
        <div class="field">
          <label for="su-email">Email</label>
          <input id="su-email" #email type="email" maxlength="254" placeholder="you@company.com">
        </div>
        <div class="field">
          <label for="su-pw">Password</label>
          <input id="su-pw" #pw type="password" placeholder="10 to 128 characters">
        </div>
        <div class="field">
          <label for="su-pw2">Confirm password</label>
          <input id="su-pw2" #pw2 type="password" placeholder="Repeat your password"
            (keyup.enter)="submit(biz.value, name.value, email.value, pw.value, pw2.value)">
        </div>
        <button class="block" [disabled]="busy()" (click)="submit(biz.value, name.value, email.value, pw.value, pw2.value)">
          @if (busy()) { <span class="spinner"></span> }
          {{ busy() ? 'Creating account…' : 'Create account' }}
        </button>
        <p class="faint" style="margin-top:.85rem; text-align:center">Timezone: {{ timeZone }}</p>
        <div class="auth-foot">Already have an account? <a routerLink="/login">Sign in</a></div>
      } @else {
        <div class="status-icon ok">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
        </div>
        <h2>Check your inbox</h2>
        <p class="muted" style="margin-bottom:1rem">We sent a verification link to <strong>{{ submittedEmail() }}</strong>. Open it to activate your account, then sign in.</p>
        <p class="faint" style="margin-bottom:1.15rem">The link expires in 24 hours and works once. Local testing without SMTP: the link is printed in the backend server console window, never on this page.</p>
        <a class="button block" routerLink="/login">Go to sign in</a>
        <div class="row" style="margin-top:.9rem; justify-content:center">
          <button class="ghost sm" type="button" [disabled]="busy()" (click)="resend()">
            {{ busy() ? 'Sending…' : 'Resend verification email' }}
          </button>
        </div>
      }

      @if (notice()) {
        <div class="alert alert-ok" style="margin:1.1rem 0 0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
          <span class="alert-body">{{ notice() }}</span>
        </div>
      }
      @if (error()) {
        <div class="alert alert-bad" style="margin:1.1rem 0 0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 16.5h.01"/></svg>
          <span class="alert-body">{{ error() }}</span>
        </div>
      }
    </div>
  `
})
export class Signup {
  private http = inject(HttpClient);

  busy = signal(false);
  error = signal('');
  notice = signal('');
  submittedEmail = signal('');
  timeZone = 'UTC';

  constructor() {
    try {
      this.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      this.timeZone = 'UTC';
    }
  }

  submit(businessName: string, fullName: string, email: string, password: string, confirm: string) {
    this.error.set(''); this.notice.set('');
    businessName = businessName.trim();
    fullName = fullName.trim();
    email = email.trim();

    if (businessName.length < 2) { this.error.set('Business name must be at least 2 characters.'); return; }
    if (fullName.length < 2) { this.error.set('Full name must be at least 2 characters.'); return; }
    if (!email || !email.includes('@')) { this.error.set('Enter a valid email address.'); return; }
    if (password.length < 10 || password.length > 128) { this.error.set('Password must be 10 to 128 characters.'); return; }
    if (password !== confirm) { this.error.set('Passwords do not match.'); return; }

    this.send({ businessName, fullName, email, password, timeZone: this.timeZone }, true);
  }

  private send(payload: any, allowTzFallback: boolean) {
    this.busy.set(true);
    this.http.post('/api/auth/register', payload).subscribe({
      next: () => {
        this.busy.set(false);
        this.submittedEmail.set(payload.email);
      },
      error: e => {
        if (allowTzFallback && e.status === 400 && e.error?.errors?.timeZone) {
          this.timeZone = 'UTC';
          this.send({ ...payload, timeZone: 'UTC' }, false);
          return;
        }
        this.busy.set(false);
        this.error.set(this.msg(e));
      }
    });
  }

  resend() {
    this.busy.set(true); this.error.set(''); this.notice.set('');
    this.http.post<{ message: string }>('/api/auth/resend-verification', { email: this.submittedEmail() }).subscribe({
      next: r => {
        this.busy.set(false);
        this.notice.set(r.message + ' (If testing locally without SMTP, check the backend console window.)');
      },
      error: e => { this.busy.set(false); this.error.set(this.msg(e)); }
    });
  }

  private msg(e: any) {
    if (e.status === 409 || e.error?.error === 'EMAIL_IN_USE') {
      return 'That email is already registered. Sign in instead, or click Forgot password on the sign-in page.';
    }
    const errs = e.error?.errors;
    if (errs) {
      const parts: string[] = [];
      if (errs.businessName) parts.push('Business name: ' + errs.businessName[0]);
      if (errs.fullName) parts.push('Full name: ' + errs.fullName[0]);
      if (errs.email) parts.push('Email: ' + errs.email[0]);
      if (errs.password) parts.push('Password: ' + errs.password[0]);
      if (errs.timeZone) parts.push('Timezone is invalid.');
      if (parts.length) return parts.join(' ');
    }
    if (e.status === 429) return 'Too many attempts. Wait a minute and try again.';
    return 'Could not create account. Please try again.';
  }
}
