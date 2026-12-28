import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-signup',
  imports: [RouterLink],
  template: `
    <div class="card" style="max-width:440px">
      @if (!submittedEmail()) {
        <h2>Create your account</h2>
        <a class="button" href="/api/auth/google" style="display:inline-block; margin-bottom:12px">Sign up with Google</a>
        <p class="muted">or sign up with your email</p>

        <div style="display:flex; flex-direction:column; gap:8px">
          <input #biz type="text" maxlength="150" placeholder="Business name (e.g. Studio Nova)">
          <input #name type="text" maxlength="150" placeholder="Your full name">
          <input #email type="email" maxlength="254" placeholder="Email">
          <input #pw type="password" placeholder="Password (10-128 characters)">
          <input #pw2 type="password" placeholder="Confirm password" (keyup.enter)="submit(biz.value, name.value, email.value, pw.value, pw2.value)">
          <button [disabled]="busy()" (click)="submit(biz.value, name.value, email.value, pw.value, pw2.value)">
            {{ busy() ? 'Creating account...' : 'Create account' }}
          </button>
        </div>
        <p class="muted" style="margin-top:10px">Timezone: {{ timeZone }}</p>
        <p>Already have an account? <a routerLink="/login">Sign in</a></p>
      } @else {
        <h2>Check your inbox</h2>
        <p><span class="badge ok">Account created for {{ submittedEmail() }}</span></p>
        <p>We sent a verification link to that email address. Open it to activate your account, then sign in.</p>
        <p class="muted">Link expires in 24 hours and works once. Local testing without SMTP: the link is printed in the backend server console window, never on this page.</p>
        <p><a routerLink="/login">Go to sign in</a></p>
        <p><button class="plain" type="button" [disabled]="busy()" (click)="resend()">Resend verification email</button></p>
      }

      @if (notice()) { <p><span class="badge ok">{{ notice() }}</span></p> }
      @if (error()) { <p><span class="badge bad">{{ error() }}</span></p> }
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