import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { DatePipe } from '@angular/common';
import { Avatar, PlatformIcon, platformLabel } from './platform';

export interface Account {
  accountId: string;
  platform: string;
  displayName: string;
  status: string;
  username?: string | null;
  pictureUrl?: string | null;
  type?: string;
  parentAccountId?: string | null;
  connectedAt?: string;
}

@Component({
  selector: 'app-accounts',
  imports: [DatePipe, Avatar, PlatformIcon],
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Channels</div>
        <h2>Connections</h2>
        <p>The pages, profiles and channels Publishr can publish to.</p>
      </div>
      <div class="page-actions">
        <div class="pop-anchor">
          <button class="accent" (click)="connectOpen.set(!connectOpen())">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            New connection
          </button>
          @if (connectOpen()) {
            <div class="pop-veil" (click)="connectOpen.set(false)"></div>
            <div class="popover menu-pop">
              <button class="menu-item" (click)="connect('facebook')">
                <span class="platform-tile tile-facebook"><sf-platform platform="facebook"></sf-platform></span>
                <span><strong>Facebook &amp; Instagram</strong><small class="muted">Pages and professional profiles</small></span>
              </button>
              <button class="menu-item" (click)="connect('youtube')">
                <span class="platform-tile tile-youtube"><sf-platform platform="youtube"></sf-platform></span>
                <span><strong>YouTube</strong><small class="muted">Channels and Shorts</small></span>
              </button>
            </div>
          }
        </div>
      </div>
    </div>

    @if (needsReconnect().length) {
      <div class="alert alert-bad reconnect-banner">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>
        <span class="alert-body">
          {{ needsReconnect().length }} account{{ needsReconnect().length === 1 ? '' : 's' }} need reconnecting.
          They stop working until you reconnect them.
        </span>
        <button type="button" (click)="connect(needsReconnect()[0].platform)">Reconnect</button>
      </div>
    }

    <div class="conn-toolbar">
      <div class="search-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
        <input #q type="search" placeholder="Search accounts…" [value]="search()" (input)="search.set(q.value)">
      </div>
      <span class="faint">{{ visible().length }} shown</span>
    </div>

    <div class="card table-card">
      @if (loading()) {
        <div class="table-head"><span>Account</span><span>Type</span><span>Status</span><span>Connected</span><span></span></div>
        @for (i of [1, 2, 3]; track i) {
          <div class="table-row">
            <div class="cell-account">
              <span class="skeleton skeleton-circle"></span>
              <span class="skeleton skeleton-line w-50" style="margin:0; width:140px"></span>
            </div>
            <span class="skeleton skeleton-line w-30" style="margin:0; width:60px"></span>
            <span class="skeleton skeleton-line w-30" style="margin:0; width:80px"></span>
            <span class="skeleton skeleton-line w-30" style="margin:0; width:90px"></span>
            <span></span>
          </div>
        }
      } @else if (error()) {
        <div class="empty-state" style="border:0">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>
          </div>
          <h3>Could not load connections</h3>
          <p>Check your connection and try again.</p>
          <button class="plain" (click)="load()">Retry</button>
        </div>
      } @else if (!accounts().length) {
        <div class="empty-state" style="border:0">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6"/><path d="M11 6.5l1.5-1.5a4 4 0 115.7 5.7L16.5 12"/><path d="M13 17.5L11.5 19a4 4 0 11-5.7-5.7L7.5 12"/></svg>
          </div>
          <h3>No connections yet</h3>
          <p>Connect Facebook, Instagram or YouTube to start publishing.</p>
          <button class="accent" (click)="connectOpen.set(true)">New connection</button>
        </div>
      } @else {
        <div class="table-head">
          <span>Account</span><span>Type</span><span>Status</span><span>Connected</span><span></span>
        </div>

        @for (a of visible(); track a.accountId) {
          <div class="table-row">
            <div class="cell-account">
              <sf-avatar [src]="a.pictureUrl" [name]="a.displayName" [size]="34" [badge]="a.platform"></sf-avatar>
              <span class="cell-account-text">
                <strong>{{ a.displayName }}</strong>
                <small class="muted">{{ platformLabel(a.platform) }}{{ a.username ? ' · @' + a.username : '' }}</small>
              </span>
            </div>
            <span class="cell-type">{{ a.type || 'Profile' }}</span>
            <span><span class="badge {{ statusClass(a.status) }}">{{ statusLabel(a.status) }}</span></span>
            <span class="cell-date">{{ a.connectedAt ? (a.connectedAt | date: 'd MMM, yyyy') : '—' }}</span>
            <span class="cell-menu">
              <div class="pop-anchor">
                <button class="icon-btn sm" title="More" aria-label="More actions" (click)="menuFor.set(menuFor() === a.accountId ? null : a.accountId)">
                  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>
                </button>
                @if (menuFor() === a.accountId) {
                  <div class="pop-veil" (click)="menuFor.set(null)"></div>
                  <div class="popover menu-pop menu-right">
                    <button class="menu-item" (click)="refresh(a)">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 11-2.3-5.6"/><path d="M20 4v4h-4"/></svg>
                      Refresh profile
                    </button>
                    @if (a.status !== 'Healthy') {
                      <button class="menu-item" (click)="connect(a.platform)">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6"/><path d="M11 6.5l1.5-1.5a4 4 0 115.7 5.7L16.5 12"/></svg>
                        Reconnect
                      </button>
                    }
                    <button class="menu-item danger" (click)="disconnect(a)">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12M10 7V5h4v2M8 7l1 13h6l1-13"/></svg>
                      Disconnect
                    </button>
                  </div>
                }
              </div>
            </span>
          </div>
        } @empty {
          <div class="empty-state" style="border:0">
            <div class="empty-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
            </div>
            <h3>No matches</h3>
            <p>Nothing matches “{{ search() }}”.</p>
          </div>
        }
      }
    </div>
  `
})
export class Accounts {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);

  accounts = signal<Account[]>([]);
  loading = signal(true);
  error = signal(false);
  search = signal('');
  menuFor = signal<string | null>(null);
  connectOpen = signal(false);

  constructor() {
    // the connect flow opened us as a popup: say thanks and close
    if (this.route.snapshot.queryParamMap.get('popup') === '1') {
      setTimeout(() => window.close(), 50);
    }
    this.load();
  }

  load() {
    this.loading.set(true);
    this.error.set(false);
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => { this.accounts.set(list); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); }
    });
  }

  visible = () => {
    const q = this.search().trim().toLowerCase();
    if (!q) return this.accounts();
    return this.accounts().filter(a =>
      `${a.displayName} ${a.username ?? ''} ${a.platform} ${a.type ?? ''}`.toLowerCase().includes(q));
  };

  needsReconnect = () => this.accounts().filter(a => a.status !== 'Healthy');

  platformLabel = platformLabel;

  statusLabel(status: string) {
    switch (status) {
      case 'Healthy': return 'Connected';
      case 'Expiring': return 'Expiring soon';
      case 'ReconnectNeeded': return 'Needs reconnecting';
      case 'Disconnected': return 'Disconnected';
      default: return status;
    }
  }

  statusClass(status: string) {
    return status === 'Healthy' ? 'ok' : status === 'Expiring' ? 'Partial' : 'bad';
  }

  // renew the login first, because a full page visit cannot do it by itself
  connect(platform: string) {
    this.connectOpen.set(false);
    this.menuFor.set(null);
    this.http.post('/api/auth/refresh', {}).subscribe({
      next: () => {
        const popup = window.open(`/api/connect/${platform}`, 'socioflow-connect',
          'width=540,height=740,menubar=no,toolbar=no');
        if (!popup) { location.href = `/api/connect/${platform}`; return; }
        const timer = setInterval(() => {
          if (popup.closed) { clearInterval(timer); this.load(); }
        }, 600);
      },
      error: () => location.href = '/login'
    });
  }

  refresh(a: Account) {
    this.menuFor.set(null);
    this.http.post(`/api/accounts/${a.accountId}/refresh`, {}).subscribe({ next: () => this.load(), error: () => this.load() });
  }

  disconnect(a: Account) {
    this.menuFor.set(null);
    if (!confirm(`Disconnect ${a.displayName}?`)) return;
    this.http.delete(`/api/accounts/${a.accountId}`).subscribe(() => this.load());
  }
}
