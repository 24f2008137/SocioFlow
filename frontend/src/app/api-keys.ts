import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

interface ApiKey { keyId: string; name: string; prefix: string; }

@Component({
  selector: 'app-api-keys',
  template: `
    <div class="card">
      <h2>API keys</h2>
      <input #name placeholder="Key name">
      <button (click)="create(name.value); name.value = ''">Create key</button>
      @if (newKey()) { <p>Copy it now, it is shown only once:<br><code>{{ newKey() }}</code></p> }
    </div>
    @for (k of keys(); track k.keyId) {
      <div class="card row">
        <div><strong>{{ k.name }}</strong><div class="muted">{{ k.prefix }}…</div></div>
        <button class="plain" (click)="revoke(k)">Revoke</button>
      </div>
    } @empty { <div class="card">No keys yet.</div> }
  `
})
export class ApiKeys {
  private http = inject(HttpClient);
  keys = signal<ApiKey[]>([]);
  newKey = signal('');

  constructor() { this.load(); }

  load() {
    this.http.get<ApiKey[]>('/api/keys').subscribe(list => this.keys.set(list));
  }

  create(name: string) {
    if (!name.trim()) return;
    this.http.post<{ key: string }>('/api/keys', { name }).subscribe(r => {
      this.newKey.set(r.key);
      this.load();
    });
  }

  revoke(k: ApiKey) {
    if (!confirm(`Revoke ${k.name}?`)) return;
    this.http.delete(`/api/keys/${k.keyId}`).subscribe(() => this.load());
  }
}
