import { Component, ElementRef, ViewChild, computed, effect, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Avatar, platformLabel } from './platform';

interface PalettePost {
  jobId: string;
  status: string;
  caption?: string | null;
  accounts?: { name?: string | null; platform?: string | null }[];
}

interface PaletteAccount {
  accountId: string;
  displayName: string;
  platform: string;
  username?: string | null;
  pictureUrl?: string | null;
}

interface Entry {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: string;
  avatar?: string | null;
  platform?: string | null;
  run: () => void;
}

@Component({
  selector: 'sf-palette',
  imports: [Avatar],
  host: { '(keydown)': 'onKey($event)' },
  template: `
    @if (open()) {
      <div class="palette-veil" (click)="close.emit()"></div>
      <div class="palette" role="dialog" aria-label="Command palette">
        <div class="palette-input">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>
          </svg>
          <input #q [value]="query()" (input)="setQuery(q.value)" placeholder='Type a command or search, like "post on Instagram"…'
                 autocomplete="off" spellcheck="false">
          <kbd>{{ kHint() }}</kbd>
        </div>

        <div class="palette-list" role="listbox">
          @if (!entries().length) {
            <div class="palette-empty">No matches for “{{ query() }}”.</div>
          }
          @for (e of entries(); track e.id; let i = $index) {
            @if (e.group !== lastGroup($index)) {
              <div class="palette-group">{{ e.group }}</div>
            }
            <button type="button" class="palette-item" [class.on]="i === active()"
                    (mouseenter)="active.set(i)" (click)="pick(e)">
              <span class="palette-icon">
                @if (e.group === 'Accounts') {
                  <sf-avatar [src]="e.avatar" [name]="e.label" [size]="24" [badge]="e.platform"></sf-avatar>
                } @else {
                @switch (e.icon) {
                  @case ('compose') { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.8 2.8 0 10-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg> }
                  @case ('link') { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6"/><path d="M11 6.5l1.5-1.5a4 4 0 115.7 5.7L16.5 12"/><path d="M13 17.5L11.5 19a4 4 0 11-5.7-5.7L7.5 12"/></svg> }
                  @case ('alert') { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/></svg> }
                  @case ('clock') { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 1.9"/></svg> }
                  @case ('key') { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2 2M14 9l2 2"/></svg> }
                  @case ('user') { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19a7 7 0 0114 0"/></svg> }
                  @default { <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h5"/></svg> }
                }
                }
              </span>
              <span class="palette-label">{{ e.label }}</span>
              @if (e.hint) { <span class="palette-hint">{{ e.hint }}</span> }
            </button>
          }
        </div>

        <div class="palette-foot">
          <span><kbd>↵</kbd> Open</span>
          <span><kbd>↑</kbd><kbd>↓</kbd> Move</span>
          <span class="palette-foot-right"><kbd>esc</kbd> Close</span>
        </div>
      </div>
    }
  `
})
export class CommandPalette {
  private http = inject(HttpClient);
  private router = inject(Router);

  @ViewChild('q') private q?: ElementRef<HTMLInputElement>;

  open = input(false);
  close = output<void>();

  query = signal('');
  active = signal(0);
  posts = signal<PalettePost[]>([]);
  accounts = signal<PaletteAccount[]>([]);
  loaded = false;
  readonly kHint = signal(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K');

  private readonly actions: { id: string; label: string; hint: string; icon: string; run: () => void }[] = [
    {
      id: 'create', label: 'Create post', hint: 'Posts', icon: 'compose',
      run: () => this.router.navigate([{ outlets: { drawer: ['post'] } }])
    },
    {
      id: 'connect', label: 'Connect account', hint: 'Connections', icon: 'link',
      run: () => this.router.navigateByUrl('/accounts')
    },
    {
      id: 'copy', label: 'Copy link to this page', hint: 'C U', icon: 'link',
      run: () => navigator.clipboard?.writeText(location.href).catch(() => {})
    },
    {
      id: 'failed', label: 'Failed posts', hint: 'Posts', icon: 'alert',
      run: () => this.router.navigate(['/history'], { queryParams: { filter: 'failed' } })
    },
    {
      id: 'scheduled', label: 'Scheduled posts', hint: 'Posts', icon: 'clock',
      run: () => this.router.navigate(['/history'], { queryParams: { filter: 'scheduled' } })
    },
    {
      id: 'keys', label: 'Create API key', hint: 'API keys', icon: 'key',
      run: () => this.router.navigateByUrl('/keys')
    }
  ];

  entries = computed<Entry[]>(() => {
    const q = this.query().trim().toLowerCase();
    const match = (text: string) => !q || text.toLowerCase().includes(q);

    const actions = this.actions
      .filter(a => match(a.label))
      .map(a => ({ ...a, group: 'Actions' }));

    const posts = this.posts()
      .filter(p => match(`${p.caption ?? ''} ${p.jobId} ${p.status} ${p.accounts?.map(a => a.name).join(' ') ?? ''}`))
      .slice(0, 6)
      .map(p => ({
        id: `post-${p.jobId}`,
        group: 'Posts',
        label: (p.caption?.trim() || 'Untitled post').slice(0, 70),
        hint: p.status,
        icon: 'post',
        run: () => this.router.navigate(['/history'], { queryParams: { q: p.jobId.slice(0, 8) } })
      }));

    const accounts = this.accounts()
      .filter(a => match(`${a.displayName} ${a.username ?? ''} ${a.platform}`))
      .slice(0, 5)
      .map(a => ({
        id: `acc-${a.accountId}`,
        group: 'Accounts',
        label: `${a.displayName}${a.username ? ` · @${a.username}` : ''}`,
        hint: platformLabel(a.platform),
        icon: 'user',
        avatar: a.pictureUrl,
        platform: a.platform,
        run: () => this.router.navigateByUrl('/accounts')
      }));

    return [...actions, ...posts, ...accounts];
  });

  lastGroup = (i: number) => (i > 0 ? this.entries()[i - 1].group : '');

  constructor() {
    effect(() => {
      if (this.open() && !this.loaded) {
        this.loaded = true;
        this.http.get<PalettePost[]>('/api/posts').subscribe({ next: list => this.posts.set(list), error: () => {} });
        this.http.get<PaletteAccount[]>('/api/accounts').subscribe({ next: list => this.accounts.set(list), error: () => {} });
      }
      if (this.open()) {
        this.query.set('');
        this.active.set(0);
        // the panel renders in this same change-detection pass, so focus lands after it
        setTimeout(() => this.q?.nativeElement.focus());
      }
    });
  }

  setQuery(value: string) {
    this.query.set(value);
    this.active.set(0);
  }

  onKey(event: KeyboardEvent) {
    // keys belong to the palette while it is open; the shell must not act on them too
    const count = this.entries().length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      this.active.update(i => (count ? (i + 1) % count : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      this.active.update(i => (count ? (i - 1 + count) % count : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const entry = this.entries()[this.active()];
      if (entry) this.pick(entry);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close.emit();
    }
  }

  private pick(entry: Entry) {
    this.close.emit();
    entry.run();
  }
}
