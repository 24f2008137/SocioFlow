import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { Avatar, isVideoType, platformLabel } from './platform';

interface AccountBrief {
  name?: string | null;
  handle?: string | null;
  avatar?: string | null;
  platform?: string | null;
}

interface JobResult {
  accountId?: string | null;
  platform?: string | null;
  success: boolean;
  postId?: string | null;
  error?: string | null;
  account?: AccountBrief | null;
}

interface Job {
  jobId: string;
  status: string;
  createdAt: string;
  publishAt?: string | null;
  stage?: string | null;
  caption?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  thumbnailUrl?: string | null;
  createdBy?: string | null;
  accounts?: AccountBrief[];
  results: JobResult[];
}

type Status = 'all' | 'drafts' | 'scheduled' | 'done' | 'failed';
type Sort = 'new' | 'old' | 'scheduled';
type View = 'grid' | 'list';

const PIN_KEY = 'socioflow:pinned-posts';

@Component({
  selector: 'app-history',
  imports: [DatePipe, NgTemplateOutlet, Avatar],
  styles: `
    .post-thumb { position: relative; min-width: 72px; min-height: 72px; }
    .play-open { position: absolute; inset: 0; display: grid; place-items: center; padding: 0;
                 background: transparent; border: 0; cursor: pointer; }
    .play-open:hover { background: rgb(0 0 0 / .12); transform: none; box-shadow: none; }
  `,
  template: `
    <div class="page-head">
      <div>
        <div class="page-eyebrow">Publishing log</div>
        <h2>Posts</h2>
        <p>Every post you have scheduled or published, with its per-account result.</p>
      </div>
      <div class="page-actions">
        <button class="plain sm" (click)="load()" [disabled]="refreshing()">
          @if (refreshing()) { <span class="spinner"></span> }
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
          Refresh
        </button>
        <button class="accent" (click)="createPost()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          Create post
        </button>
      </div>
    </div>

    <div class="posts-toolbar">
      <div class="search-wrap grow">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
        <input #q type="search" placeholder="Post or ID" [value]="search()" (input)="search.set(q.value)">
      </div>

      <select class="tool-select" [value]="platform()" (change)="platform.set($any($event.target).value)">
        <option value="all">All platforms</option>
        @for (p of platforms(); track p) { <option [value]="p">{{ p }}</option> }
      </select>

      <select class="tool-select" [value]="filter()" (change)="setStatus($any($event.target).value)">
        <option value="all">All statuses</option>
        <option value="drafts">Drafts</option>
        <option value="scheduled">Scheduled</option>
        <option value="done">Done</option>
        <option value="failed">Failed</option>
      </select>

      <select class="tool-select" [value]="sort()" (change)="sort.set($any($event.target).value)">
        <option value="new">Newest first</option>
        <option value="old">Oldest first</option>
        <option value="scheduled">Scheduled first</option>
      </select>

      <div class="view-toggle" role="group" aria-label="View">
        <button type="button" [class.on]="view() === 'grid'" (click)="view.set('grid')" title="Grid view">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>
        </button>
        <button type="button" [class.on]="view() === 'list'" (click)="view.set('list')" title="List view">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        </button>
      </div>
    </div>

    @if (loading()) {
      <div class="post-grid">
        @for (i of [1, 2, 3, 4, 5, 6]; track i) { <div class="skeleton skeleton-card"></div> }
      </div>
    } @else if (error()) {
      <div class="empty-state">
        <div class="empty-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>
        </div>
        <h3>Could not load posts</h3>
        <p>Check your connection and try again.</p>
        <button class="plain" (click)="load()">Retry</button>
      </div>
    } @else if (!filtered().length) {
      <div class="empty-state">
        <div class="empty-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
        </div>
        <h3>{{ message() }}</h3>
        <p>{{ jobs().length ? 'Try a different search or filter.' : 'Create your first post to see it here.' }}</p>
        @if (!jobs().length) { <button class="accent" (click)="createPost()">Create post</button> }
      </div>
    } @else {
      @if (pinnedVisible().length) {
        <div class="pin-section-label">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/></svg>
          Pinned to top · {{ pinnedVisible().length }}
        </div>
      }

      <div class="post-grid" [class.list]="view() === 'list'">
        @for (job of pinnedVisible(); track job.jobId) {
          <ng-container *ngTemplateOutlet="card; context: { $implicit: job, pinned: true }"></ng-container>
        }
        @for (job of othersVisible(); track job.jobId) {
          <ng-container *ngTemplateOutlet="card; context: { $implicit: job, pinned: false }"></ng-container>
        }
      </div>
    }

    <ng-template #card let-job let-pinned="pinned">
      <article class="post-card" [class.is-pinned]="pinned">
        <div class="post-card-top">
          <sf-avatar [src]="primary(job).avatar" [name]="primary(job).name ?? 'Post'" [size]="34"
                     [badge]="primary(job).platform ?? null"></sf-avatar>
          <span class="badge {{ job.status }}">{{ job.status }}</span>
          <div class="pop-anchor post-card-menu">
            <button class="icon-btn sm" title="More" aria-label="Post actions"
                    (click)="menuFor.set(menuFor() === job.jobId ? null : job.jobId)">
              <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>
            </button>
            @if (menuFor() === job.jobId) {
              <div class="pop-veil" (click)="menuFor.set(null)"></div>
              <div class="popover menu-pop menu-right">
                <button class="menu-item" (click)="copyId(job); menuFor.set(null)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/></svg>
                  {{ copied() === job.jobId ? 'Copied!' : 'Copy ID' }}
                </button>
                <button class="menu-item" (click)="togglePin(job.jobId); menuFor.set(null)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/></svg>
                  {{ pinned ? 'Unpin' : 'Pin to top' }}
                </button>
                @if (['Failed', 'Partial', 'Interrupted'].includes(job.status)) {
                  <button class="menu-item" (click)="retry(job); menuFor.set(null)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 11-2.3-5.6"/><path d="M20 4v4h-4"/></svg>
                    Retry failed
                  </button>
                }
                @if (job.status === 'Scheduled') {
                  <button class="menu-item danger" (click)="cancel(job); menuFor.set(null)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
                    Cancel schedule
                  </button>
                }
              </div>
            }
          </div>
        </div>

        <div class="post-card-body">
          @if (job.thumbnailUrl || job.mediaUrl || job.mediaType) {
            <div class="post-thumb" [class.video]="isVideo(job)">
              @if (job.thumbnailUrl) { <img [src]="job.thumbnailUrl" alt="" loading="lazy"> }
              @else if (job.mediaUrl && !isVideo(job)) { <img [src]="job.mediaUrl" alt="" loading="lazy"> }
              @if (posted(job)[0]; as first) {
                <button type="button" class="play-open" [title]="'Open on ' + first.platform"
                        [attr.aria-label]="'Open on ' + first.platform" (click)="open(job, first)">
                  <span class="play-badge">
                    <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M9 6.5l9 5.5-9 5.5z"/></svg>
                  </span>
                </button>
              }
            </div>
          }
          <p class="post-caption">{{ job.caption?.trim() || 'Media-only post' }}</p>
        </div>

        <div class="post-card-foot">
          <span class="post-when">
            {{ (job.publishAt ?? job.createdAt) | date: 'd MMM, h:mm a' }} UTC
            @if (job.createdBy) { <span class="muted"> by {{ job.createdBy }}</span> }
          </span>
          <div class="post-chips">
            <button class="id-chip" type="button" title="Copy ID" (click)="copyId(job)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/></svg>
              ID {{ copied() === job.jobId ? 'copied' : job.jobId.slice(0, 8) }}
            </button>
            @if (primary(job).name) {
              <span class="account-chip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19a7 7 0 0114 0"/></svg>
                {{ workspace() || primary(job).name }}
              </span>
            }
            @for (r of posted(job); track r.accountId) {
              <button class="id-chip" type="button" (click)="open(job, r)">▶ View on {{ r.platform }}</button>
            }
          </div>
        </div>

        @if (job.status === 'Failed' || job.status === 'Partial' || job.status === 'Interrupted') {
          <div class="post-card-actions">
            <button class="sm" (click)="retry(job)">Retry failed</button>
          </div>
        }
        @if (job.status === 'Draft') {
          <div class="post-card-actions">
            <button class="sm" [disabled]="publishing() === job.jobId" (click)="publishDraft(job)">Publish now</button>
            <button class="plain sm" (click)="deleteDraft(job)">Delete</button>
          </div>
        }
        @if (job.status === 'Scheduled') {
          <div class="post-card-actions">
            <button class="plain sm" (click)="cancel(job)">Cancel</button>
          </div>
        }
      </article>
    </ng-template>
  `
})
export class History implements OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  jobs = signal<Job[]>([]);
  pinned = signal<string[]>(this.readPins());
  filter = signal<Status>('all');
  platform = signal('all');
  sort = signal<Sort>('new');
  view = signal<View>('grid');
  search = signal('');
  loading = signal(true);
  refreshing = signal(false);
  error = signal(false);
  menuFor = signal<string | null>(null);
  copied = signal<string | null>(null);
  message = signal('No posts yet.');
  workspace = signal('');
  publishing = signal<string | null>(null);

  platforms = computed(() => {
    const set = new Set<string>();
    for (const job of this.jobs())
      for (const account of job.accounts ?? []) if (account.platform) set.add(platformLabel(account.platform));
    for (const job of this.jobs())
      for (const r of job.results) if (r.platform) set.add(platformLabel(r.platform));
    return [...set].sort();
  });

  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const platform = this.platform();
    const list = this.jobs().filter(job => {
      if (platform !== 'all' && !this.matchesPlatform(job, platform)) return false;
      if (!this.matchesStatus(job, this.filter())) return false;
      if (!q) return true;
      const haystack = [
        job.jobId, job.status, job.caption ?? '', job.createdBy ?? '',
        ...job.results.map(r => `${r.platform ?? ''} ${r.error ?? ''} ${r.account?.name ?? ''}`),
        ...(job.accounts ?? []).map(a => `${a.name ?? ''} ${a.handle ?? ''} ${a.platform ?? ''}`)
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });

    const sorted = [...list];
    if (this.sort() === 'old') sorted.reverse();
    else if (this.sort() === 'scheduled')
      sorted.sort((a, b) => (a.publishAt ? 0 : 1) - (b.publishAt ? 0 : 1));
    return sorted;
  });

  pinnedVisible = computed(() => this.filtered().filter(j => this.pinned().includes(j.jobId)));
  othersVisible = computed(() => this.filtered().filter(j => !this.pinned().includes(j.jobId)));

  private timer = setInterval(() => {
    if (this.jobs().some(j => ['Queued', 'Running', 'Scheduled'].includes(j.status))) this.load();
  }, 3000);

  constructor() {
    this.http.get<{ name?: string }>('/api/workspace')
      .subscribe({ next: w => this.workspace.set(w.name ?? ''), error: () => {} });
    this.route.queryParamMap.subscribe(params => {
      const filter = params.get('filter');
      if (filter === 'failed' || filter === 'scheduled' || filter === 'done' || filter === 'drafts' || filter === 'all') {
        this.filter.set(filter);
      }
      const q = params.get('q');
      if (q !== null) this.search.set(q);
      this.load();
    });
  }

  private matchesStatus(job: Job, f: Status) {
    if (f === 'drafts') return job.status === 'Draft';
    if (f === 'scheduled') return ['Scheduled', 'Queued', 'Running'].includes(job.status);
    if (f === 'done') return job.status === 'Done';
    if (f === 'failed') return ['Failed', 'Partial', 'Interrupted'].includes(job.status);
    return true;
  }

  private matchesPlatform(job: Job, wanted: string) {
    const hit = (p?: string | null) => !!p && platformLabel(p) === wanted;
    return (job.accounts ?? []).some(a => hit(a.platform)) || job.results.some(r => hit(r.platform));
  }

  setStatus(value: string) { this.filter.set(value as Status); }

  primary(job: Job): AccountBrief {
    return job.accounts?.[0] ?? job.results.find(r => r.account)?.account ?? {};
  }

  isVideo(job: Job) {
    return isVideoType(job.mediaType) || !!job.mediaUrl?.toLowerCase().split('?')[0].endsWith('.mp4');
  }

  createPost() {
    this.router.navigate([{ outlets: { drawer: ['post'] } }]);
  }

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

  copyId(job: Job) {
    navigator.clipboard?.writeText(job.jobId).catch(() => { });
    this.copied.set(job.jobId);
    setTimeout(() => this.copied.set(null), 1800);
  }

  load() {
    this.refreshing.set(true);
    this.error.set(false);
    this.http.get<Job[]>('/api/posts').subscribe({
      next: list => {
        this.jobs.set(list);
        this.message.set('No posts yet.');
        this.loading.set(false);
        this.refreshing.set(false);
      },
      error: () => {
        this.message.set(this.jobs().length ? 'Could not refresh.' : 'Could not load posts.');
        this.error.set(!this.jobs().length);
        this.loading.set(false);
        this.refreshing.set(false);
      }
    });
  }

  retry(job: Job) {
    if (job.status === 'Interrupted' && !confirm('Did you check the account? Retrying may post twice.')) return;
    this.http.post(`/api/posts/${job.jobId}/retry`, {}).subscribe(() => this.load());
  }

  posted(job: Job) {
    return job.results.filter(r => r.success && r.postId && r.accountId);
  }

  open(job: Job, r: JobResult) {
    // open the tab now, or the browser blocks it as a pop-up
    const tab = window.open('', '_blank');
    if (!tab) return;
    tab.opener = null;
    const go = () => tab.location.href = `/api/posts/${job.jobId}/open/${r.accountId}`;
    // renew the login first: a page visit cannot do that by itself
    this.http.post('/api/auth/refresh', {}).subscribe({ next: go, error: go });
  }

  publishDraft(job: Job) {
    if (!confirm('Publish this draft now?')) return;
    this.publishing.set(job.jobId);
    this.http.post(`/api/posts/${job.jobId}/publish`, {}).subscribe({
      next: () => { this.publishing.set(null); this.load(); },
      error: e => {
        this.publishing.set(null);
        alert(e.error?.error ?? 'Could not publish this draft.');
      }
    });
  }

  deleteDraft(job: Job) {
    if (!confirm('Delete this draft?')) return;
    this.http.delete(`/api/posts/${job.jobId}/draft`).subscribe(() => this.load());
  }

  cancel(job: Job) {
    this.http.delete(`/api/posts/${job.jobId}`).subscribe(() => this.load());
  }

  ngOnDestroy() { clearInterval(this.timer); }
}
