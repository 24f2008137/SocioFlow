import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

const GOOGLE_ICON = `<svg viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.27 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 014.83 12c0-.8.14-1.57.38-2.29V6.62H1.29A11.97 11.97 0 000 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.27 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"/></svg>`;

@Component({
  selector: 'app-login',
  imports: [RouterLink],
  template: `
    <div class="card auth-card">
      @if (mode() === 'login') {
        <h2>Welcome back</h2>
        <p class="muted" style="margin-bottom:1.15rem">Sign in to continue to your workspace.</p>
        <a class="btn-google" href="/api/auth/google">${GOOGLE_ICON}Sign in with Google</a>
        <div class="auth-divider">or use your email</div>
        <div class="field">
          <label for="li-email">Email</label>
          <input id="li-email" #email type="email" placeholder="you@company.com" [value]="emailValue()">
        </div>
        <div class="field">
          <label for="li-password">Password</label>
          <input id="li-password" #password type="password" placeholder="Your password"
            (keyup.enter)="login(email.value, password.value)">
        </div>
        <button class="block" [disabled]="busy()" (click)="login(email.value, password.value)">
          @if (busy()) { <span class="spinner"></span> }
          {{ busy() ? 'Signing in…' : 'Sign in' }}
        </button>
        <div class="row" style="margin-top:.9rem; justify-content:center">
          <button class="ghost sm" type="button" (click)="mode.set('forgot'); error.set(''); notice.set('')">
            Forgot password?
          </button>
        </div>
        <div class="auth-foot">New to Publishr? <a routerLink="/signup">Create an account</a></div>
      }

      @if (mode() === '2fa') {
        <h2>Two-factor code</h2>
        @if (!recovery()) {
          <p class="muted" style="margin-bottom:1.15rem">Enter the 6-digit code from your authenticator app.</p>
        } @else {
          <p class="muted" style="margin-bottom:1.15rem">Enter one recovery code (format xxxxx-xxxxx).</p>
        }
        <div class="field">
          <input #code type="text" class="code-input" [attr.inputmode]="recovery() ? 'text' : 'numeric'" maxlength="15"
            [attr.placeholder]="recovery() ? 'xxxxx-xxxxx' : '123456'" (keyup.enter)="login2fa(code.value)">
        </div>
        <button class="block" [disabled]="busy()" (click)="login2fa(code.value)">
          @if (busy()) { <span class="spinner"></span> }
          Verify
        </button>
        <div class="row" style="margin-top:.9rem; justify-content:center">
          <button class="ghost sm" type="button" (click)="recovery.set(!recovery()); code.value = ''">
            {{ recovery() ? 'Use authenticator code' : 'Use a recovery code' }}
          </button>
        </div>
      }

      @if (mode() === 'forgot') {
        <h2>Reset password</h2>
        <p class="muted" style="margin-bottom:1.15rem">We send a one-time link to the email inbox. Only someone who can open that inbox can reset the password.</p>
        <div class="field">
          <label for="li-femail">Your email</label>
          <input id="li-femail" #femail type="email" placeholder="you@company.com" [value]="emailValue()">
        </div>
        <button class="block" [disabled]="busy()" (click)="forgot(femail.value)">
          @if (busy()) { <span class="spinner"></span> }
          {{ busy() ? 'Sending…' : 'Send reset link' }}
        </button>
        <div class="row" style="margin-top:.9rem; justify-content:center">
          <button class="ghost sm" type="button" (click)="mode.set('login'); error.set(''); notice.set('')">
            Back to sign in
          </button>
        </div>
      }

      @if (mode() === 'reset') {
        <h2>Choose a new password</h2>
        <p class="muted" style="margin-bottom:1.15rem">10 to 128 characters.</p>
        <div class="field">
          <label for="li-npw">New password</label>
          <input id="li-npw" #npw type="password" placeholder="New password" (keyup.enter)="reset(npw.value)">
        </div>
        <button class="block" [disabled]="busy()" (click)="reset(npw.value)">
          @if (busy()) { <span class="spinner"></span> }
          {{ busy() ? 'Updating…' : 'Update password' }}
        </button>
        <div class="row" style="margin-top:.9rem; justify-content:center">
          <button class="ghost sm" type="button" (click)="backToLogin()">Back to sign in</button>
        </div>
      }

      @if (notice()) {
        <div class="alert alert-ok" style="margin:1.1rem 0 0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
          <span class="alert-body">{{ notice() }}</span>
        </div>
      }
      @if (canResend()) {
        <div class="alert alert-info" style="margin:1rem 0 0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/></svg>
          <span class="alert-body">Your email isn't verified yet.</span>
          <button type="button" [disabled]="busy()" (click)="resend()">{{ busy() ? 'Sending…' : 'Resend email' }}</button>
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
export class Login {
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  mode = signal<'login' | '2fa' | 'forgot' | 'reset'>('login');
  error = signal('');
  notice = signal('');
  busy = signal(false);
  recovery = signal(false);
  emailValue = signal('');
  canResend = signal(false);
  resetToken = signal('');

  constructor() {
    const q = this.route.snapshot.queryParamMap;
    const reset = q.get('reset');
    if (reset) { this.resetToken.set(reset); this.mode.set('reset'); }
    else if (q.get('twofa')) { this.mode.set('2fa'); this.notice.set('Enter your two-factor code to finish signing in.'); }
    if (q.get('verified')) this.notice.set('Email verified. You can sign in now.');
  }

  login(email: string, password: string) {
    this.error.set(''); this.notice.set(''); this.canResend.set(false);
    this.emailValue.set(email);
    this.busy.set(true);
    this.http.post<{ twoFactorRequired?: boolean }>('/api/auth/login', { email, password }).subscribe({
      next: r => {
        this.busy.set(false);
        if (r?.twoFactorRequired) {
          this.mode.set('2fa');
          this.notice.set('Enter the 6-digit code from your authenticator app.');
        } else this.router.navigateByUrl('/');
      },
      error: e => {
        this.busy.set(false);
        if (e.error?.error === 'EMAIL_NOT_VERIFIED') this.canResend.set(true);
        this.error.set(this.msg(e));
      }
    });
  }

  login2fa(code: string) {
    if (!code.trim()) return;
    this.busy.set(true); this.error.set('');
    this.http.post('/api/auth/login/2fa', { code: code.trim(), isRecovery: this.recovery() }).subscribe({
      next: () => { this.busy.set(false); this.router.navigateByUrl('/'); },
      error: e => { this.busy.set(false); this.error.set(this.msg(e)); }
    });
  }

  forgot(email: string) {
    this.busy.set(true); this.error.set('');
    this.http.post<{ message: string }>('/api/auth/forgot-password', { email }).subscribe({
      next: r => {
        this.busy.set(false);
        this.notice.set(r.message + ' Check your inbox and spam folder. (Local dev without SMTP: check the backend server console window.)');
      },
      error: e => { this.busy.set(false); this.error.set(this.msg(e)); }
    });
  }

  reset(password: string) {
    this.busy.set(true); this.error.set('');
    this.http.post<{ message: string }>('/api/auth/reset-password', { token: this.resetToken(), password }).subscribe({
      next: () => {
        this.busy.set(false);
        this.backToLogin();
        this.notice.set('Password updated. All other sessions were signed out. Sign in with your new password.');
      },
      error: e => { this.busy.set(false); this.error.set(this.msg(e)); }
    });
  }

  backToLogin() {
    this.resetToken.set('');
    this.mode.set('login');
    this.error.set('');
    this.router.navigate(['/login'], { replaceUrl: true });
  }

  resend() {
    this.busy.set(true); this.error.set('');
    this.http.post<{ message: string }>('/api/auth/resend-verification', { email: this.emailValue() }).subscribe({
      next: r => {
        this.busy.set(false);
        this.notice.set(r.message + ' (Local dev without SMTP: link is in the backend server console window.)');
      },
      error: e => { this.busy.set(false); this.error.set(this.msg(e)); }
    });
  }

  private msg(e: any) {
    const code = e.error?.error;
    const map: Record<string, string> = {
      INVALID_CREDENTIALS: 'Wrong email or password.',
      EMAIL_NOT_VERIFIED: 'Verify your email before signing in.',
      ACCOUNT_LOCKED: 'Too many failed attempts. Try again in 15 minutes.',
      ACCOUNT_DISABLED: 'This account is disabled.',
      BUSINESS_SUSPENDED: 'This business workspace is suspended.',
      BAD_CODE: 'That code is wrong or expired. Try again.',
      TWO_FACTOR_SESSION_EXPIRED: 'Two-factor step expired. Sign in with your password again.',
      INVALID_OR_EXPIRED_TOKEN: 'This link is invalid or has expired. Request a new one.',
      PASSWORD_LENGTH: 'Password must be 10 to 128 characters.'
    };
    if (code && map[code]) return map[code];
    if (e.status === 429) return 'Too many attempts. Wait a minute and try again.';
    return 'Request failed. Try again.';
  }
}
