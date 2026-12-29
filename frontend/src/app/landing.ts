import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PlatformIcon } from './platform';

/** Public marketing page — shown at "/" to visitors who are not signed in. */
@Component({
  selector: 'app-landing',
  imports: [RouterLink, PlatformIcon],
  template: `
    <div class="landing">
      <header class="land-head">
        <a class="brand" routerLink="/">
          <span class="brand-mark">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 12l8-7 8 7-8 7-8-7z"/><circle cx="12" cy="12" r="2.5"/>
            </svg>
          </span>
          <span class="brand-text">Publishr<small>Publish beautifully</small></span>
        </a>
        <nav class="land-nav">
          <a routerLink="/docs">Docs</a>
          <a class="button plain sm" routerLink="/login">Sign in</a>
          <a class="button sm" routerLink="/signup">Get started</a>
        </nav>
      </header>

      <section class="land-hero">
        <span class="land-pill">One workspace for every social post</span>
        <h1>Write it once.<br>Publish it everywhere.</h1>
        <p class="land-sub">
          Publishr sends your posts to Instagram, Facebook and YouTube — with per-platform captions,
          scheduling, drafts, live previews and a full history of everything you publish.
        </p>
        <div class="land-cta">
          <a class="button lg" routerLink="/signup">Get started</a>
          <a class="button plain lg" routerLink="/login">Sign in</a>
        </div>
        <div class="land-platforms">
          @for (p of platforms; track p) {
            <span class="land-plat">
              <sf-platform [platform]="p"></sf-platform>
              {{ label(p) }}
            </span>
          }
        </div>
      </section>

      <section class="land-features">
        <h2>Everything you need to publish</h2>
        <div class="land-grid">
          @for (f of features; track f.title) {
            <article class="land-card">
              <span class="land-card-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                  @switch (f.icon) {
                    @case ('compose') { <path d="M4 20h4l10-10a2.8 2.8 0 10-4-4L4 16z"/><path d="M13.5 6.5l4 4"/> }
                    @case ('layers') { <path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/> }
                    @case ('eye') { <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/> }
                    @case ('clock') { <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/> }
                    @case ('grid') { <rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h5M8 17h4"/> }
                    @case ('key') { <circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2 2M14 9l2 2"/> }
                  }
                </svg>
              </span>
              <h3>{{ f.title }}</h3>
              <p>{{ f.text }}</p>
            </article>
          }
        </div>
      </section>

      <section class="land-bottom">
        <h2>Ready to start publishing?</h2>
        <div class="land-cta">
          <a class="button lg" routerLink="/signup">Create your workspace</a>
          <a class="button plain lg" routerLink="/login">I already have an account</a>
        </div>
      </section>

      <footer class="land-foot">
        <span>© 2026 Publishr</span>
        <span class="land-foot-links">
          <a routerLink="/docs">Docs</a>
          <a routerLink="/login">Sign in</a>
        </span>
      </footer>
    </div>
  `
})
export class Landing {
  // only platforms the backend can actually publish to
  readonly platforms = ['instagram', 'facebook', 'youtube'];

  readonly features = [
    { icon: 'compose', title: 'One composer, every platform',
      text: 'Pick your accounts, drop in media, and write a single caption that adapts to each platform — with live character counts.' },
    { icon: 'layers', title: 'Per-platform settings',
      text: 'Share as a Feed post, Story or Reel, a YouTube video or Short — each account keeps its own type and options.' },
    { icon: 'eye', title: 'Live previews',
      text: 'See exactly how the post will look on Instagram, Facebook and YouTube before it goes out.' },
    { icon: 'clock', title: 'Schedule, publish now, or draft',
      text: 'Queue posts for later, publish immediately, or save a draft and finish it another time.' },
    { icon: 'grid', title: 'Full post history',
      text: 'Every post with its status, media, account, creator and ID — search, filter, pin and retry in one grid.' },
    { icon: 'key', title: 'Built for developers',
      text: 'Publish from your own tools with API keys, and keep an eye on the API docs as they grow.' }
  ];

  label(platform: string): string {
    return platform.charAt(0).toUpperCase() + platform.slice(1);
  }
}
