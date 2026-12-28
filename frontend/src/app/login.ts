import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

@Component({
  selector: 'app-login',
  imports: [RouterLink],
  template: `
    <div class="card" style="max-width:420px">
      <h2>Sign in to SocioFlow</h2>
      @if (mode() === 'login') {
        <a class="button" href="/api/auth/google" style="display:inline-block; margin-bottom:10px">Sign in with Google</a>
        <p class="muted">or use your email</p>
        <div style="display:flex; flex-direction:column; gap:8px">
          <input #email type="email" placeholder="Email" [value]="emailValue()">
          <input #password type="password" placeholder="Password" (keyup.enter)="login(email.value, password.value)">
          <button [disabled]="busy()" (click)="login(email.value, password.value)">{{ busy() ? 'Signing in...' : 'Sign in' }}</button>
        </div>
        <p>
          <button class="plain" type="button" (click)="mode.set('forgot'); error.set(''); notice.set('')">Forgot password?</button>
        </p>
        <hr style="opacity:0.15; margin:14px 0">
        <p style="margin:0">New to SocioFlow? <a routerLink="/signup"><strong>Create an account</strong></a></p>
      }

      @if (mode() === '2fa') {
        <h3>Two-factor code</h3>
        @if (!recovery()) {
          <p class="muted">Enter the 6-digit code from your authenticator app.</p>
        } @else {
          <p class="muted">Enter one recovery code (format xxxxx-xxxxx).</p>
        }
        <input #code type="text" [attr.inputmode]="recovery() ? 'text' : 'numeric'" maxlength="15"
          [attr.placeholder]="recovery() ? 'xxxxx-xxxxx' : '123456'" (keyup.enter)="login2fa(code.value)">
        <button [disabled]="busy()" (click)="login2fa(code.value)">Verify</button>
        <p><button class="plain" type="button" (click)="recovery.set(!recovery()); code.value=''">
          {{ recovery() ? 'Use authenticator code' : 'Use a recovery code' }}</button></p>
      }

      @if (mode() === 'forgot') {
        <h3>Reset password</h3>
        <p class="muted">We send a one-time link to the email inbox. Only someone who can open that inbox can reset the password.</p>
        <input #femail type="email" placeholder="Your email" [value]="emailValue()">
        <button [disabled]="busy()" (click)="forgot(femail.value)">Send reset link</button>
        <p><button class="plain" type="button" (click)="mode.set('login'); error.set(''); notice.set('')">Back to sign in</button></p>
      }

      @if (mode() === 'reset') {
        <h3>Choose a new password</h3>
        <p class="muted">10 to 128 characters.</p>
        <input #npw type="password" placeholder="New password" (keyup.enter)="reset(npw.value)">
        <button [disabled]="busy()" (click)="reset(npw.value)">Update password</button>
        <p><button class="plain" type="button" (click)="backToLogin()">Back to sign in</button></p>
      }

      @if (notice()) { <p><span class="badge ok">{{ notice() }}</span></p> }
      @if (canResend()) {
        <p><button class="plain" type="button" (click)="resend()">Resend verification email</button></p>
      }
      @if (error()) { <p><span class="badge bad">{{ error() }}</span></p> }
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