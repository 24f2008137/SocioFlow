import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Subscription, firstValueFrom, timeout } from 'rxjs';
import { Account } from './accounts';

const MB = 1024 * 1024;

@Component({
  selector: 'app-new-post',
  imports: [RouterLink],
  host: { '(window:beforeunload)': 'warn($event)' },
  encapsulation: ViewEncapsulation.None,
  styles: `
    main:has(app-new-post) { max-width: 1150px; }
    .composer { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 1rem; align-items: start; }
    .chips { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: 1rem; }
    .chips button { background: #fff; color: #18181b; border: 1px solid #e4e4e7; }
    .chips button.on { border-color: #18181b; background: #18181b; color: #fff; }
    .phone { border: 1px solid #e4e4e7; border-radius: 14px; overflow: hidden; background: #fff; }
    .phone header { background: none; color: inherit; padding: .7rem .9rem; justify-content: flex-start; font-weight: 600; }
    .media { display: grid; place-items: center; min-height: 220px; background: #f4f4f5; position: relative; overflow: hidden; }
    .media img, .media video { width: 100%; max-height: 420px; object-fit: contain; position: relative; }
    .media.story { aspect-ratio: 9 / 16; }
    .media.story img, .media.story video { height: 100%; max-height: none; }
    .media .blur { position: absolute; inset: 0; background-size: cover; background-position: center; filter: blur(18px); }
    .phone.yt { margin-top: 1rem; }
    .media.wide { aspect-ratio: 16 / 9; min-height: 0; background: #000; }
    .media.wide video { height: 100%; }
    .caption { padding: .7rem .9rem; white-space: pre-wrap; overflow-wrap: anywhere; }
    @media (max-width: 1000px) { .composer { grid-template-columns: 1fr; } }
  `,
  template: `
    <h2>Create post</h2>
    <div class="composer">
      <div>
        <div class="card">
          <strong>Accounts</strong>
          <div class="chips">
            @for (a of accounts(); track a.accountId) {
              <button type="button" [class.on]="selected().includes(a.accountId)" (click)="toggle(a.accountId)">
                {{ a.platform }} · {{ a.displayName }}</button>
            } @empty { <span class="muted">Connect an account first.</span> }
          </div>
          <strong>Post type</strong>
          <div class="chips">
            <button type="button" [class.on]="!story()" (click)="story.set(false); check()">Feed / Reel</button>
            <button type="button" [class.on]="story()" (click)="story.set(true); check()">Story</button>
          </div>
          <strong>Content</strong>
          <input type="file" accept="image/jpeg,video/mp4" (change)="pick($any($event.target).files[0])">
          @if (file(); as f) { <p class="muted">{{ f.name }} · {{ size(f) }}</p> }
          @if (problem()) { <p><span class="badge bad">{{ problem() }}</span></p> }
          <input #url type="url" placeholder="Or a public .jpg, .mp4 or Google Drive link">
          <textarea #text rows="5" maxlength="2200" [disabled]="story()" placeholder="Write your post…"
            (input)="caption.set(text.value)"></textarea>
          <div class="muted">{{ caption().length }}/2,200 · JPEG up to {{ maxImageMb() }} MB, MP4 up to {{ fmtMb(maxVideoMb()) }}</div>
        </div>
        @if (youtube()) {
          <div class="card">
            <strong>YouTube</strong>
            <input maxlength="100" placeholder="Title (first caption line if empty)"
              (input)="title.set($any($event.target).value)">
            <strong>Visibility</strong>
            <div class="chips">
              @for (v of ['public', 'unlisted', 'private']; track v) {
                <button type="button" [class.on]="privacy() === v" (click)="privacy.set(v)">{{ v }}</button>
              }
            </div>
            <label class="check"><input type="checkbox" (change)="kids.set($any($event.target).checked)">
              This video is made for kids</label>
            @if (story() || (file() && !isVideo())) {
              <p><span class="badge bad">YouTube takes videos only, not stories or photos.</span></p>
            }
          </div>
        }
        <div class="card">
          <strong>When to post</strong>
          <div class="chips">
            <button type="button" [class.on]="!later()" (click)="later.set(false)">Now</button>
            <button type="button" [class.on]="later()" (click)="later.set(true)">Schedule</button>
          </div>
          <input #when type="datetime-local" [hidden]="!later()" (input)="time.set(when.value)">
          <button [disabled]="busy() || !selected().length || !!problem() || (later() && !time())"
            (click)="publish(story() ? '' : text.value, url.value, later() ? time() : '')">
            {{ busy() ? 'Working…' : (later() ? 'Schedule for ' : 'Post now to ') + selected().length + ' account(s)' }}</button>
        </div>
        @if (step()) {
          <div class="card">
            <p><strong>{{ step() }}</strong></p>
            @if (busy()) {
              @if (percent() !== null) { <progress max="100" [value]="percent()"></progress> }
              @else { <progress></progress> }
              <p class="muted">{{ elapsed() }} seconds</p>
            }
            @for (line of lines(); track $index) { <p>{{ line }}</p> }
            @if (cancel) { <button class="plain" (click)="cancel()">Cancel upload</button> }
            <a routerLink="/history">View posts</a>
          </div>
        }
      </div>
      <div>
      <div class="phone">
        <header>Preview · {{ story() ? 'Story' : 'Feed' }}</header>
        <div class="media" [class.story]="story()">
          @if (preview(); as src) {
            @if (isVideo()) { <video [src]="src" controls muted></video> }
            @else {
              @if (story()) { <div class="blur" [style.background-image]="'url(' + src + ')'"></div> }
              <img [src]="src" alt="Selected media">
            }
          } @else { <span class="muted">Choose a file to see it here</span> }
        </div>
        @if (!story()) { <div class="caption">{{ caption() || 'Your caption appears here' }}</div> }
      </div>
      @if (youtube()) {
        <div class="phone yt">
          <header>Preview · YouTube</header>
          <div class="media wide">
            @if (preview() && isVideo()) { <video [src]="preview()" controls muted></video> }
            @else { <span class="muted">Choose a video</span> }
          </div>
          <div class="caption"><strong>{{ title() || caption().split('\n')[0] || 'New video' }}</strong>
            <div class="muted">{{ privacy() }}</div></div>
        </div>
      }
      </div>
    </div>
  `
})
export class NewPost {
  private http = inject(HttpClient);
  accounts = signal<Account[]>([]);
  selected = signal<string[]>([]);
  file = signal<File | undefined>(undefined);
  story = signal(false);
  problem = signal('');
  step = signal('');
  lines = signal<string[]>([]);
  percent = signal<number | null>(null);
  elapsed = signal(0);
  busy = signal(false);
  title = signal('');
  privacy = signal('public');
  kids = signal(false);
  youtube = computed(() => this.accounts().some(a => a.platform === 'YouTube' && this.selected().includes(a.accountId)));
  caption = signal('');
  later = signal(false);
  time = signal('');
  preview = signal('');
  isVideo = signal(false);
  cancel: (() => void) | null = null;
  maxVideoMb = signal(5120);
  maxImageMb = signal(20);

  constructor() {
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => this.accounts.set(list),
      error: () => this.step.set('Could not load accounts. Is the backend running?')
    });
    this.http.get<{ maxImageMb: number; maxVideoMb: number }>('/api/media/config').subscribe({
      next: c => { this.maxVideoMb.set(c.maxVideoMb); this.maxImageMb.set(c.maxImageMb); }
    });
  }

  toggle(id: string) {
    this.selected.update(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  }

  fmtMb(mb: number) { return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`; }
  size(f: File) { return (f.size / MB) >= 1024 ? this.fmtMb(f.size / MB) : (f.size / MB).toFixed(1) + ' MB'; }

  pick(f?: File) {
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.preview.set(f ? URL.createObjectURL(f) : '');
    this.isVideo.set(f?.type === 'video/mp4');
    this.file.set(f);
    this.check();
  }

  // refuse a bad file before any upload starts
  check() {
    const f = this.file();
    this.problem.set('');
    if (!f) return;
    const video = f.type === 'video/mp4';
    const max = video ? this.maxVideoMb() : this.maxImageMb();
    if (!video && f.type !== 'image/jpeg') return this.problem.set('Choose a JPEG or MP4 file.');
    if (f.size > max * MB) return this.problem.set(`This file is ${this.size(f)}. The limit is ${this.fmtMb(max)}.`);
    if (!video || !this.story()) return;
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      if (this.file() === f && this.story() && probe.duration > 60)
        this.problem.set('Story videos must be 60 seconds or shorter.');
      URL.revokeObjectURL(probe.src);
    };
    probe.src = URL.createObjectURL(f);
  }

  warn(event: Event) {
    if (this.cancel) event.preventDefault();
  }

  async publish(content: string, url: string, when: string) {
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
      this.step.set('Sending your post…');
      const { jobId, status } = await firstValueFrom(
        this.http.post<{ jobId: string; status: string }>('/api/posts', {
          content, story: this.story(), mediaIds,
          title: this.title(), privacy: this.privacy(), madeForKids: this.kids(),
          mediaUrls: url && !file ? [url] : [],
          publishAt: when ? new Date(when).toISOString() : null,
          platforms: this.selected().map(accountId => ({ accountId }))
        }).pipe(timeout(30_000)));
      if (status === 'Scheduled') this.step.set('Scheduled.');
      else await this.watch(jobId);
    } catch (e: any) {
      this.step.set('Not published');
      this.lines.set([this.explain(e)]);
    }
    clearInterval(clock);
    this.percent.set(null);
    this.busy.set(false);
  }

  private explain(e: any) {
    const code = e.error?.error;
    const codes: Record<string, string> = {
      VIDEO_TOO_LARGE: 'Video is larger than 5 GB.',
      UPLOAD_PLAN_LIMIT: `Your plan allows uploads up to ${this.fmtMb(this.maxVideoMb())}.`,
      STORAGE_QUOTA_EXCEEDED: 'Your storage quota is full. Delete old uploads or upgrade.',
      POST_QUOTA_EXCEEDED: 'Monthly post limit reached for your plan.',
      SCHEDULE_LIMIT_REACHED: 'Scheduled post limit reached for your plan.',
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
}