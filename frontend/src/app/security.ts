import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { toDataURL } from 'qrcode';

@Component({
  selector: 'app-security',
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Settings</div>
        <h2>Security</h2>
        <p>Protect your workspace with a strong password and two-factor authentication.</p>
      </div>
    </div>

    <div class="stack" style="max-width:720px">
      <div class="card">
        <div class="card-head">
          <div>
            <h3>Password</h3>
            <div class="card-sub">Changing it signs out all other devices and cancels any unused reset links.</div>
          </div>
        </div>
        <div class="grid grid-2" style="max-width:560px">
          <div class="field">
            <label for="sec-cur">Current password</label>
            <input id="sec-cur" #cur type="password" autocomplete="current-password" placeholder="Your current password">
          </div>
          <div class="field">
            <label for="sec-nw">New password</label>
            <input id="sec-nw" #nw type="password" autocomplete="new-password" placeholder="10 to 128 characters">
          </div>
          <div class="field" [hidden]="!enabled()">
            <label for="sec-tfa">Authenticator code</label>
            <input id="sec-tfa" #tfa type="text" inputmode="numeric" maxlength="15" class="code-input"
              placeholder="6 digits">
          </div>
        </div>
        <button [disabled]="pwBusy()" (click)="changePassword(cur.value, nw.value, enabled() ? tfa.value : '')">
          @if (pwBusy()) { <span class="spinner"></span> }
          {{ pwBusy() ? 'Changing…' : 'Change password' }}
        </button>
        @if (pwMsg()) {
          <div class="alert alert-ok" style="margin-top:1rem; margin-bottom:0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            <span class="alert-body">{{ pwMsg() }}</span>
          </div>
        }
        @if (pwErr()) {
          <div class="alert alert-bad" style="margin-top:1rem; margin-bottom:0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 16.5h.01"/></svg>
            <span class="alert-body">{{ pwErr() }}</span>
          </div>
        }
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h3>Two-factor authentication</h3>
            <div class="card-sub">Use an authenticator app on your phone to protect your login with a 6-digit code.</div>
          </div>
          <span class="badge {{ enabled() ? 'ok' : '' }}">{{ enabled() ? 'Enabled' : 'Off' }}</span>
        </div>

        @if (enabled()) {
          @if (!codes().length) {
            <p class="muted">Enter a code from your authenticator app (or a recovery code) to turn 2FA off.</p>
            <div class="row">
              <input #off type="text" class="code-input" placeholder="6-digit code" (keyup.enter)="disable(off.value)">
              <button (click)="disable(off.value)">Turn off 2FA</button>
            </div>
          }
        } @else if (codes().length) {
          <div class="alert alert-ok">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            <span class="alert-body"><strong>2FA is now on.</strong> Save these recovery codes somewhere safe — each works once if you lose your phone.</span>
          </div>
          <div class="code-grid">
            @for (c of codes(); track c) { <code>{{ c }}</code> }
          </div>
          <div class="row">
            <button (click)="download()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M4 19h16"/></svg>
              Download codes
            </button>
            <button class="plain" (click)="copyCodes()">Copy all</button>
          </div>
        } @else if (qr()) {
          <p class="muted">Open Google Authenticator / Authy, tap <strong>+</strong>, choose <strong>Scan QR code</strong> and scan this:</p>
          <div class="qr-panel">
            <img [src]="qr()" width="220" height="220" alt="2FA QR code">
          </div>
          <details style="margin-bottom:.9rem">
            <summary class="muted">Can't scan? Show manual key</summary>
            <p><code style="font-size:1.02rem; user-select:all">{{ secret() }}</code></p>
          </details>
          <p class="muted" style="margin-bottom:.6rem">Enter the 6-digit code the app shows for <strong>Publishr</strong>:</p>
          <div class="row">
            <input #code type="text" inputmode="numeric" maxlength="6" class="code-input" placeholder="123456"
              (keyup.enter)="enable(code.value)">
            <button (click)="enable(code.value)">Enable 2FA</button>
          </div>
          <div class="row" style="margin-top:.8rem">
            <button class="ghost sm" type="button" (click)="resetSetup()">Cancel / regenerate QR</button>
          </div>
        } @else {
          <p class="muted">Use an authenticator app on your phone to protect your login with a 6-digit code.</p>
          <button (click)="setup()" [disabled]="busy()">
            @if (busy()) { <span class="spinner"></span> }
            {{ busy() ? 'Preparing…' : 'Set up 2FA' }}
          </button>
        }

        @if (msg()) {
          <div class="alert alert-ok" style="margin-top:1rem; margin-bottom:0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            <span class="alert-body">{{ msg() }}</span>
          </div>
        }
        @if (err()) {
          <div class="alert alert-bad" style="margin-top:1rem; margin-bottom:0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 16.5h.01"/></svg>
            <span class="alert-body">{{ err() }}</span>
          </div>
        }
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h3>Sessions</h3>
            <div class="card-sub">Sign out from every device. Useful if you left yourself logged in somewhere.</div>
          </div>
        </div>
        <button class="danger" [disabled]="sessionBusy()" (click)="logoutAll()">
          @if (sessionBusy()) { <span class="spinner"></span> }
          {{ sessionBusy() ? 'Signing out…' : 'Sign out everywhere' }}
        </button>
      </div>
    </div>
  `
})
export class Security {
  private http = inject(HttpClient);
  private router = inject(Router);
  sessionBusy = signal(false);
  enabled = signal(false);
  busy = signal(false);
  qr = signal('');
  secret = signal('');
  codes = signal<string[]>([]);
  msg = signal('');
  err = signal('');
  pwBusy = signal(false);
  pwMsg = signal('');
  pwErr = signal('');

  constructor() { this.refresh(); }

  refresh() {
    this.http.get<{ enabled: boolean }>('/api/auth/2fa/status').subscribe({
      next: s => this.enabled.set(s.enabled),
      error: () => this.err.set('Sign in again to manage security settings.')
    });
  }

  changePassword(currentPassword: string, newPassword: string, twoFactorCode: string) {
    this.pwErr.set(''); this.pwMsg.set('');
    if (newPassword.length < 10) {
      this.pwErr.set('New password must be at least 10 characters.');
      return;
    }
    this.pwBusy.set(true);
    this.http.post<{ message: string }>('/api/auth/change-password', {
      currentPassword, newPassword, twoFactorCode
    }).subscribe({
      next: r => {
        this.pwBusy.set(false);
        this.pwMsg.set(r.message);
      },
      error: e => {
        this.pwBusy.set(false);
        const map: Record<string, string> = {
          WRONG_PASSWORD: 'Current password is wrong.',
          PASSWORD_LENGTH: 'New password must be 10 to 128 characters.',
          SAME_PASSWORD: 'New password must be different from your current password.',
          NO_PASSWORD_SET: 'This account has no password yet (Google sign-in). Use Forgot password on the login page to set one.',
          BAD_CODE: 'Authenticator code is wrong.'
        };
        const code = e.error?.error;
        this.pwErr.set(code && map[code] ? map[code] : (e.status === 429 ? 'Too many attempts. Wait a minute.' : 'Could not change password.'));
      }
    });
  }

  setup() {
    this.err.set(''); this.msg.set(''); this.codes.set([]);
    this.busy.set(true);
    this.http.post<{ secret: string; otpauth: string }>('/api/auth/2fa/setup', {}).subscribe({
      next: r => {
        this.secret.set(r.secret);
        const dataUrl: Promise<string> = toDataURL(r.otpauth, { width: 220, margin: 1, errorCorrectionLevel: 'M' });
        dataUrl.then((url: string) => {
          this.qr.set(url);
          this.busy.set(false);
        }).catch(() => {
          this.qr.set('');
          this.busy.set(false);
          this.secret.set(r.secret);
        });
      },
      error: e => { this.busy.set(false); this.err.set(e.error?.error ?? 'Could not start 2FA setup.'); }
    });
  }

  resetSetup() {
    this.qr.set(''); this.secret.set(''); this.err.set(''); this.msg.set('');
  }

  enable(code: string) {
    this.err.set(''); this.msg.set('');
    this.http.post<{ recoveryCodes: string[] }>('/api/auth/2fa/enable', { code: code.trim() }).subscribe({
      next: r => {
        this.qr.set(''); this.secret.set('');
        this.codes.set(r.recoveryCodes); this.enabled.set(true);
      },
      error: e => this.err.set(e.error?.error === 'BAD_CODE'
        ? 'Wrong code. Make sure you scanned this QR and typed the current 6 digits.' : 'Could not enable 2FA.')
    });
  }

  disable(code: string) {
    this.err.set(''); this.msg.set('');
    this.http.post('/api/auth/2fa/disable', { code: code.trim() }).subscribe({
      next: () => { this.enabled.set(false); this.codes.set([]); this.msg.set('2FA turned off.'); },
      error: e => this.err.set(e.error?.error === 'BAD_CODE' ? 'Wrong code. Try again.' : 'Could not disable 2FA.')
    });
  }

  copyCodes() {
    navigator.clipboard?.writeText(this.codes().join('\n')).catch(() => { });
  }

  logoutAll() {
    if (!confirm('Sign out on every device?')) return;
    this.sessionBusy.set(true);
    this.http.post('/api/auth/logout-all', {}).subscribe({
      next: () => this.router.navigateByUrl('/login'),
      error: () => this.sessionBusy.set(false)
    });
  }

  download() {
    const blob = new Blob([this.codes().join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'publishr-recovery-codes.txt'; a.click();
    URL.revokeObjectURL(url);
  }
}
