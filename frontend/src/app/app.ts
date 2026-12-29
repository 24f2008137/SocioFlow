import { Component, HostListener, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CommandPalette } from './command-palette';
import { Avatar } from './platform';
import { drawerDirty } from './new-post';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CommandPalette, Avatar],
  templateUrl: './app.html'
})
export class App {
  private http = inject(HttpClient);
  router = inject(Router);

  menuOpen = signal(false);
  collapsed = signal(localStorage.getItem('socioflow:sidebar') === 'collapsed');
  paletteOpen = signal(false);
  feedbackOpen = signal(false);
  feedbackText = signal('');
  feedbackBusy = signal(false);
  feedbackSent = signal(false);
  me = signal<{ name?: string | null; email?: string | null } | null>(null);
  // true while a signed-out visitor is looking at the public page at "/"
  landing = signal(false);
  readonly kHint = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

  constructor() {
    // assume public until /me proves otherwise, so visitors never see the app shell first
    if (this.primaryUrl === '/') this.landing.set(true);
    if (!this.isAuth) this.loadMe();
    this.router.events.subscribe(() => {
      if (!this.isAuth) this.loadMe();
      if (this.primaryUrl !== '/') this.landing.set(false);
      this.menuOpen.set(false);
    });
  }

  get isAuth(): boolean {
    const url = this.router.url;
    return url.startsWith('/login') || url.startsWith('/signup') || url.startsWith('/verify-email');
  }

  // the drawer outlet is stripped away, so the title always describes the page behind it
  private get primaryUrl(): string {
    return (this.router.url.split('(')[0].split('?')[0] || '/').replace(/\/$/, '') || '/';
  }

  get pageTitle(): string {
    switch (this.primaryUrl) {
      case '/': return 'Home';
      case '/accounts': return 'Connections';
      case '/history': return 'Posts';
      case '/keys': return 'API keys';
      case '/security': return 'Settings';
      case '/docs': return 'Docs';
      case '/post': return 'Create post';
      default: return 'Publishr';
    }
  }

  get drawerOpen(): boolean {
    return this.router.url.includes('(drawer:');
  }

  private loadMe() {
    this.http.get<{ name?: string | null; email?: string | null }>('/api/auth/me')
      .subscribe({
        next: me => {
          this.me.set(me);
          // 200 = signed in: the shell always wraps the page, even at "/"
          this.landing.set(false);
        },
        error: err => {
          this.me.set(null);
          this.landing.set(this.primaryUrl === '/' && err?.status === 401);
        }
      });
  }

  toggleSidebar() {
    this.collapsed.update(v => {
      localStorage.setItem('socioflow:sidebar', v ? 'expanded' : 'collapsed');
      return !v;
    });
  }

  closeMenu() { this.menuOpen.set(false); }

  toggleFeedback() {
    this.feedbackOpen.update(v => !v);
    if (!this.feedbackOpen()) this.feedbackSent.set(false);
  }

  sendFeedback() {
    const message = this.feedbackText().trim();
    if (!message) return;
    this.feedbackBusy.set(true);
    this.http.post('/api/feedback', { message }).subscribe({
      next: () => {
        this.feedbackBusy.set(false);
        this.feedbackSent.set(true);
        this.feedbackText.set('');
      },
      error: () => this.feedbackBusy.set(false)
    });
  }

  openPalette() { this.paletteOpen.set(true); }

  closeDrawer() { this.router.navigate([{ outlets: { drawer: null } }]); }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && key === 'k') {
      event.preventDefault();
      if (!this.isAuth && !this.landing()) this.paletteOpen.set(true);
      return;
    }
    if (event.key === 'Escape') {
      if (this.paletteOpen()) this.paletteOpen.set(false);
      else if (this.feedbackOpen()) this.feedbackOpen.set(false);
      else if (this.drawerOpen) {
        // focus normally sits inside the drawer (it handles Esc itself); this is the fallback
        if (!drawerDirty() || confirm('Discard this post? Your changes will be lost.')) this.closeDrawer();
      }
    }
  }

  logout() {
    this.http.post('/api/auth/logout', {}).subscribe(() => this.router.navigateByUrl('/login'));
  }
}
