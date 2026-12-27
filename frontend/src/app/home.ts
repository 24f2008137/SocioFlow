import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  template: `
    <div class="card">
      <h2>Welcome</h2>
      <p>{{ count() === null ? 'Loading…' : count() + ' connected account(s)' }}</p>
      <a class="button" routerLink="/post">Create a post</a>
    </div>
  `
})
export class Home {
  count = signal<number | null>(null);

  constructor() {
    inject(HttpClient).get<unknown[]>('/api/accounts').subscribe(list => this.count.set(list.length));
  }
}
