import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toDataURL } from 'qrcode';

@Component({
  selector: 'app-security',
  template: `
    <h2>Security</h2>

    <div class="card" style="max-width:560px">
      <h3>Change password</h3>
      <p class="muted">Requires your current password. Changing it signs out all other devices and cancels any unused reset links.</p>
      <div style="display:flex; flex-direction:column; gap:8px; max-width:320px">
        <input #cur type="password" placeholder="Current password" autocomplete="current-password">
        <input #nw type="password" placeholder="New password (10-128 chars)" autocomplete="new-password">
        <input #tfa type="text" inputmode="numeric" maxlength="15"
          placeholder="Authenticator code (6 digits)"
          [style.display]="enabled() ? '' : 'none'">
        <button [disabled]="pwBusy()" (click)="changePassword(cur.value, nw.value, enabled() ? tfa.value : '')">
          {{ pwBusy() ? 'Changing...' : 'Change password' }}
        </button>
      </div>
      @if (pwMsg()) { <p><span class="badge ok">{{ pwMsg() }}</span></p> }
      @if (pwErr()) { <p><span class="badge bad">{{ pwErr() }}</span></p> }
    </div>

    <div class="card" style="max-width:560px">
      <h3>Two-factor authentication (2FA)</h3>

      @if (enabled()) {
        <p><span class="badge ok">Enabled</span></p>
        @if (!codes().length) {
          <p class="muted">Enter a code from your authenticator app (or a recovery code) to turn 2FA off.</p>
          <input #off type="text" placeholder="6-digit code" style="max-width:220px" (keyup.enter)="disable(off.value)">
          <button (click)="disable(off.value)">Turn off 2FA</button>
        }
      } @else if (codes().length) {
        <p><span class="badge ok">2FA is now on.</span></p>
        <p><strong>Save these recovery codes somewhere safe.</strong> Each works once if you lose your phone:</p>
        <ul>@for (c of codes(); track c) { <li><code>{{ c }}</code></li> }</ul>
        <button (click)="download()">Download codes</button>
      } @else if (qr()) {
        <p>Open Google Authenticator / Authy, tap <strong>+</strong>, choose <strong>Scan QR code</strong> and scan this:</p>
        <div style="background:#fff; padding:12px; display:inline-block; border-radius:8px">
          <img [src]="qr()" width="220" height="220" alt="2FA QR code">
        </div>
        <details style="margin:.8rem 0">
          <summary class="muted">Can't scan? Show manual key</summary>
          <p><code style="font-size:1.05rem; user-select:all">{{ secret() }}</code></p>
        </details>
        <p class="muted">Enter the 6-digit code the app shows for <strong>SocioFlow</strong>:</p>
        <input #code type="text" inputmode="numeric" maxlength="6" placeholder="123456"
          style="max-width:220px" (keyup.enter)="enable(code.value)">
        <button (click)="enable(code.value)">Enable 2FA</button>
        <p><button class="plain" type="button" (click)="resetSetup()">Cancel / regenerate QR</button></p>
      } @else {
        <p><span class="badge bad">Off</span></p>
        <p class="muted">Use an authenticator app on your phone to protect your login with a 6-digit code.</p>
        <button (click)="setup()" [disabled]="busy()">{{ busy() ? 'Preparing...' : 'Set up 2FA' }}</button>
      }

      @if (msg()) { <p><span class="badge ok">{{ msg() }}</span></p> }
      @if (err()) { <p><span class="badge bad">{{ err() }}</span></p> }
    </div>
  `
})
export class Security {
  private http = inject(HttpClient);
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

  download() {
    const blob = new Blob([this.codes().join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'socioflow-recovery-codes.txt'; a.click();
    URL.revokeObjectURL(url);
  }
}