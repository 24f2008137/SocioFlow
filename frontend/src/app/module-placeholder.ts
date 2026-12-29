import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-module-placeholder',
  imports: [RouterLink],
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Coming soon</div>
        <h2>{{ title }}</h2>
        <p>{{ description }}</p>
      </div>
      <div class="page-actions">
        <a class="button plain sm" routerLink="/">Back to dashboard</a>
      </div>
    </div>

    <div class="card" style="border-style:dashed; background:linear-gradient(160deg,#fff 0%,#faf9f7 100%)">
      <div class="row" style="margin-bottom:1rem">
        <div class="row-start" style="gap:.8rem">
          <span class="stat-icon indigo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>
          </span>
          <div>
            <h3>{{ title }} workspace reserved</h3>
            <div class="muted">This space is ready for the next release — no setup needed from you.</div>
          </div>
        </div>
        <span class="badge soon-badge plain-badge">On the roadmap</span>
      </div>
      <div class="grid grid-3">
        @for (item of features; track item) {
          <div class="module-card" style="border-style:solid; border-color:var(--border); box-shadow:none">
            <h4>{{ item }}</h4>
            <p>Planned for {{ title.toLowerCase() }}.</p>
          </div>
        }
      </div>
    </div>

    <div class="empty-state">
      <div class="empty-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
      </div>
      <h3>Keep publishing in the meantime</h3>
      <p>Everything you need today — accounts, scheduling, post history, and pinning — is ready to go.</p>
      <a class="button" routerLink="/post">Create a post</a>
    </div>
  `
})
export class ModulePlaceholder {
  private route = inject(ActivatedRoute);
  private data = this.route.snapshot.data;
  title = this.data['title'] ?? 'Coming soon';
  description = this.data['description'] ?? 'A new workspace is on its way.';
  features: string[] = this.data['features'] ?? [];
}
