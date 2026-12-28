import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';

export interface Account {
  accountId: string;
  platform: string;
  displayName: string;
  status: string;
}

@Component({
  selector: 'app-accounts',
  template: `
    <div class="card row">
      <h2>Accounts</h2>
      <button (click)="connect('facebook')">Connect Facebook and Instagram</button>
      <button (click)="connect('youtube')">Connect YouTube</button>
    </div>
    @if (connected) { <p><span class="badge ok">{{ connected }} account(s) connected</span></p> }
    @for (a of accounts(); track a.accountId) {
      <div class="card row">
        <div><strong>{{ a.displayName }}</strong><div class="muted">{{ a.platform }} · {{ a.status }}</div></div>
        <button class="plain" (click)="disconnect(a)">Disconnect</button>
      </div>
    } @empty { <div class="card">No accounts yet.</div> }
  `
})
export class Accounts {
  private http = inject(HttpClient);
  connected = inject(ActivatedRoute).snapshot.queryParamMap.get('connected');
  accounts = signal<Account[]>([]);

  constructor() { this.load(); }

  load() {
    this.http.get<Account[]>('/api/accounts').subscribe(list => this.accounts.set(list));
  }

  // renew the login first, because a full page visit cannot do it by itself
  connect(platform: string) {
    this.http.post('/api/auth/refresh', {}).subscribe({
      next: () => location.href = `/api/connect/${platform}`,
      error: () => location.href = '/login'
    });
  }

  disconnect(a: Account) {
    if (!confirm(`Disconnect ${a.displayName}?`)) return;
    this.http.delete(`/api/accounts/${a.accountId}`).subscribe(() => this.load());
  }
}
