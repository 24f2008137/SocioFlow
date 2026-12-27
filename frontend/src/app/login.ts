import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

@Component({
  selector: 'app-login',
  template: `
    <div class="card">
      <h2>Sign in</h2>
      <a class="button" href="/api/auth/google">Sign in with Google</a>
      <p class="muted">or use your email</p>
      <input #email type="email" placeholder="Email">
      <input #password type="password" placeholder="Password" (keyup.enter)="login(email.value, password.value)">
      <button (click)="login(email.value, password.value)">Sign in</button>
      @if (error()) { <p><span class="badge bad">{{ error() }}</span></p> }
    </div>
  `
})
export class Login {
  private http = inject(HttpClient);
  private router = inject(Router);
  error = signal('');

  login(email: string, password: string) {
    this.http.post('/api/auth/login', { email, password }).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: e => this.error.set(e.error?.error ?? 'Sign in failed')
    });
  }
}
