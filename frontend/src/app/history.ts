import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';

interface JobResult {
  platform?: string;
  success: boolean;
  error?: string;
}

interface Job {
  jobId: string;
  status: string;
  createdAt: string;
  stage?: string;
  publishAt?: string;
  results: JobResult[];
}

type Filter = 'all' | 'pinned' | 'scheduled' | 'done' | 'failed';

const PIN_KEY = 'socioflow:pinned-posts';

@Component({
  selector: 'app-history',
  imports: [DatePipe],
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Publishing log</div>
        <h2>Post history</h2>
        <p>Track every post, pin the ones that matter, and retry anything that didn't go through.</p>
      </div>
      <div class="page-actions">
        <button class="plain sm" (click)="load()" [disabled]="refreshing()">
          @if (refreshing()) { <span class="spinner"></span> }
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
          Refresh
        </button>
      </div>
    </div>

    @if (loading()) {
      @for (i of [1,2,3]; track i) { <div class="skeleton skeleton-card" style="margin-bottom:1rem"></div> }
    } @else {
      <div class="history-toolbar">
        <div class="tabs">
          @for (t of tabs; track t.key) {
            <button type="button" [class.on]="filter() === t.key" (click)="filter.set(t.key)">
              {{ t.label }}<span class="count">{{ countFor(t.key) }}</span>
            </button>
          }
        </div>
        <div class="search-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
          <input #q type="search" placeholder="Search platform or status…" [value]="search()" (input)="search.set(q.value)">
        </div>
      </div>

      @if (visiblePinned().length) {
        <div class="pinned-list">
          <div class="pin-section-label">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/></svg>
            Pinned to top · {{ visiblePinned().length }}
          </div>
          @for (job of visiblePinned(); track job.jobId) {
            <div class="card">
              <div class="post-card-head">
                <div class="post-meta">
                  <span class="post-date">{{ (job.publishAt ?? job.createdAt) | date: 'd MMM, h:mm a' }}</span>
                  <span class="badge {{ job.status }}">{{ job.status }}</span>
                  @if (job.stage) { <span class="faint">{{ job.stage }}</span> }
                </div>
                <button class="pin-btn is-pinned" type="button" title="Unpin" aria-label="Unpin post" (click)="togglePin(job.jobId)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/></svg>
                </button>
              </div>
              <div class="post-results">
                @for (r of job.results; track $index) {
                  <div class="result-line">
                    <span class="result-platform"><span class="platform-dot"></span>{{ r.platform ?? 'Post' }}</span>
                    <span class="badge" [class.ok]="r.success" [class.bad]="!r.success">{{ r.success ? 'Posted' : 'Failed' }}</span>
                    @if (r.error) { <span class="result-error">{{ r.error }}</span> }
                  </div>
                }
              </div>
              <div class="post-actions">
                @if (['Failed', 'Partial', 'Interrupted'].includes(job.status)) {
                  <button class="sm" (click)="retry(job)">Retry failed</button>
                }
                @if (job.status === 'Scheduled') {
                  <button class="plain sm" (click)="cancel(job)">Cancel</button>
                }
                <span class="post-id">{{ job.jobId.slice(0, 8) }}</span>
              </div>
            </div>
          }
        </div>
      }

      @if (visibleOthers().length) {
        @if (visiblePinned().length) { <div class="section-title"><h3>All other posts</h3></div> }
        @for (job of visibleOthers(); track job.jobId) {
          <div class="card">
            <div class="post-card-head">
              <div class="post-meta">
                <span class="post-date">{{ (job.publishAt ?? job.createdAt) | date: 'd MMM, h:mm a' }}</span>
                <span class="badge {{ job.status }}">{{ job.status }}</span>
                @if (job.stage) { <span class="faint">{{ job.stage }}</span> }
              </div>
              <button class="pin-btn" type="button" title="Pin to top" aria-label="Pin post" (click)="togglePin(job.jobId)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/></svg>
              </button>
            </div>
            <div class="post-results">
              @for (r of job.results; track $index) {
                <div class="result-line">
                  <span class="result-platform"><span class="platform-dot"></span>{{ r.platform ?? 'Post' }}</span>
                  <span class="badge" [class.ok]="r.success" [class.bad]="!r.success">{{ r.success ? 'Posted' : 'Failed' }}</span>
                  @if (r.error) { <span class="result-error">{{ r.error }}</span> }
                </div>
              }
            </div>
            <div class="post-actions">
              @if (['Failed', 'Partial', 'Interrupted'].includes(job.status)) {
                <button class="sm" (click)="retry(job)">Retry failed</button>
              }
              @if (job.status === 'Scheduled') {
                <button class="plain sm" (click)="cancel(job)">Cancel</button>
              }
              <span class="post-id">{{ job.jobId.slice(0, 8) }}</span>
            </div>
          </div>
        }
      }

      @if (!visiblePinned().length && !visibleOthers().length) {
        <div class="empty-state">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
          </div>
          <h3>{{ message() }}</h3>
          <p>Tap the pin icon on any post to keep it right at the top of your history.</p>
        </div>
      }
    }
  `
})
export class History implements OnDestroy {
  private http = inject(HttpClient);
  jobs = signal<Job[]>([]);
  pinned = signal<string[]>(this.readPins());
  filter = signal<Filter>('all');
  search = signal('');
  loading = signal(true);
  refreshing = signal(false);
  message = signal('No posts yet.');

  tabs: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'pinned', label: 'Pinned' },
    { key: 'scheduled', label: 'Scheduled' },
    { key: 'done', label: 'Done' },
    { key: 'failed', label: 'Failed' }
  ];

  private timer = setInterval(() => {
    if (this.jobs().some(j => j.status === 'Queued' || j.status === 'Running' || j.status === 'Scheduled')) this.load();
  }, 3000);

  constructor() { this.load(); }

  private readPins(): string[] {
    try { return JSON.parse(localStorage.getItem(PIN_KEY) ?? '[]'); }
    catch { return []; }
  }

  togglePin(jobId: string) {
    const next = this.pinned().includes(jobId)
      ? this.pinned().filter(id => id !== jobId)
      : [...this.pinned(), jobId];
    this.pinned.set(next);
    try { localStorage.setItem(PIN_KEY, JSON.stringify(next)); } catch { }
  }

  private matchesSearch(job: Job): boolean {
    const q = this.search().trim().toLowerCase();
    if (!q) return true;
    return job.status.toLowerCase().includes(q)
      || job.results.some(r => (r.platform ?? '').toLowerCase().includes(q) || (r.error ?? '').toLowerCase().includes(q));
  }

  private matchesFilter(job: Job, f: Filter): boolean {
    if (f === 'pinned') return this.pinned().includes(job.jobId);
    if (f === 'scheduled') return ['Scheduled', 'Queued', 'Running'].includes(job.status);
    if (f === 'done') return job.status === 'Done';
    if (f === 'failed') return ['Failed', 'Partial', 'Interrupted'].includes(job.status);
    return true;
  }

  private matches(job: Job): boolean {
    return this.matchesFilter(job, this.filter()) && this.matchesSearch(job);
  }

  visiblePinned = computed(() => this.jobs().filter(j => this.pinned().includes(j.jobId) && this.matches(j)));
  visibleOthers = computed(() => this.jobs().filter(j => !this.pinned().includes(j.jobId) && this.matches(j)));

  countFor(key: Filter): number {
    return this.jobs().filter(j => this.matchesSearch(j) && this.matchesFilter(j, key)).length;
  }

  load() {
    this.refreshing.set(true);
    this.http.get<Job[]>('/api/posts').subscribe({
      next: list => {
        this.jobs.set(list);
        this.message.set('No posts yet.');
        this.loading.set(false);
        this.refreshing.set(false);
      },
      error: () => {
        this.message.set('Could not load history.');
        this.loading.set(false);
        this.refreshing.set(false);
      }
    });
  }

  retry(job: Job) {
    if (job.status === 'Interrupted' && !confirm('Did you check the account? Retrying may post twice.')) return;
    this.http.post(`/api/posts/${job.jobId}/retry`, {}).subscribe(() => this.load());
  }

  cancel(job: Job) {
    this.http.delete(`/api/posts/${job.jobId}`).subscribe(() => this.load());
  }

  ngOnDestroy() { clearInterval(this.timer); }
}
