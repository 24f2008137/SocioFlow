import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

interface DocsPayload {
  status?: string;
  message?: string;
  endpoints?: string[];
}

@Component({
  selector: 'app-docs',
  imports: [RouterLink],
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Reference</div>
        <h2>API documentation</h2>
        <p>The full reference is being written. Until then, this is what the API exposes today.</p>
      </div>
    </div>

    <div class="card docs-card">
      <div class="status-icon busy" style="margin-bottom:.9rem">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 016.5 3H19v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 20.5A2.5 2.5 0 016.5 18H19v3H6.5A2.5 2.5 0 014 20.5z"/></svg>
      </div>
      <h3 style="text-align:center">Documentation coming soon</h3>
      <p class="muted" style="text-align:center; max-width:460px; margin:.4rem auto 0">
        {{ message() || 'Guides, examples and a full endpoint reference will live here.' }}
      </p>

      @if (loading()) {
        <div class="loading-state" style="justify-content:center">Loading endpoints…</div>
      } @else if (endpoints().length) {
        <ul class="docs-endpoints">
          @for (e of endpoints(); track e) { <li><code>{{ e }}</code></li> }
        </ul>
      }
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <h3>While you wait</h3>
          <div class="card-sub">The pieces you can already build against.</div>
        </div>
      </div>
      <div class="docs-links">
        <a routerLink="/keys" class="docs-link">
          <strong>API keys</strong>
          <span class="muted">Create a key and call the API from your own tools.</span>
        </a>
        <a routerLink="/history" class="docs-link">
          <strong>Post history</strong>
          <span class="muted">Every post, its caption, media and per-account results.</span>
        </a>
        <a routerLink="/accounts" class="docs-link">
          <strong>Connections</strong>
          <span class="muted">Connected pages, profiles and channels with their avatars.</span>
        </a>
      </div>
    </div>
  `
})
export class Docs {
  private http = inject(HttpClient);
  loading = signal(true);
  message = signal('');
  endpoints = signal<string[]>([]);

  constructor() {
    this.http.get<DocsPayload>('/api/docs').subscribe({
      next: payload => {
        this.message.set(payload.message ?? '');
        this.endpoints.set(payload.endpoints ?? []);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }
}
