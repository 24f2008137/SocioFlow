import { Component, OnDestroy, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';

interface Job {
  jobId: string;
  status: string;
  createdAt: string;
  publishAt?: string;
  results: { platform?: string; success: boolean; error?: string }[];
}

@Component({
  selector: 'app-history',
  imports: [DatePipe],
  template: `
    <h2>Post history</h2>
    @for (job of jobs(); track job.jobId) {
      <div class="card">
        <div class="row">
          <span>{{ (job.publishAt ?? job.createdAt) | date: 'd MMM, h:mm a' }}</span>
          <span class="badge {{ job.status }}">{{ job.status }}</span>
        </div>
        @for (r of job.results; track $index) {
          <p>{{ r.platform ?? 'Post' }}:
            <span class="badge" [class.ok]="r.success" [class.bad]="!r.success">{{ r.success ? 'Posted' : 'Failed' }}</span>
            <span class="muted">{{ r.error }}</span></p>
        }
        @if (['Failed', 'Partial', 'Interrupted'].includes(job.status)) {
          <button (click)="retry(job)">Retry failed</button>
        }
        @if (job.status === 'Scheduled') { <button class="plain" (click)="cancel(job)">Cancel</button> }
      </div>
    } @empty { <div class="card">{{ message() }}</div> }
  `
})
export class History implements OnDestroy {
  private http = inject(HttpClient);
  jobs = signal<Job[]>([]);
  message = signal('Loading…');
  private timer = setInterval(() => {
    if (this.jobs().some(j => j.status === 'Queued' || j.status === 'Running' || j.status === 'Scheduled')) this.load();
  }, 3000);

  constructor() { this.load(); }

  load() {
    this.http.get<Job[]>('/api/posts').subscribe({
      next: list => { this.jobs.set(list); this.message.set('No posts yet.'); },
      error: () => this.message.set('Could not load history.')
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
