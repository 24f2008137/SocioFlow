import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-verify-email',
  imports: [RouterLink],
  template: `
    <div class="card auth-card" style="text-align:center; max-width:440px">
      @if (busy()) {
        <div class="status-icon busy">
          <span class="spinner" style="width:22px; height:22px; border-width:3px"></span>
        </div>
        <h2>Verifying your email</h2>
        <p class="muted">One moment while we activate your account…</p>
      }

      @if (done()) {
        <div class="status-icon ok">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
        </div>
        <h2>You're verified</h2>
        <p class="muted" style="margin-bottom:1.25rem">Your email is confirmed. You can sign in and start publishing now.</p>
        <a class="button block" routerLink="/login">Go to sign in</a>
      }

      @if (err()) {
        <div class="status-icon bad">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </div>
        <h2>Verification failed</h2>
        <p class="muted" style="margin-bottom:1.25rem">{{ err() }}</p>
        <a class="button plain block" routerLink="/login">Go to sign in</a>
      }
    </div>
  `
})
export class VerifyEmail {
  busy = signal(true);
  done = signal(false);
  err = signal('');

  constructor(http: HttpClient, route: ActivatedRoute) {
    const token = route.snapshot.queryParamMap.get('token') ?? '';
    http.post('/api/auth/verify-email', { token }).subscribe({
      next: () => { this.busy.set(false); this.done.set(true); },
      error: e => {
        this.busy.set(false);
        this.err.set(e.error?.error === 'INVALID_OR_EXPIRED_TOKEN'
          ? 'This link is invalid, expired, or already used. Sign in and click "Resend verification email".'
          : 'Verification failed. Try again.');
      }
    });
  }
}
