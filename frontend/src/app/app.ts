import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html'
})
export class App {
  private http = inject(HttpClient);
  router = inject(Router);
  menuOpen = signal(false);

  get isAuth(): boolean {
    const url = this.router.url;
    return url.startsWith('/login') || url.startsWith('/signup') || url.startsWith('/verify-email');
  }

  get pageTitle(): string {
    const url = this.router.url.split('?')[0];
    if (url === '/') return 'Dashboard';
    if (url.startsWith('/post')) return 'Create post';
    if (url.startsWith('/history')) return 'Post history';
    if (url.startsWith('/accounts')) return 'Accounts';
    if (url.startsWith('/keys')) return 'API keys';
    if (url.startsWith('/security')) return 'Security';
    if (url.startsWith('/analytics')) return 'Analytics';
    if (url.startsWith('/ads')) return 'Google Ads';
    return 'SocioFlow';
  }

  closeMenu() { this.menuOpen.set(false); }

  logout() {
    this.http.post('/api/auth/logout', {}).subscribe(() => this.router.navigateByUrl('/login'));
  }

  logoutAll() {
    if (!confirm('Sign out on every device?')) return;
    this.http.post('/api/auth/logout-all', {}).subscribe(() => this.router.navigateByUrl('/login'));
  }
}
