import { Component, inject } from '@angular/core';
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

  logout() {
    this.http.post('/api/auth/logout', {}).subscribe(() => this.router.navigateByUrl('/login'));
  }
  
  logoutAll() {
  if (!confirm('Sign out on every device?')) return;
  this.http.post('/api/auth/logout-all', {}).subscribe(() => this.router.navigateByUrl('/login'));
}
}

