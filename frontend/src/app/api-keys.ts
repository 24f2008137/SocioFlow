import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

interface ApiKey { keyId: string; name: string; prefix: string; }

@Component({
  selector: 'app-api-keys',
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Developer</div>
        <h2>API keys</h2>
        <p>Create keys to publish from your own tools and scripts. Each key is shown only once.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <h3>Create a new key</h3>
          <div class="card-sub">Give the key a name so you can tell your tools apart later.</div>
        </div>
      </div>
      <div class="row">
        <input #name placeholder="e.g. Automation script" style="max-width:340px"
          (keyup.enter)="create(name.value); name.value = ''">
        <button (click)="create(name.value); name.value = ''">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          Create key
        </button>
      </div>
      @if (newKey()) {
        <div class="alert alert-ok" style="margin-top:1rem; margin-bottom:0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
          <span class="alert-body">
            <strong>Copy it now — it is shown only once</strong>
            <code>{{ newKey() }}</code>
          </span>
          <button type="button" (click)="copy(newKey())">{{ copied() ? 'Copied' : 'Copy' }}</button>
        </div>
      }
    </div>

    @if (loading()) {
      <div class="card">
        @for (i of [1, 2]; track i) {
          <div class="item-row">
            <div class="skeleton skeleton-circle" style="border-radius:11px"></div>
            <div class="item-main">
              <div class="skeleton skeleton-line w-50" style="margin-bottom:.4rem"></div>
              <div class="skeleton skeleton-line w-30" style="margin-bottom:0"></div>
            </div>
          </div>
        }
      </div>
    } @else if (keys().length) {
      <div class="card">
        @for (k of keys(); track k.keyId) {
          <div class="item-row">
            <span class="platform-tile tile-generic">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2 2M14 9l2 2"/></svg>
            </span>
            <div class="item-main">
              <div class="item-title">{{ k.name }}</div>
              <div class="item-sub"><code>{{ k.prefix }}…</code></div>
            </div>
            <button class="danger sm" (click)="revoke(k)">Revoke</button>
          </div>
        }
      </div>
    } @else {
      <div class="empty-state">
        <div class="empty-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2 2M14 9l2 2"/></svg>
        </div>
        <h3>No keys yet</h3>
        <p>Create a key above to start publishing from your own tools with the Publishr API.</p>
      </div>
    }
  `
})
export class ApiKeys {
  private http = inject(HttpClient);
  keys = signal<ApiKey[]>([]);
  newKey = signal('');
  copied = signal(false);
  loading = signal(true);

  constructor() { this.load(); }

  load() {
    this.http.get<ApiKey[]>('/api/keys').subscribe({
      next: list => { this.keys.set(list); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  create(name: string) {
    if (!name.trim()) return;
    this.copied.set(false);
    this.http.post<{ key: string }>('/api/keys', { name }).subscribe(r => {
      this.newKey.set(r.key);
      this.load();
    });
  }

  copy(text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    }).catch(() => { });
  }

  revoke(k: ApiKey) {
    if (!confirm(`Revoke ${k.name}? Anything using this key will stop working.`)) return;
    this.http.delete(`/api/keys/${k.keyId}`).subscribe(() => this.load());
  }
}
