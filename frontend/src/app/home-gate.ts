import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Home } from './home';
import { Landing } from './landing';

/**
 * Chooses what "/" shows: the app Home for a signed-in user,
 * the public landing page for everyone else. The URL stays "/" either way.
 */
@Component({
  selector: 'app-home-gate',
  imports: [Home, Landing],
  template: `
    @switch (state()) {
      @case ('loading') {
        <div class="page gate-load">
          <span class="spinner"></span>
        </div>
      }
      @case ('in') { <app-home /> }
      @case ('out') { <app-landing /> }
    }
  `
})
export class HomeGate {
  state = signal<'loading' | 'in' | 'out'>('loading');

  constructor() {
    inject(HttpClient).get('/api/auth/me').subscribe({
      next: () => this.state.set('in'),
      // 401 = signed out; anything else is a hiccup — show Home and let it surface the error
      error: err => this.state.set(err?.status === 401 ? 'out' : 'in')
    });
  }
}
