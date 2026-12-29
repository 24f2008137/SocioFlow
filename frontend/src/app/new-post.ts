import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { Subscription, firstValueFrom, timeout } from 'rxjs';
import { Account } from './accounts';
import { Avatar, PlatformIcon, charLimit, platformKey, platformLabel } from './platform';

const MB = 1024 * 1024;

/** true while the composer holds something worth confirming before it closes */
export const drawerDirty = signal(false);

@Component({
  selector: 'app-new-post',
  imports: [DecimalPipe, RouterLink, Avatar, PlatformIcon],
  host: {
    '(window:beforeunload)': 'warn($event)',
    '(keydown)': 'onKey($event)'
  },
  template: `
    <div class="drawer-veil" (click)="requestClose()"></div>

    <aside class="drawer" role="dialog" aria-modal="true" aria-label="Create post">
      <header class="drawer-head">
        <div>
          <div class="page-eyebrow">Composer</div>
          <h2>Create post</h2>
        </div>
        <button class="icon-btn" type="button" (click)="requestClose()" title="Close (Esc)" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>

      <div class="drawer-scroll">
        <div class="drawer-grid">
          <div class="drawer-form">

            <!-- ---------------------------------------------------- accounts -->
            <section class="dsection">
              <div class="dsection-head">
                <h3>Accounts</h3>
                @if (selected().length) {
                  <span class="dsection-tools">
                    <span class="faint">{{ selected().length }} selected</span>
                    <button class="plain xs" type="button" (click)="resetAccounts()">Reset</button>
                  </span>
                }
              </div>

              @if (accountsError()) {
                <div class="inline-state">
                  <span>Could not load accounts.</span>
                  <button class="plain xs" type="button" (click)="loadAccounts()">Retry</button>
                </div>
              } @else if (accountsLoading()) {
                <div class="avatar-row">
                  @for (i of [1, 2, 3, 4, 5]; track i) {
                    <span class="skeleton skeleton-circle" style="width:52px;height:52px"></span>
                  }
                </div>
              } @else if (!accounts().length) {
                <div class="inline-state">
                  <span>No accounts connected yet.</span>
                  <a routerLink="/accounts">Connect one →</a>
                </div>
              } @else {
                <div class="search-wrap small">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
                  <input #aq type="search" placeholder="Search accounts…" [value]="accountSearch()" (input)="accountSearch.set(aq.value)">
                </div>
                <div class="avatar-row">
                  @for (a of visibleAccounts(); track a.accountId) {
                    <button type="button" class="avatar-pick" [class.on]="selected().includes(a.accountId)"
                            (click)="toggle(a.accountId)" [title]="a.displayName">
                      <span class="avatar-pick-face">
                        <sf-avatar [src]="a.pictureUrl" [name]="a.displayName" [size]="52" [badge]="a.platform"></sf-avatar>
                        @if (selected().includes(a.accountId)) {
                          <span class="avatar-check">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                          </span>
                        }
                      </span>
                      <span class="avatar-pick-name">{{ a.displayName }}</span>
                      <span class="avatar-pick-sub">{{ platformLabel(a.platform) }}</span>
                    </button>
                  } @empty {
                    <div class="inline-state">No accounts match “{{ accountSearch() }}”.</div>
                  }
                </div>
              }
            </section>

            <!-- ------------------------------------------------------- media -->
            <section class="dsection">
              <div class="dsection-head"><h3>Media</h3></div>

              @if (file(); as f) {
                <div class="media-picked">
                  <div class="media-picked-thumb">
                    @if (isVideo()) { <video [src]="preview()" muted></video> }
                    @else { <img [src]="preview()" [alt]="f.name"> }
                  </div>
                  <div class="media-picked-meta">
                    <strong>{{ f.name }}</strong>
                    <span class="muted">{{ size(f) }}</span>
                  </div>
                  <button class="icon-btn sm" type="button" (click)="removeFile()" title="Remove" aria-label="Remove file">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
                  </button>
                </div>
              } @else {
                <div class="dropzone" [class.over]="dragOver()"
                     (dragover)="onDragOver($event)" (dragleave)="dragOver.set(false)" (drop)="onDrop($event)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3"/></svg>
                  <strong>Drop a JPEG or MP4 here</strong>
                  <span class="muted">
                    or
                    <button class="linklike" type="button" (click)="fileInput.click()">browse your files</button>
                  </span>
                  <input #fileInput type="file" accept="image/jpeg,video/mp4" hidden
                         (change)="pick($any($event.target).files[0]); fileInput.value = ''">
                </div>
              }

              <div class="field">
                <label for="np-url">Or paste a public link</label>
                <input id="np-url" #url type="url" placeholder="A .jpg or .mp4 link" [value]="linkUrl()"
                       (input)="linkUrl.set(url.value); markDirty()">
              </div>

              @if (problem()) {
                <div class="alert alert-bad">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 16.5h.01"/></svg>
                  <span class="alert-body">{{ problem() }}</span>
                </div>
              }
            </section>

            <!-- ---------------------------------------------------- captions -->
            <section class="dsection">
              <div class="dsection-head">
                <h3>Captions</h3>
                @if (selectedPlatforms().length > 1) {
                  <span class="faint">editing one updates the others until you change them</span>
                }
              </div>

              @if (!selectedPlatforms().length) {
                <div class="inline-state muted">Select accounts above and a caption row appears for each platform.</div>
              }

              @for (p of selectedPlatforms(); track p) {
                <div class="cap-row" [class.over]="over(p)">
                  <div class="cap-head">
                    <sf-platform [platform]="p" [label]="platformLabel(p)"></sf-platform>
                    <span class="cap-name">{{ platformLabel(p) }}</span>
                    <span class="cap-count" [class.bad]="over(p)">
                      {{ captionFor(p).length | number }} / {{ limitFor(p) | number }}
                    </span>
                  </div>
                  <textarea rows="3" [value]="captionFor(p)" (input)="setCaption(p, $any($event.target).value)"
                            [placeholder]="placeholderFor(p)"></textarea>
                </div>
              }
            </section>

            <!-- ------------------------------------------------------- when -->
            <section class="dsection">
              <div class="dsection-head"><h3>When to post</h3></div>
              <div class="seg">
                <button type="button" [class.on]="when() === 'now'" (click)="setWhen('now')">Now</button>
                <button type="button" [class.on]="when() === 'schedule'" (click)="setWhen('schedule')">Schedule</button>
                <button type="button" [class.on]="when() === 'draft'" (click)="setWhen('draft')">Draft</button>
              </div>

              @if (when() === 'schedule') {
                <div class="field">
                  <label for="np-when">Publish at</label>
                  <input id="np-when" type="datetime-local" [value]="time()" [min]="minTime()" [max]="maxTime()"
                         (input)="setTime($any($event.target).value)">
                  <span class="field-hint" [class.bad]="!!timeError()">
                    {{ timeError() || 'Your local time, up to 6 days ahead.' }}
                  </span>
                </div>
              } @else if (when() === 'draft') {
                <span class="field-hint">Saved to your Posts. Nothing is sent to any platform.</span>
              }
            </section>

            <!-- ----------------------------------------------------- status -->
            @if (step()) {
              <div class="card dstatus">
                <div class="card-head">
                  <strong>{{ step() }}</strong>
                  @if (busy()) { <span class="muted">{{ elapsed() }}s</span> }
                </div>
                @if (busy()) {
                  @if (percent() !== null) { <progress max="100" [value]="percent()"></progress> }
                  @else { <progress></progress> }
                }
                @for (line of lines(); track $index) { <p class="dstatus-line">{{ line }}</p> }
                <div class="dstatus-foot">
                  @if (cancel) {
                    <button class="plain xs" type="button" (click)="cancel()">Cancel upload</button>
                  }
                  <button class="linklike" type="button" (click)="goHistory()">View posts →</button>
                </div>
              </div>
            }
          </div>

          <!-- ------------------------------------------------------ previews -->
          <div class="drawer-previews">
            @if (!selectedPlatforms().length) {
              <div class="preview-placeholder">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>
                <strong>Select accounts to see previews</strong>
                <span class="muted">Your post appears here exactly as each platform will show it.</span>
              </div>
            } @else {
              @for (p of selectedPlatforms(); track p) {
                <div class="preview-frame">
                  <div class="preview-label">
                    <sf-platform [platform]="p" [label]="platformLabel(p)"></sf-platform>
                    {{ platformLabel(p) }}
                  </div>

                  @switch (p) {
                    @case ('youtube') {
                      <div class="pv pv-yt">
                        <div class="pv-media wide">
                          @if (preview(); as src) {
                            @if (isVideo()) { <video [src]="src" muted controls></video> }
                            @else {
                              <img [src]="src" alt="">
                              <span class="pv-play"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M9 6.5l9 5.5-9 5.5z"/></svg></span>
                            }
                          } @else {
                            <span class="pv-noop">Your video appears here</span>
                          }
                        </div>
                        <div class="pv-body">
                          <strong>{{ ytTitle() }}</strong>
                          <span class="muted">{{ previewAccount(p)?.displayName }} · YouTube</span>
                        </div>
                      </div>
                    }
                    @case ('facebook') {
                      <div class="pv pv-fb">
                        <div class="pv-head">
                          <sf-avatar [src]="previewAccount(p)?.pictureUrl" [name]="previewAccount(p)?.displayName ?? ''"
                                    [size]="36" [badge]="p"></sf-avatar>
                          <div class="pv-who">
                            <strong>{{ previewAccount(p)?.displayName }}</strong>
                            <span class="muted">Now · 🌐</span>
                          </div>
                        </div>
                        <div class="pv-text">{{ captionFor(p) || 'Your caption appears here' }}</div>
                        <div class="pv-media">
                          @if (preview(); as src) {
                            @if (isVideo()) { <video [src]="src" muted controls></video> }
                            @else { <img [src]="src" alt=""> }
                          } @else {
                            <span class="pv-noop">Your photo appears here</span>
                          }
                        </div>
                      </div>
                    }
                    @default {
                      <div class="pv pv-ig">
                        <div class="pv-head">
                          <sf-avatar [src]="previewAccount(p)?.pictureUrl" [name]="previewAccount(p)?.displayName ?? ''"
                                    [size]="30" [badge]="p"></sf-avatar>
                          <strong class="pv-handle">{{ previewAccount(p)?.username || previewAccount(p)?.displayName }}</strong>
                          <span class="pv-more" aria-hidden="true">
                            <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>
                          </span>
                        </div>
                        <div class="pv-media square">
                          @if (preview(); as src) {
                            @if (isVideo()) { <video [src]="src" muted controls></video> }
                            @else { <img [src]="src" alt=""> }
                          } @else {
                            <span class="pv-noop">Your photo appears here</span>
                          }
                        </div>
                        <div class="pv-text"><strong>{{ previewAccount(p)?.username || previewAccount(p)?.displayName }}</strong> {{ captionFor(p) || 'Your caption appears here' }}</div>
                        <div class="pv-meta">Now</div>
                      </div>
                    }
                  }
                </div>
              }
            }
          </div>
        </div>
      </div>

      <footer class="drawer-foot">
        <span class="foot-note">
          @if (formError()) { <span class="foot-error">{{ formError() }}</span> }
          @else { <span class="faint">{{ selected().length ? selected().length + ' account(s) selected' : 'Pick at least one account' }}</span> }
        </span>
        <button class="plain" type="button" (click)="requestClose()">Cancel</button>
        <button class="accent" type="button" [disabled]="!canPublish()" (click)="submit()">
          @if (busy()) { <span class="spinner"></span> }
          {{ busy() ? 'Working…' : actionLabel() }}
        </button>
      </footer>
    </aside>
  `
})
export class NewPost implements OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);

  accounts = signal<Account[]>([]);
  accountsLoading = signal(true);
  accountsError = signal(false);
  accountSearch = signal('');
  selected = signal<string[]>([]);

  file = signal<File | undefined>(undefined);
  preview = signal('');
  isVideo = signal(false);
  problem = signal('');
  linkUrl = signal('');
  dragOver = signal(false);

  captions = signal<Record<string, string>>({});
  private touched = new Set<string>();

  when = signal<'now' | 'schedule' | 'draft'>('now');
  time = signal('');

  step = signal('');
  lines = signal<string[]>([]);
  percent = signal<number | null>(null);
  elapsed = signal(0);
  busy = signal(false);
  cancel: (() => void) | null = null;

  maxVideoMb = signal(5120);
  maxImageMb = signal(20);

  selectedAccounts = computed(() => this.accounts().filter(a => this.selected().includes(a.accountId)));
  selectedPlatforms = computed(() => [...new Set(this.selectedAccounts().map(a => platformKey(a.platform)))]);

  visibleAccounts = computed(() => {
    const q = this.accountSearch().trim().toLowerCase();
    if (!q) return this.accounts();
    return this.accounts().filter(a =>
      `${a.displayName} ${a.username ?? ''} ${a.platform}`.toLowerCase().includes(q));
  });

  minTime = () => toLocalInput(new Date(Date.now() + 60_000));
  maxTime = () => toLocalInput(new Date(Date.now() + 6 * 86_400_000));

  timeError = () => {
    if (this.when() !== 'schedule' || !this.time()) return '';
    const at = new Date(this.time()).getTime();
    if (Number.isNaN(at)) return 'Pick a valid time.';
    if (at < Date.now() + 50_000) return 'Pick a time at least a minute from now.';
    if (at > Date.now() + 6 * 86_400_000) return 'Scheduled posts can be at most 6 days ahead.';
    return '';
  };

  formError = () => {
    if (this.accountsError()) return 'Accounts failed to load.';
    if (!this.selected().length) return '';
    if (this.problem()) return this.problem();
    if (this.when() === 'schedule' && this.timeError()) return this.timeError();
    return '';
  };

  canPublish = () =>
    !this.busy() && this.selected().length > 0 && !this.accountsError()
    && !this.problem() && (this.when() !== 'schedule' || !this.timeError());

  actionLabel = () => {
    if (this.when() === 'draft') return 'Save draft';
    if (this.when() === 'schedule') return 'Schedule post';
    return `Post now to ${this.selected().length} account${this.selected().length === 1 ? '' : 's'}`;
  };

  platformLabel = platformLabel;

  constructor() {
    this.loadAccounts();
    this.http.get<{ maxImageMb: number; maxVideoMb: number }>('/api/media/config').subscribe({
      next: c => { this.maxVideoMb.set(c.maxVideoMb); this.maxImageMb.set(c.maxImageMb); }
    });
  }

  loadAccounts() {
    this.accountsLoading.set(true);
    this.accountsError.set(false);
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => { this.accounts.set(list); this.accountsLoading.set(false); },
      error: () => { this.accountsError.set(true); this.accountsLoading.set(false); }
    });
  }

  /* ------------------------------------------------------------- selection */

  toggle(id: string) {
    this.selected.update(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
    this.markDirty();
  }

  resetAccounts() {
    this.selected.set([]);
    this.markDirty();
  }

  /* --------------------------------------------------------------- captions */

  captionFor(platform: string) { return this.captions()[platform] ?? ''; }
  limitFor(platform: string) { return charLimit(platform); }
  over(platform: string) { return this.captionFor(platform).length > this.limitFor(platform); }

  placeholderFor(platform: string) {
    const name = platformLabel(platform);
    return name === 'YouTube'
      ? 'Description — the first line becomes the title…'
      : `Write your ${name} caption…`;
  }

  setCaption(platform: string, value: string) {
    this.captions.update(all => {
      const next: Record<string, string> = { ...all, [platform]: value };
      // one caption until you customize: untouched rows follow the row being typed in
      for (const p of this.selectedPlatforms()) {
        if (p !== platform && !this.touched.has(p) && (next[p] ?? '') === '') next[p] = value;
      }
      return next;
    });
    this.touched.add(platform);
    this.markDirty();
  }

  /* ------------------------------------------------------------------ media */

  fmtMb(mb: number) { return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`; }
  size(f: File) { return (f.size / MB) >= 1024 ? this.fmtMb(f.size / MB) : (f.size / MB).toFixed(1) + ' MB'; }

  pick(f?: File) {
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.preview.set(f ? URL.createObjectURL(f) : '');
    this.isVideo.set(f?.type === 'video/mp4');
    this.file.set(f);
    this.checkFile();
    this.markDirty();
  }

  removeFile() {
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.preview.set('');
    this.isVideo.set(false);
    this.file.set(undefined);
    this.problem.set('');
    this.markDirty();
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    this.dragOver.set(true);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragOver.set(false);
    const f = event.dataTransfer?.files?.[0];
    if (f) this.pick(f);
  }

  // refuse a bad file before any upload starts
  private checkFile() {
    const f = this.file();
    this.problem.set('');
    if (!f) return;
    const video = f.type === 'video/mp4';
    const max = video ? this.maxVideoMb() : this.maxImageMb();
    if (!video && f.type !== 'image/jpeg') return this.problem.set('Choose a JPEG or MP4 file.');
    if (f.size > max * MB) return this.problem.set(`This file is ${this.size(f)}. The limit is ${this.fmtMb(max)}.`);
  }

  /* ------------------------------------------------------------ when to post */

  setWhen(value: 'now' | 'schedule' | 'draft') { this.when.set(value); this.markDirty(); }
  setTime(value: string) { this.time.set(value); this.markDirty(); }

  /* ---------------------------------------------------------------- closing */

  markDirty() { drawerDirty.set(true); }

  warn(event: any) {
    if (drawerDirty() && !this.busy()) event.preventDefault();
  }

  onKey(event: any) {
    if (event?.key === 'Escape') {
      // the drawer owns Esc while it is open, so the shell never closes it behind our back
      event.stopPropagation();
      this.requestClose();
    }
  }

  requestClose() {
    if (this.busy()) return; // an upload in flight must finish or be cancelled first
    if (drawerDirty() && !confirm('Discard this post? Your changes will be lost.')) return;
    drawerDirty.set(false);
    this.router.navigate([{ outlets: { drawer: null } }]);
  }

  goHistory() {
    if (this.busy()) return;
    drawerDirty.set(false);
    this.router.navigateByUrl('/history');
  }

  /* -------------------------------------------------------------- publishing */

  ytTitle() {
    const line = this.captionFor('youtube').split('\n').find(l => l.trim()) ?? '';
    return line.trim().slice(0, 100) || 'Your video title';
  }

  previewAccount(platform: string) {
    return this.selectedAccounts().find(a => platformKey(a.platform) === platform);
  }

  async submit() {
    const url = this.linkUrl().trim();
    this.busy.set(true);
    this.lines.set([]);
    this.elapsed.set(0);
    const clock = setInterval(() => this.elapsed.update(s => s + 1), 1000);
    try {
      const file = this.file();
      let mediaIds: string[] = [];
      if (file) {
        this.step.set('Checking your login…');
        await firstValueFrom(this.http.post('/api/auth/refresh', {}).pipe(timeout(15_000)));
        mediaIds = [await this.upload(file)];
      }
      this.step.set(this.when() === 'draft' ? 'Saving your draft…' : 'Sending your post…');

      const captions: Record<string, string> = {};
      for (const p of this.selectedPlatforms()) captions[p] = this.captionFor(p);

      const { jobId, status } = await firstValueFrom(
        this.http.post<{ jobId: string; status: string }>('/api/posts', {
          content: null,
          captions,
          story: false,
          mediaIds,
          mediaUrls: url && !file ? [url] : [],
          publishAt: this.when() === 'schedule' ? new Date(this.time()).toISOString() : null,
          draft: this.when() === 'draft',
          platforms: this.selected().map(accountId => ({ accountId }))
        }).pipe(timeout(30_000)));

      if (status === 'Draft') {
        drawerDirty.set(false);
        this.step.set('Draft saved.');
        this.goHistory();
      } else if (status === 'Scheduled') {
        drawerDirty.set(false);
        this.step.set('Scheduled.');
        this.goHistory();
      } else {
        // accepted for publishing — nothing left to lose, so no discard warning from here
        drawerDirty.set(false);
        await this.watch(jobId);
      }
    } catch (e: any) {
      this.step.set(this.when() === 'draft' ? 'Draft not saved' : 'Not published');
      this.lines.set([this.explain(e)]);
    }
    clearInterval(clock);
    this.percent.set(null);
    this.busy.set(false);
  }

  private explain(e: any) {
    const code = e.error?.error;
    const codes: Record<string, string> = {
      EMPTY_POST: 'Add a caption or a media file first.',
      VIDEO_TOO_LARGE: 'Video is larger than 5 GB.',
      UPLOAD_PLAN_LIMIT: `Your plan allows uploads up to ${this.fmtMb(this.maxVideoMb())}.`,
      STORAGE_QUOTA_EXCEEDED: 'Your storage quota is full. Delete old uploads or upgrade.',
      POST_QUOTA_EXCEEDED: 'Monthly post limit reached for your plan.',
      SCHEDULE_LIMIT_REACHED: 'Scheduled post limit reached for your plan.',
      SCHEDULE_MAX_6_DAYS: 'Scheduled posts can be at most 6 days ahead.',
      PLATFORMS_REQUIRED: 'Select at least one account.',
      TENANT_INACTIVE: 'Your account is inactive.'
    };
    if (code) return codes[code] ?? code;
    if (e.name === 'TimeoutError') return 'Upload timed out. Check your connection and try again.';
    if (e.status === 0 || e.status >= 500) return 'Cannot reach the server.';
    if (e.status === 400 || e.status === 413) return 'The server refused this file. It may be too large.';
    if (e.status === 401) return 'Please sign in again.';
    return e.message ?? 'Something went wrong.';
  }

  // gives up if nothing moves: 2 min while sending, 45 min while the server saves to Drive
  private upload(file: File) {
    const form = new FormData();
    form.append('file', file);
    this.step.set('Uploading your file…');
    this.percent.set(0);
    return new Promise<string>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      let request: Subscription | undefined;
      const stop = (error?: unknown) => {
        clearTimeout(timer);
        this.cancel = null;
        if (error) { request?.unsubscribe(); reject(error); }
      };
      const wait = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => stop({ name: 'TimeoutError' }), ms);
      };
      this.cancel = () => stop({ message: 'Upload cancelled.' });
      wait(120_000);
      request = this.http.post<{ mediaId: string }>('/api/media', form,
        { reportProgress: true, observe: 'events' }).subscribe({
        next: e => {
          if (e.type === HttpEventType.UploadProgress && e.total) {
            const done = e.loaded >= e.total;
            this.percent.set(done ? null : Math.round(100 * e.loaded / e.total));
            if (done) this.step.set('Saving to Drive…');
            wait(done ? 2_700_000 : 120_000);
          } else if (e.type === HttpEventType.Response) {
            stop();
            resolve(e.body!.mediaId);
          }
        },
        error: stop
      });
    });
  }

  private async watch(jobId: string) {
    this.percent.set(null);
    let misses = 0;
    for (let i = 0; i < 1200; i++) {
      try {
        const job = await firstValueFrom(this.http.get<{
          status: string; stage?: string; results: { platform?: string; success: boolean; error?: string }[]
        }>(`/api/posts/${jobId}`).pipe(timeout(10_000)));
        misses = 0;
        this.lines.set(job.results.map(x => `${x.platform ?? 'Post'}: ${x.success ? 'posted' : x.error}`));
        if (job.status !== 'Queued' && job.status !== 'Running') return this.step.set(`Finished: ${job.status}`);
        this.step.set(job.stage ?? 'Waiting to start…');
      } catch (e) {
        if (++misses === 5) throw e;
      }
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    this.step.set('Still working. Check Posts before trying again.');
  }

  ngOnDestroy() {
    // nothing left to lose once the composer is gone, so the next open starts clean
    drawerDirty.set(false);
  }
}

/** converts a Date to the value a datetime-local input expects, in local time */
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
