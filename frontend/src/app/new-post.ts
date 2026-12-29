import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { Subscription, firstValueFrom, timeout } from 'rxjs';
import { Account } from './accounts';
import { Avatar, PlatformIcon, charLimit, platformKey, platformLabel } from './platform';
import {
  PvData, PvFbFeed, PvFbReel, PvFbStory, PvIgFeed, PvIgReel, PvIgStory, PvYtShort, PvYtVideo
} from './previews';

const MB = 1024 * 1024;

/** true while the composer holds something worth confirming before it closes */
export const drawerDirty = signal(false);

type AccType = 'feed' | 'story' | 'reel' | 'video' | 'short';
interface AccOpts {
  type?: AccType;
  firstComment?: string;
  differentCaption?: boolean;
  caption?: string;
  collaborators?: string;
  aiLabel?: boolean;
  title?: string;
  privacy?: 'public' | 'unlisted' | 'private';
}

@Component({
  selector: 'app-new-post',
  imports: [
    DecimalPipe, RouterLink, Avatar, PlatformIcon,
    PvIgFeed, PvIgStory, PvIgReel, PvFbFeed, PvFbStory, PvFbReel, PvYtVideo, PvYtShort
  ],
  host: {
    '(window:beforeunload)': 'warn($event)',
    '(keydown)': 'onKey($event)'
  },
  template: `
    <div class="drawer-veil" (click)="requestClose()"></div>

    <aside class="drawer" role="dialog" aria-modal="true" aria-label="Create post">
      <header class="drawer-head">
        <div>
          <div class="page-eyebrow">Composer</div>
          <h2>Create post</h2>
        </div>
        <button class="icon-btn" type="button" (click)="requestClose()" title="Close (Esc)" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>

      <div class="drawer-scroll">
        <div class="drawer-grid">
          <div class="drawer-form">

            <!-- ---------------------------------------------------- accounts -->
            <section class="dsection">
              <!-- toolbar: search, platform filter, reset -->
              <div class="composer-toolbar">
                <div class="search-wrap small grow">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
                  <input #aq type="search" placeholder="Search accounts…" [value]="accountSearch()" (input)="accountSearch.set(aq.value)">
                </div>
                <select class="tool-select" [value]="platformFilter()" (change)="platformFilter.set($any($event.target).value)"
                        aria-label="Filter by platform">
                  <option value="all">All platforms</option>
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="youtube">YouTube</option>
                </select>
                <button class="plain xs" type="button" (click)="clearFilters()">Reset</button>
              </div>

              @if (accountsError()) {
                <div class="inline-state">
                  <span>Could not load accounts.</span>
                  <button class="plain xs" type="button" (click)="loadAccounts()">Retry</button>
                </div>
              } @else if (accountsLoading()) {
                <div class="avatar-row">
                  @for (i of [1, 2, 3, 4, 5]; track i) {
                    <span class="skeleton skeleton-circle" style="width:48px;height:48px"></span>
                  }
                </div>
              } @else if (!accounts().length) {
                <div class="inline-state">
                  <span>No accounts connected yet.</span>
                  <a routerLink="/accounts">Connect one →</a>
                </div>
              } @else {
                <div class="avatar-row">
                  @for (a of visibleAccounts(); track a.accountId) {
                    <button type="button" class="avatar-pick" [class.on]="selected().includes(a.accountId)"
                            (click)="toggle(a.accountId)"
                            [title]="a.displayName + ' · ' + platformLabel(a.platform)">
                      <span class="avatar-pick-face">
                        <sf-avatar [src]="a.pictureUrl" [name]="a.displayName" [size]="48" [badge]="a.platform"></sf-avatar>
                        @if (selected().includes(a.accountId)) {
                          <span class="avatar-check">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                          </span>
                        }
                      </span>
                    </button>
                  } @empty {
                    <div class="inline-state">No accounts match “{{ accountSearch() }}”.</div>
                  }
                </div>
                @if (selected().length) {
                  <div class="avatar-clear">
                    <span class="faint">{{ selected().length }} selected</span>
                    <button class="plain xs" type="button" (click)="resetAccounts()">Clear</button>
                  </div>
                }
              }
            </section>

            <!-- ----------------------------------------- per-account settings -->
            @if (selectedAccounts().length) {
              <section class="dsection">
                <div class="dsection-head">
                  <h3>Per-account settings</h3>
                  <span class="faint">each account keeps its own post type</span>
                </div>

                @for (a of selectedAccounts(); track a.accountId) {
                  <div class="acc-row" [class.open]="openRow() === a.accountId">
                    <button class="acc-head" type="button" (click)="toggleRow(a.accountId)"
                            [attr.aria-expanded]="openRow() === a.accountId">
                      <sf-platform [platform]="a.platform" [label]="platformLabel(a.platform)"></sf-platform>
                      <span class="acc-count" [class.bad]="overFor(a)">
                        {{ effLen(a) | number }} / {{ charLimit(a.platform) | number }}
                      </span>
                      <span class="acc-handle">{{ a.username || a.displayName }}</span>
                      <sf-avatar [src]="a.pictureUrl" [name]="a.displayName" [size]="26" [badge]="a.platform"></sf-avatar>
                      <svg class="acc-chev" [class.up]="openRow() === a.accountId"
                           viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M6 9l6 6 6-6"/>
                      </svg>
                    </button>

                    @if (openRow() === a.accountId) {
                      <div class="acc-body">
                        <div class="acc-field">
                          <span class="acc-label">Post type</span>
                          <div class="seg acc-seg">
                            @for (t of typeChoices(a); track t.value) {
                              <button type="button" [class.on]="effectiveType(a) === t.value" [disabled]="t.disabled"
                                      [title]="t.reason || t.label" (click)="setType(a.accountId, t.value)">{{ t.label }}</button>
                            }
                          </div>
                          @if (firstReason(a); as r) {
                            <span class="acc-reason">
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/></svg>
                              {{ r }}
                            </span>
                          }
                        </div>

                        @if (pkey(a.platform) === 'facebook' || pkey(a.platform) === 'instagram') {
                          @if (effectiveType(a) !== 'story') {
                            <div class="acc-field">
                              <span class="acc-label">First comment</span>
                              <input type="text" placeholder="Posted right after the post goes live"
                                     [value]="opt(a.accountId).firstComment || ''"
                                     (input)="updateOpt(a.accountId, { firstComment: $any($event.target).value })">
                            </div>
                          }

                          <label class="acc-check">
                            <input type="checkbox" [checked]="!!opt(a.accountId).differentCaption"
                                   (change)="updateOpt(a.accountId, { differentCaption: $any($event.target).checked })">
                            Write a different caption
                          </label>
                          @if (opt(a.accountId).differentCaption) {
                            <div class="cap-box acc-cap" [class.over]="overFor(a)">
                              <textarea rows="3" placeholder="Caption for this account…"
                                        [value]="opt(a.accountId).caption || ''"
                                        (input)="updateOpt(a.accountId, { caption: $any($event.target).value })"></textarea>
                              <div class="cap-foot">
                                <span class="faint">Shown only to {{ a.displayName }}.</span>
                                <span class="cap-count" [class.bad]="overFor(a)">
                                  {{ effLen(a) | number }} / {{ charLimit(a.platform) | number }}
                                </span>
                              </div>
                            </div>
                          }

                          @if (pkey(a.platform) === 'instagram' && effectiveType(a) !== 'story') {
                            <div class="acc-field">
                              <span class="acc-label">Collaborators <span class="faint">— up to 3</span></span>
                              <input type="text" placeholder="Instagram user IDs, separated by commas"
                                     [value]="opt(a.accountId).collaborators || ''"
                                     (input)="updateOpt(a.accountId, { collaborators: $any($event.target).value })">
                            </div>
                            <label class="acc-check">
                              <input type="checkbox" [checked]="!!opt(a.accountId).aiLabel"
                                     (change)="updateOpt(a.accountId, { aiLabel: $any($event.target).checked })">
                              Label as AI-generated
                            </label>
                          }
                        }

                        @if (pkey(a.platform) === 'youtube') {
                          <div class="acc-field">
                            <span class="acc-label">Title</span>
                            <input type="text" placeholder="Defaults to the first caption line"
                                   [value]="opt(a.accountId).title || ''"
                                   (input)="updateOpt(a.accountId, { title: $any($event.target).value })">
                          </div>
                          <div class="acc-field">
                            <span class="acc-label">Visibility</span>
                            <select class="tool-select" [value]="opt(a.accountId).privacy || 'public'"
                                    (change)="updateOpt(a.accountId, { privacy: $any($event.target).value })">
                              <option value="public">Public</option>
                              <option value="unlisted">Unlisted</option>
                              <option value="private">Private</option>
                            </select>
                          </div>
                          <label class="acc-check">
                            <input type="checkbox" [checked]="!!opt(a.accountId).differentCaption"
                                   (change)="updateOpt(a.accountId, { differentCaption: $any($event.target).checked })">
                            Write a different caption
                          </label>
                          @if (opt(a.accountId).differentCaption) {
                            <div class="cap-box acc-cap" [class.over]="overFor(a)">
                              <textarea rows="3" placeholder="Description for this video…"
                                        [value]="opt(a.accountId).caption || ''"
                                        (input)="updateOpt(a.accountId, { caption: $any($event.target).value })"></textarea>
                              <div class="cap-foot">
                                <span class="faint">Shown only to {{ a.displayName }}.</span>
                                <span class="cap-count" [class.bad]="overFor(a)">
                                  {{ effLen(a) | number }} / {{ charLimit(a.platform) | number }}
                                </span>
                              </div>
                            </div>
                          }
                        }
                      </div>
                    }
                  </div>
                }
              </section>
            }

            <!-- ----------------------------------------------------- content -->
            <section class="dsection">
              <div class="dsection-head"><h3>Content</h3></div>

              <div class="media-box" [class.over]="dragOver()"
                   (dragover)="onDragOver($event)" (dragleave)="dragOver.set(false)" (drop)="onDrop($event)">
                @if (file(); as f) {
                  <div class="media-picked">
                    <div class="media-picked-thumb">
                      @if (isVideo()) { <video [src]="preview()" muted></video> }
                      @else { <img [src]="preview()" [alt]="f.name"> }
                    </div>
                    <div class="media-picked-meta">
                      <strong>{{ f.name }}</strong>
                      <span class="muted">{{ size(f) }}</span>
                    </div>
                    <button class="icon-btn sm" type="button" (click)="removeFile()" title="Remove" aria-label="Remove file">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
                    </button>
                  </div>
                } @else {
                  <div class="media-box-actions">
                    <button class="plain xs media-kind" type="button" (click)="imgInput.click()">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M4 18l5-4.5 4 3.5 3-2.5 4 3.5"/></svg>
                      Image
                    </button>
                    <button class="plain xs media-kind" type="button" (click)="vidInput.click()">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5l5 2.5-5 2.5z"/></svg>
                      Video
                    </button>
                    <span class="faint">or drop a JPEG / MP4 here</span>
                  </div>
                  <input #imgInput type="file" accept="image/jpeg" hidden
                         (change)="pick($any($event.target).files[0]); imgInput.value = ''">
                  <input #vidInput type="file" accept="video/mp4" hidden
                         (change)="pick($any($event.target).files[0]); vidInput.value = ''">
                }
              </div>

              <div class="cap-box" [class.over]="overCaption()">
                <textarea rows="4" placeholder="Write your caption…"
                          [value]="caption()" (input)="setCaption($any($event.target).value)"></textarea>
                <div class="cap-foot">
                  <span class="faint">The first line becomes the YouTube title.</span>
                  <span class="cap-count" [class.bad]="overCaption()">
                    {{ caption().length | number }} / {{ captionLimit() | number }}
                  </span>
                </div>
              </div>

              @if (problem()) {
                <div class="alert alert-bad">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 16.5h.01"/></svg>
                  <span class="alert-body">{{ problem() }}</span>
                </div>
              }
            </section>

            <!-- ------------------------------------------------------- when -->
            <section class="dsection">
              <div class="dsection-head"><h3>When to post</h3></div>
              <div class="seg">
                <button type="button" [class.on]="when() === 'schedule'" (click)="setWhen('schedule')">Schedule</button>
                <button type="button" [class.on]="when() === 'now'" (click)="setWhen('now')">Now</button>
                <button type="button" [class.on]="when() === 'draft'" (click)="setWhen('draft')">Draft</button>
              </div>

              @if (when() === 'schedule') {
                <div class="field">
                  <label for="np-when">Publish at</label>
                  <input id="np-when" type="datetime-local" [value]="time()" [min]="minTime()" [max]="maxTime()"
                         (input)="setTime($any($event.target).value)">
                  <span class="field-hint" [class.bad]="!!timeError()">
                    {{ timeError() || 'Your local time, up to 6 days ahead.' }}
                  </span>
                </div>
              } @else if (when() === 'draft') {
                <span class="field-hint">Saved to your Posts. Nothing is sent to any platform.</span>
              }
            </section>

            <!-- ----------------------------------------------------- status -->
            @if (step()) {
              <div class="card dstatus">
                <div class="card-head">
                  <strong>{{ step() }}</strong>
                  @if (busy()) { <span class="muted">{{ elapsed() }}s</span> }
                </div>
                @if (busy()) {
                  @if (percent() !== null) { <progress max="100" [value]="percent()"></progress> }
                  @else { <progress></progress> }
                }
                @for (line of lines(); track $index) { <p class="dstatus-line">{{ line }}</p> }
                <div class="dstatus-foot">
                  @if (cancel) {
                    <button class="plain xs" type="button" (click)="cancel()">Cancel upload</button>
                  }
                  <button class="linklike" type="button" (click)="goHistory()">View posts →</button>
                </div>
              </div>
            }
          </div>

          <!-- ------------------------------------------------------ previews -->
          <div class="drawer-previews">
            @if (!selectedAccounts().length) {
              <div class="preview-placeholder">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>
                <strong>Select accounts to see previews</strong>
                <span class="muted">Your post appears here exactly as each platform will show it.</span>
              </div>
            } @else {
              <!-- one preview at a time: avatar tabs + arrows -->
              <div class="pv-tabs">
                <button class="pv-arrow" type="button" [disabled]="pvIdx() <= 0" (click)="stepPv(-1)"
                        aria-label="Previous preview">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>
                </button>
                @for (a of selectedAccounts(); track a.accountId; let i = $index) {
                  <button class="pv-tab" type="button" [class.on]="i === pvIdx()" (click)="pvIndex.set(i)"
                          [title]="a.displayName" [attr.aria-label]="'Preview ' + a.displayName"
                          [attr.aria-pressed]="i === pvIdx()">
                    <sf-avatar [src]="a.pictureUrl" [name]="a.displayName" [size]="28" [badge]="a.platform"></sf-avatar>
                  </button>
                }
                <button class="pv-arrow" type="button" [disabled]="pvIdx() >= selectedAccounts().length - 1"
                        (click)="stepPv(1)" aria-label="Next preview">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>
                </button>
              </div>

              <!-- textured stage, one phone-width card, faded placeholders around it -->
              <div class="pv-stage">
                <div class="pv-ghost" aria-hidden="true">
                  <span class="pv-ghost-av"></span>
                  <span class="pv-ghost-line w60"></span>
                  <span class="pv-ghost-line w40"></span>
                  <span class="pv-ghost-block"></span>
                </div>

                <div class="pv-phone">
                  @switch (pvKind()) {
                    @case ('ig-feed') { <pv-ig-feed [data]="pvData()!"></pv-ig-feed> }
                    @case ('ig-story') { <pv-ig-story [data]="pvData()!"></pv-ig-story> }
                    @case ('ig-reel') { <pv-ig-reel [data]="pvData()!"></pv-ig-reel> }
                    @case ('fb-feed') { <pv-fb-feed [data]="pvData()!"></pv-fb-feed> }
                    @case ('fb-story') { <pv-fb-story [data]="pvData()!"></pv-fb-story> }
                    @case ('fb-reel') { <pv-fb-reel [data]="pvData()!"></pv-fb-reel> }
                    @case ('yt-video') { <pv-yt-video [data]="pvData()!"></pv-yt-video> }
                    @case ('yt-short') { <pv-yt-short [data]="pvData()!"></pv-yt-short> }
                  }
                </div>

                <div class="pv-ghost" aria-hidden="true">
                  <span class="pv-ghost-av"></span>
                  <span class="pv-ghost-line w60"></span>
                  <span class="pv-ghost-line w40"></span>
                  <span class="pv-ghost-block"></span>
                </div>
              </div>

              <div class="pv-foot">
                <span class="pv-foot-when">{{ pvWhen() }}</span>
                <span class="pv-foot-count" [class.bad]="pvOver()">
                  {{ pvLen() | number }} / {{ pvLimit() | number }}
                </span>
              </div>
            }
          </div>
        </div>
      </div>

      <footer class="drawer-foot stack">
        <span class="foot-note">
          @if (formError()) { <span class="foot-error">{{ formError() }}</span> }
          @else { <span class="faint">{{ selected().length ? selected().length + ' account(s) selected' : 'Pick at least one account' }}</span> }
        </span>
        <button class="accent full" type="button" [disabled]="!canPublish()" (click)="submit()">
          @if (busy()) { <span class="spinner"></span> }
          {{ busy() ? 'Working…' : actionLabel() }}
        </button>
      </footer>
    </aside>
  `
})
export class NewPost implements OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);

  accounts = signal<Account[]>([]);
  accountsLoading = signal(true);
  accountsError = signal(false);
  accountSearch = signal('');
  selected = signal<string[]>([]);

  file = signal<File | undefined>(undefined);
  preview = signal('');
  isVideo = signal(false);
  problem = signal('');
  dragOver = signal(false);
  platformFilter = signal('all');

  caption = signal('');

  when = signal<'now' | 'schedule' | 'draft'>('now');
  time = signal('');

  step = signal('');
  lines = signal<string[]>([]);
  percent = signal<number | null>(null);
  elapsed = signal(0);
  busy = signal(false);
  cancel: (() => void) | null = null;

  maxVideoMb = signal(5120);
  maxImageMb = signal(20);

  selectedAccounts = computed(() => this.accounts().filter(a => this.selected().includes(a.accountId)));
  selectedPlatforms = computed(() => [...new Set(this.selectedAccounts().map(a => platformKey(a.platform)))]);

  visibleAccounts = computed(() => {
    const q = this.accountSearch().trim().toLowerCase();
    const pf = this.platformFilter();
    return this.accounts().filter(a => {
      if (pf !== 'all' && platformKey(a.platform) !== pf) return false;
      if (!q) return true;
      return `${a.displayName} ${a.username ?? ''} ${a.platform}`.toLowerCase().includes(q);
    });
  });

  minTime = () => toLocalInput(new Date(Date.now() + 60_000));
  maxTime = () => toLocalInput(new Date(Date.now() + 6 * 86_400_000));

  timeError = () => {
    if (this.when() !== 'schedule' || !this.time()) return '';
    const at = new Date(this.time()).getTime();
    if (Number.isNaN(at)) return 'Pick a valid time.';
    if (at < Date.now() + 50_000) return 'Pick a time at least a minute from now.';
    if (at > Date.now() + 6 * 86_400_000) return 'Scheduled posts can be at most 6 days ahead.';
    return '';
  };

  formError = () => {
    if (this.accountsError()) return 'Accounts failed to load.';
    if (!this.selected().length) return '';
    if (this.problem()) return this.problem();
    if (this.when() === 'schedule' && this.timeError()) return this.timeError();
    return '';
  };

  canPublish = () =>
    !this.busy() && this.selected().length > 0 && !this.accountsError()
    && !this.problem() && (this.when() !== 'schedule' || !this.timeError());

  actionLabel = () => {
    if (this.when() === 'draft') return 'Save draft';
    if (this.when() === 'schedule') return 'Schedule post';
    return `Post now to ${this.selected().length} account${this.selected().length === 1 ? '' : 's'}`;
  };

  platformLabel = platformLabel;
  charLimit = charLimit;

  constructor() {
    this.loadAccounts();
    this.http.get<{ maxImageMb: number; maxVideoMb: number }>('/api/media/config').subscribe({
      next: c => { this.maxVideoMb.set(c.maxVideoMb); this.maxImageMb.set(c.maxImageMb); }
    });
  }

  loadAccounts() {
    this.accountsLoading.set(true);
    this.accountsError.set(false);
    this.http.get<Account[]>('/api/accounts').subscribe({
      next: list => { this.accounts.set(list); this.accountsLoading.set(false); },
      error: () => { this.accountsError.set(true); this.accountsLoading.set(false); }
    });
  }

  /* ------------------------------------------------------------- selection */

  toggle(id: string) {
    this.selected.update(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
    this.markDirty();
  }

  resetAccounts() {
    this.selected.set([]);
    this.markDirty();
  }

  /* --------------------------------------------------------------- captions */

  // the single caption must fit every selected platform, so the tightest limit wins
  captionLimit() {
    const limits = this.selectedPlatforms().map(p => charLimit(p));
    return limits.length ? Math.min(...limits) : 3000;
  }

  overCaption() { return this.caption().length > this.captionLimit(); }

  setCaption(value: string) {
    this.caption.set(value);
    this.markDirty();
  }

  clearFilters() {
    this.accountSearch.set('');
    this.platformFilter.set('all');
  }

  /* --------------------------------------------------- per-account settings */

  opts = signal<Record<string, AccOpts>>({});
  openRow = signal<string | null>(null);
  mediaDuration = signal<number | null>(null); // seconds, known for picked videos

  pkey = platformKey;

  opt(id: string): AccOpts { return this.opts()[id] ?? {}; }

  updateOpt(id: string, patch: Partial<AccOpts>) {
    this.opts.update(all => ({ ...all, [id]: { ...(all[id] ?? {}), ...patch } }));
    this.markDirty();
  }

  toggleRow(id: string) { this.openRow.set(this.openRow() === id ? null : id); }
  setType(id: string, value: AccType) { this.updateOpt(id, { type: value }); }

  /** every type this platform accepts with the picked media, with the reason it may be off */
  typeChoices(a: Account) {
    const key = platformKey(a.platform);
    const hasMedia = !!this.file();
    const video = this.isVideo();
    const dur = this.mediaDuration();
    const choices: { value: AccType; label: string; disabled: boolean; reason?: string }[] = [];
    const add = (value: AccType, label: string, disabled = false, reason?: string) =>
      choices.push({ value, label, disabled, reason: disabled ? reason : undefined });

    if (key === 'instagram') {
      add('feed', 'Feed', !hasMedia, 'Instagram needs an image or video.');
      add('story', 'Story', !hasMedia || (video && dur !== null && dur > 60),
        !hasMedia ? 'Instagram needs an image or video.' : 'Story videos must be 60 seconds or shorter.');
      add('reel', 'Reel', !video, hasMedia ? 'Reels need a video.' : 'Instagram needs an image or video.');
    } else if (key === 'facebook') {
      add('feed', 'Feed'); // a text-only post is fine on Facebook
      add('story', 'Story', !hasMedia || (video && dur !== null && dur > 60),
        !hasMedia ? 'Stories need an image or video.' : 'Story videos must be 60 seconds or shorter.');
      add('reel', 'Reel', !video, hasMedia ? 'Reels need a video.' : 'Reels need a video.');
    } else if (key === 'youtube') {
      const tooLong = dur !== null && dur > 180;
      add('video', 'Video', !video, 'YouTube needs a video.');
      add('short', 'Short', !video || tooLong,
        !video ? 'YouTube needs a video.' : 'Shorts are up to 3 minutes.');
    }
    return choices;
  }

  effectiveType(a: Account): AccType | undefined {
    const choices = this.typeChoices(a);
    const current = this.opt(a.accountId).type;
    if (current && choices.some(t => t.value === current && !t.disabled)) return current;
    return choices.find(t => !t.disabled)?.value;
  }

  firstReason(a: Account) {
    return this.typeChoices(a).find(t => t.disabled && t.reason)?.reason ?? '';
  }

  // a picked file can invalidate a stored type (image → Reel, long video → Short)
  private sanitizeTypes() {
    const all = this.opts();
    let changed = false;
    const next: Record<string, AccOpts> = { ...all };
    for (const a of this.selectedAccounts()) {
      const stored = next[a.accountId]?.type;
      if (stored && !this.typeChoices(a).some(t => t.value === stored && !t.disabled)) {
        next[a.accountId] = { ...(next[a.accountId] ?? {}), type: undefined };
        changed = true;
      }
    }
    if (changed) this.opts.set(next);
  }

  effCaption(a: Account) {
    const o = this.opt(a.accountId);
    return o.differentCaption ? (o.caption ?? '') : this.caption();
  }

  effLen(a: Account) { return this.effCaption(a).length; }
  overFor(a: Account) { return this.effLen(a) > charLimit(a.platform); }

  private collaboratorsOf(id: string): string[] {
    return (this.opt(id).collaborators ?? '')
      .split(/[,\n;]/).map(s => s.trim()).filter(Boolean).slice(0, 3);
  }

  private buildOptions(a: Account) {
    const o = this.opt(a.accountId);
    const key = platformKey(a.platform);
    const collabs = this.collaboratorsOf(a.accountId);
    return {
      type: this.effectiveType(a) ?? null,
      firstComment: (o.firstComment ?? '').trim() || null,
      collaborators: collabs.length ? collabs : null,
      aiLabel: key === 'instagram' && o.aiLabel === true ? true : null,
      title: key === 'youtube' ? (o.title ?? '').trim() || null : null,
      privacy: key === 'youtube' ? (o.privacy ?? null) : null
    };
  }

  /* ------------------------------------------------------------------ media */

  fmtMb(mb: number) { return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`; }
  size(f: File) { return (f.size / MB) >= 1024 ? this.fmtMb(f.size / MB) : (f.size / MB).toFixed(1) + ' MB'; }

  pick(f?: File) {
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.preview.set(f ? URL.createObjectURL(f) : '');
    this.isVideo.set(f?.type === 'video/mp4');
    this.file.set(f);
    this.mediaDuration.set(null);
    if (f?.type === 'video/mp4') {
      // read the length so Story (60 s) and Short (3 min) limits can be enforced here
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => this.mediaDuration.set(probe.duration);
      probe.onerror = () => this.mediaDuration.set(null);
      probe.src = this.preview();
    }
    this.checkFile();
    this.sanitizeTypes();
    this.markDirty();
  }

  removeFile() {
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.preview.set('');
    this.isVideo.set(false);
    this.file.set(undefined);
    this.mediaDuration.set(null);
    this.problem.set('');
    this.sanitizeTypes();
    this.markDirty();
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    this.dragOver.set(true);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragOver.set(false);
    const f = event.dataTransfer?.files?.[0];
    if (f) this.pick(f);
  }

  // refuse a bad file before any upload starts
  private checkFile() {
    const f = this.file();
    this.problem.set('');
    if (!f) return;
    const video = f.type === 'video/mp4';
    const max = video ? this.maxVideoMb() : this.maxImageMb();
    if (!video && f.type !== 'image/jpeg') return this.problem.set('Choose a JPEG or MP4 file.');
    if (f.size > max * MB) return this.problem.set(`This file is ${this.size(f)}. The limit is ${this.fmtMb(max)}.`);
  }

  /* ------------------------------------------------------------ when to post */

  setWhen(value: 'now' | 'schedule' | 'draft') { this.when.set(value); this.markDirty(); }
  setTime(value: string) { this.time.set(value); this.markDirty(); }

  /* ---------------------------------------------------------------- closing */

  markDirty() { drawerDirty.set(true); }

  warn(event: any) {
    if (drawerDirty() && !this.busy()) event.preventDefault();
  }

  onKey(event: any) {
    if (event?.key === 'Escape') {
      // the drawer owns Esc while it is open, so the shell never closes it behind our back
      event.stopPropagation();
      this.requestClose();
    }
  }

  requestClose() {
    if (this.busy()) return; // an upload in flight must finish or be cancelled first
    if (drawerDirty() && !confirm('Discard this post? Your changes will be lost.')) return;
    drawerDirty.set(false);
    this.router.navigate([{ outlets: { drawer: null } }]);
  }

  goHistory() {
    if (this.busy()) return;
    drawerDirty.set(false);
    this.router.navigateByUrl('/history');
  }

  /* -------------------------------------------------------------- publishing */

  /* -------------------------------------------------------------- previews */

  /** which selected account is shown; only one preview at a time */
  pvIndex = signal(0);
  pvIdx = computed(() => {
    const n = this.selectedAccounts().length;
    return n ? Math.min(this.pvIndex(), n - 1) : 0;
  });
  pvAccount = computed(() => this.selectedAccounts()[this.pvIdx()] ?? null);

  stepPv(dir: number) {
    const n = this.selectedAccounts().length;
    if (!n) return;
    this.pvIndex.set(Math.max(0, Math.min(n - 1, this.pvIdx() + dir)));
  }

  /** one component per platform AND post type */
  pvKind = computed(() => {
    const a = this.pvAccount();
    if (!a) return '';
    const key = platformKey(a.platform);
    const type = this.effectiveType(a) ?? (key === 'youtube' ? 'video' : 'feed');
    if (key === 'youtube') return type === 'short' ? 'yt-short' : 'yt-video';
    if (key === 'facebook') return `fb-${type}`;
    return `ig-${type}`;
  });

  pvWhen = () => {
    if (this.when() === 'draft') return 'Draft';
    if (this.when() === 'schedule' && this.time()) {
      const at = new Date(this.time());
      if (!Number.isNaN(at.getTime())) {
        return at.toLocaleString(undefined, {
          month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
        });
      }
    }
    return 'Now';
  };

  pvData = computed<PvData | null>(() => {
    const a = this.pvAccount();
    if (!a) return null;
    const key = platformKey(a.platform);
    const caption = this.effCaption(a);
    const own = this.opt(a.accountId);
    const title = key === 'youtube'
      ? (own.title ?? '').trim() || caption.split('\n').find(l => l.trim())?.trim().slice(0, 100)
        || 'Your video title'
      : '';
    return {
      account: a,
      caption,
      media: this.preview(),
      isVideo: this.isVideo(),
      when: this.pvWhen(),
      title
    };
  });

  pvLen = () => {
    const a = this.pvAccount();
    return a ? this.effLen(a) : this.caption().length;
  };
  pvLimit = () => {
    const a = this.pvAccount();
    return a ? charLimit(a.platform) : 2200;
  };
  pvOver = () => this.pvLen() > this.pvLimit();

  async submit() {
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
      this.step.set(this.when() === 'draft' ? 'Saving your draft…' : 'Sending your post…');

      // per-account caption overrides ride on the account id; everyone else gets Content
      const captions: Record<string, string> = {};
      for (const a of this.selectedAccounts()) {
        const o = this.opt(a.accountId);
        if (o.differentCaption && (o.caption ?? '').trim()) captions[a.accountId] = o.caption!.trim();
      }

      const { jobId, status } = await firstValueFrom(
        this.http.post<{ jobId: string; status: string }>('/api/posts', {
          content: this.caption().trim() || null,
          captions,
          story: false,
          mediaIds,
          mediaUrls: [],
          publishAt: this.when() === 'schedule' ? new Date(this.time()).toISOString() : null,
          draft: this.when() === 'draft',
          platforms: this.selectedAccounts().map(a => ({
            accountId: a.accountId,
            options: this.buildOptions(a)
          }))
        }).pipe(timeout(30_000)));

      if (status === 'Draft') {
        drawerDirty.set(false);
        this.step.set('Draft saved.');
        this.goHistory();
      } else if (status === 'Scheduled') {
        drawerDirty.set(false);
        this.step.set('Scheduled.');
        this.goHistory();
      } else {
        // accepted for publishing — nothing left to lose, so no discard warning from here
        drawerDirty.set(false);
        await this.watch(jobId);
      }
    } catch (e: any) {
      this.step.set(this.when() === 'draft' ? 'Draft not saved' : 'Not published');
      this.lines.set([this.explain(e)]);
    }
    clearInterval(clock);
    this.percent.set(null);
    this.busy.set(false);
  }

  private explain(e: any) {
    const code = e.error?.error;
    const codes: Record<string, string> = {
      EMPTY_POST: 'Add a caption or a media file first.',
      VIDEO_TOO_LARGE: 'Video is larger than 5 GB.',
      UPLOAD_PLAN_LIMIT: `Your plan allows uploads up to ${this.fmtMb(this.maxVideoMb())}.`,
      STORAGE_QUOTA_EXCEEDED: 'Your storage quota is full. Delete old uploads or upgrade.',
      POST_QUOTA_EXCEEDED: 'Monthly post limit reached for your plan.',
      SCHEDULE_LIMIT_REACHED: 'Scheduled post limit reached for your plan.',
      SCHEDULE_MAX_6_DAYS: 'Scheduled posts can be at most 6 days ahead.',
      PLATFORMS_REQUIRED: 'Select at least one account.',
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

  ngOnDestroy() {
    // nothing left to lose once the composer is gone, so the next open starts clean
    drawerDirty.set(false);
  }
}

/** converts a Date to the value a datetime-local input expects, in local time */
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
