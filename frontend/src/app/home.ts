import { Component, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { Avatar, PlatformIcon } from './platform';

interface Account {
  accountId: string;
  platform: string;
  displayName: string;
  username?: string | null;
  pictureUrl?: string | null;
  status: string;
}

interface Post {
  jobId: string;
  status: string;
  caption?: string | null;
  createdAt: string;
}

@Component({
  selector: 'app-home',
  imports: [RouterLink, Avatar, PlatformIcon],
  template: `
    <div class="setup-head">
      <div class="page-eyebrow">Welcome</div>
      <h1>Set up Publishr</h1>
      <p>Connect an account and start publishing.</p>
    </div>

    <div class="setup-card">
      <div class="setup-art" aria-hidden="true">
        <span class="art-chip chip-left"><sf-platform platform="instagram"></sf-platform> Posts</span>
        <span class="art-chip chip-top"><sf-platform platform="facebook"></sf-platform> Pages</span>
        <span class="art-chip chip-right"><sf-platform platform="youtube"></sf-platform> Shorts</span>
        <span class="art-core">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 12l8-7 8 7-8 7-8-7z"/><circle cx="12" cy="12" r="2.5"/>
          </svg>
        </span>
        <span class="art-orbit"></span>
      </div>

      <ol class="steps">
        <li [class.done]="hasAccounts()">
          <span class="step-dot">
            @if (hasAccounts()) {
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            }
          </span>
          <div class="step-body">
            <div class="step-title">Connect your first account</div>

            @if (loadingAccounts()) {
              <div class="step-line"><span class="skeleton skeleton-line w-50" style="margin:0"></span></div>
            } @else if (accounts().length) {
              <div class="connected-strip">
                @for (a of accounts().slice(0, 6); track a.accountId) {
                  <span class="connected-chip" [class.bad]="a.status !== 'Healthy'">
                    <sf-avatar [src]="a.pictureUrl" [name]="a.displayName" [size]="26" [badge]="a.platform"></sf-avatar>
                    <span class="connected-name">{{ a.displayName }}</span>
                    @if (a.status !== 'Healthy') { <span class="chip-flag">Needs reconnecting</span> }
                  </span>
                }
                @if (accounts().length > 6) { <span class="faint">+{{ accounts().length - 6 }} more</span> }
              </div>
              <div class="step-meta">
                {{ accounts().length }} account{{ accounts().length === 1 ? '' : 's' }} connected
                <a routerLink="/accounts">Manage connections →</a>
              </div>
            } @else {
              <div class="step-line muted">Facebook, Instagram and YouTube pages, profiles and channels.</div>
              <div class="step-actions">
                <a class="button sm" routerLink="/accounts">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
                  Connect an account
                </a>
              </div>
            }
          </div>
        </li>

        <li [class.done]="hasPosts()" [class.locked]="!hasAccounts()">
          <span class="step-dot">
            @if (hasPosts()) {
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            }
          </span>
          <div class="step-body">
            <div class="step-title">Create your first post</div>

            @if (loadingPosts()) {
              <div class="step-line"><span class="skeleton skeleton-line w-50" style="margin:0"></span></div>
            } @else if (hasPosts()) {
              <div class="step-line muted">
                “{{ latest()!.caption?.trim() || 'Media-only post' }}”
              </div>
              <div class="step-meta">
                Latest: {{ latest()!.status }}
                <a routerLink="/history">View all posts →</a>
              </div>
            } @else if (!hasAccounts()) {
              <div class="step-line muted">Finish the step above and you can publish right away.</div>
            } @else {
              <div class="step-line muted">Write a caption, drop in a photo or video, pick where it goes.</div>
              <div class="step-actions">
                <button class="button sm" (click)="createPost()">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.8 2.8 0 10-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>
                  Create a post
                </button>
              </div>
            }
          </div>
        </li>
      </ol>

      @if (hasAccounts() && hasPosts()) {
        <div class="setup-done">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
          You're all set — Publishr is publishing for you.
        </div>
      }
    </div>
  `
})
export class Home {
  private http = inject(HttpClient);
  private router = inject(Router);

  accounts = signal<Account[]>([]);
  posts = signal<Post[]>([]);
  loadingAccounts = signal(true);
  loadingPosts = signal(true);

  hasAccounts = computed(() => this.accounts().length > 0);
  hasPosts = computed(() => this.posts().length > 0);
  latest = computed<Post | undefined>(() => this.posts()[0]);

  constructor() {
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => { this.accounts.set(list); this.loadingAccounts.set(false); },
      error: () => this.loadingAccounts.set(false)
    });
    this.http.get<Post[]>('/api/posts').subscribe({
      next: list => { this.posts.set(list); this.loadingPosts.set(false); },
      error: () => this.loadingPosts.set(false)
    });
  }

  createPost() {
    this.router.navigate([{ outlets: { drawer: ['post'] } }]);
  }
}
