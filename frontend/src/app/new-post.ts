import { Component, inject, signal } from '@angular/core';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Subscription, firstValueFrom, timeout } from 'rxjs';
import { Account } from './accounts';

const MB = 1024 * 1024;

@Component({
  selector: 'app-new-post',
  imports: [RouterLink],
  host: { '(window:beforeunload)': 'warn($event)' },
  template: `
    <div class="card">
      <h2>Create post</h2>
      @for (a of accounts(); track a.accountId) {
        <label class="check"><input type="checkbox" (change)="toggle(a.accountId)">
          {{ a.platform }}: {{ a.displayName }}</label>
      } @empty { <p>Connect an account first.</p> }
      <label class="check"><input type="checkbox" (change)="story.set($any($event.target).checked); check()">
        Post as a story (no caption)</label>
      <textarea #text rows="4" placeholder="Caption"></textarea>
      <input type="file" accept="image/jpeg,video/mp4" (change)="pick($any($event.target).files[0])">
      @if (file(); as f) { <p class="muted">{{ f.name }} · {{ size(f) }}</p> }
      @if (problem()) { <p><span class="badge bad">{{ problem() }}</span></p> }
      <input #url type="url" placeholder="Or a public .jpg, .mp4 or Google Drive link">
      <label>Schedule (optional, up to 6 days)<input #when type="datetime-local"></label>
      <p class="muted">JPEG up to 4 MB. MP4 up to 300 MB, or 100 MB and 60 seconds for stories.</p>
      <button [disabled]="busy() || !selected().length || !!problem()"
        (click)="publish(text.value, url.value, when.value)">
        {{ busy() ? 'Working…' : when.value ? 'Schedule' : 'Publish' }}</button>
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
  cancel: (() => void) | null = null;

  constructor() {
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => this.accounts.set(list),
      error: () => this.step.set('Could not load accounts. Is the backend running?')
    });
  }

  toggle(id: string) {
    this.selected.update(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  }

  size(f: File) { return (f.size / MB).toFixed(1) + ' MB'; }

  pick(f?: File) { this.file.set(f); this.check(); }

  // refuse a bad file before any upload starts
  check() {
    const f = this.file();
    this.problem.set('');
    if (!f) return;
    const video = f.type === 'video/mp4';
    const max = !video ? 4 : this.story() ? 100 : 300;
    if (!video && f.type !== 'image/jpeg') return this.problem.set('Choose a JPEG or MP4 file.');
    if (f.size > max * MB) return this.problem.set(`This file is ${this.size(f)}. The limit is ${max} MB.`);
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
    if (e.error?.error) return e.error.error;
    if (e.name === 'TimeoutError') return 'The server stopped responding. Check that it is running, then try again.';
    if (e.status === 0 || e.status >= 500) return 'Cannot reach the server.';
    if (e.status === 400 || e.status === 413) return 'The server refused this file. It may be too large.';
    if (e.status === 401) return 'Please sign in again.';
    return e.message ?? 'Something went wrong.';
  }

  // gives up if nothing moves: 60 s while sending, 15 min while the server saves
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
      wait(60_000);
      request = this.http.post<{ mediaId: string }>('/api/media', form,
        { reportProgress: true, observe: 'events' }).subscribe({
        next: e => {
          if (e.type === HttpEventType.UploadProgress && e.total) {
            const done = e.loaded >= e.total;
            this.percent.set(done ? null : Math.round(100 * e.loaded / e.total));
            if (done) this.step.set('Saving to Drive…');
            wait(done ? 900_000 : 60_000);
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
    for (let i = 0; i < 600; i++) {
      try {
        const job = await firstValueFrom(this.http.get<{
          status: string; results: { platform?: string; success: boolean; error?: string }[]
        }>(`/api/posts/${jobId}`).pipe(timeout(10_000)));
        misses = 0;
        this.lines.set(job.results.map(x => `${x.platform ?? 'Post'}: ${x.success ? 'posted' : x.error}`));
        if (job.status !== 'Queued' && job.status !== 'Running') return this.step.set(`Finished: ${job.status}`);
        this.step.set('Publishing… videos can take several minutes.');
      } catch (e) {
        if (++misses === 5) throw e;
      }
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    this.step.set('Still working. Check Posts before trying again.');
  }
}
