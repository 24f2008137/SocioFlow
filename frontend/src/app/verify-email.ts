import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-verify-email',
  imports: [RouterLink],
  template: `
    <div class="card">
      <h2>Email verification</h2>
      @if (busy()) { <p>Verifying…</p> }
      @if (done()) { <p><span class="badge ok">Your email is verified. You can now sign in.</span></p> }
      @if (err()) { <p><span class="badge bad">{{ err() }}</span></p> }
      <p><a routerLink="/login">Go to sign in</a></p>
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