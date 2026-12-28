import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Account } from './accounts';

interface Job {
  jobId: string;
  status: string;
  createdAt: string;
  publishAt?: string;
  results: { platform?: string; success: boolean; error?: string }[];
}

@Component({
  selector: 'app-home',
  imports: [RouterLink, DatePipe],
  template: `
    <section class="hero">
      <div class="eyebrow">Good to see you</div>
      <h1>Ready to publish something great?</h1>
      <p>Plan, schedule, and share across Instagram, Facebook, and YouTube from one calm, focused workspace.</p>
      <div class="actions">
        <a class="button white lg" routerLink="/post">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          Create a post
        </a>
        <a class="button glass lg" routerLink="/accounts">Manage accounts</a>
      </div>
    </section>

    @if (loading()) {
      <div class="grid grid-4">
        @for (i of [1,2,3,4]; track i) { <div class="skeleton skeleton-stat"></div> }
      </div>
      <div class="card" style="margin-top:1rem">
        <div class="skeleton skeleton-line w-30"></div>
        @for (i of [1,2,3]; track i) { <div class="skeleton skeleton-line w-90"></div> }
      </div>
    } @else {
      <div class="grid grid-4">
        <div class="stat">
          <div class="stat-top">
            <span class="stat-label">Connected accounts</span>
            <span class="stat-icon indigo">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M3 20a6 6 0 0112 0"/><path d="M16 11h5M18.5 8.5v5"/></svg>
            </span>
          </div>
          <div class="stat-value">{{ accounts().length }}</div>
          <div class="stat-label">Channels ready to publish</div>
        </div>
        <div class="stat">
          <div class="stat-top">
            <span class="stat-label">Published</span>
            <span class="stat-icon green">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            </span>
          </div>
          <div class="stat-value">{{ done() }}</div>
          <div class="stat-label">Completed posts</div>
        </div>
        <div class="stat">
          <div class="stat-top">
            <span class="stat-label">Scheduled</span>
            <span class="stat-icon purple">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
            </span>
          </div>
          <div class="stat-value">{{ scheduled() }}</div>
          <div class="stat-label">Queued for later</div>
        </div>
        <div class="stat">
          <div class="stat-top">
            <span class="stat-label">Needs attention</span>
            <span class="stat-icon amber">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>
            </span>
          </div>
          <div class="stat-value">{{ failed() }}</div>
          <div class="stat-label">Failed or partial posts</div>
        </div>
      </div>

      <div class="section-title">
        <h3>Recent activity</h3>
        <a routerLink="/history">View all posts →</a>
      </div>
      <div class="card">
        @for (job of recent(); track job.jobId) {
          <div class="activity-row">
            <span class="activity-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>
            </span>
            <div class="activity-main">
              <div class="activity-title">{{ (job.publishAt ?? job.createdAt) | date: 'd MMM, h:mm a' }}</div>
              <div class="activity-sub">{{ platforms(job) || 'Scheduled post' }}</div>
            </div>
            <span class="badge {{ job.status }}">{{ job.status }}</span>
          </div>
        } @empty {
          <div class="empty-state" style="border:0; padding:1.5rem 0">
            <div class="empty-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
            </div>
            <h3>No posts yet</h3>
            <p>Your publishing history will show up here as soon as you create your first post.</p>
            <a class="button" routerLink="/post">Create your first post</a>
          </div>
        }
      </div>

      <div class="section-title">
        <h3>Coming next for your workspace</h3>
        <span class="faint">Reserved space · rolling out soon</span>
      </div>
      <div class="grid grid-2">
        <a class="module-card" routerLink="/analytics" style="color:inherit">
          <span class="soon-badge badge">Soon</span>
          <span class="module-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>
          </span>
          <h3>Analytics</h3>
          <p>Reach, impressions, engagement, and per-platform performance in one clean view.</p>
        </a>
        <a class="module-card" routerLink="/ads" style="color:inherit">
          <span class="soon-badge badge">Soon</span>
          <span class="module-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l14-6v14L3 13v-2z"/><path d="M7 14v5a2 2 0 002 2h1"/></svg>
          </span>
          <h3>Google Ads</h3>
          <p>Campaign insights and promoted-post controls alongside your organic publishing.</p>
        </a>
      </div>
    }
  `
})
export class Home {
  private http = inject(HttpClient);
  accounts = signal<Account[]>([]);
  jobs = signal<Job[]>([]);
  loading = signal(true);

  done = computed(() => this.jobs().filter(j => j.status === 'Done').length);
  scheduled = computed(() => this.jobs().filter(j => j.status === 'Scheduled' || j.status === 'Queued').length);
  failed = computed(() => this.jobs().filter(j => j.status === 'Failed' || j.status === 'Partial' || j.status === 'Interrupted').length);
  recent = computed(() => this.jobs().slice(0, 5));

  constructor() {
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => this.accounts.set(list),
      error: () => {}
    });
    this.http.get<Job[]>('/api/posts').subscribe({
      next: list => { this.jobs.set(list); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  platforms(job: Job): string {
    return job.results.map(r => r.platform).filter(Boolean).join(' · ');
  }
}
