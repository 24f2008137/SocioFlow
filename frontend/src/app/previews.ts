import { Component, Directive, computed, input } from '@angular/core';
import { Account } from './accounts';
import { Avatar } from './platform';

/** everything a preview needs, all of it real data from the composer */
export interface PvData {
  account: Account | null;
  caption: string;
  media: string;     // object URL of the picked file, '' when there is none
  isVideo: boolean;
  when: string;      // "Now", "Draft" or the scheduled time
  title: string;     // YouTube: the title that will be used
}

const handleOf = (a: Account | null) => a?.username || a?.displayName || '';
const nameOf = (a: Account | null) => a?.displayName || '';

/** shared base: avatar/handle plus media-or-empty-state helpers */
@Directive()
export abstract class PvBase {
  data = input.required<PvData>();
  protected handle = computed(() => handleOf(this.data().account));
  protected name = computed(() => nameOf(this.data().account));
  protected media = computed(() => this.data().media);
  protected video = computed(() => this.data().isVideo);
  protected empty = computed(() => !this.data().media);
}

/* ------------------------------------------------------------- Instagram */

@Component({
  selector: 'pv-ig-feed',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-feed pvw-ig">
      <div class="pvw-head">
        <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="30" [badge]="data().account?.platform"></sf-avatar>
        <strong>{{ handle() }}</strong>
        <span class="pvw-dots" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
        </span>
      </div>

      @if (empty()) {
        <div class="pvw-media pvw-need">Instagram needs an image or video.</div>
      } @else {
        <div class="pvw-media pvw-square">
          @if (video()) { <video [src]="media()" muted controls playsinline></video> }
          @else { <img [src]="media()" alt=""> }
        </div>
      }

      <div class="pvw-actions">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 8a4.1 4.1 0 017.5 2.6C19.5 15.4 12 20 12 20z"/></svg>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 014-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 01-4 4H3"/></svg>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>
        <svg class="pvw-right" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>
      </div>

      <div class="pvw-cap"><strong>{{ handle() }}</strong> {{ data().caption || 'Your caption appears here' }}</div>
      <div class="pvw-meta">{{ data().when }}</div>
    </div>
  `
})
export class PvIgFeed extends PvBase { }

@Component({
  selector: 'pv-ig-story',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-story">
      <div class="pvw-bars"><span class="on"></span><span></span><span></span></div>
      <div class="pvw-story-head">
        <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="26" [badge]="data().account?.platform"></sf-avatar>
        <strong>{{ handle() }}</strong>
        <span class="pvw-time">now</span>
        <svg class="pvw-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </div>
      <div class="pvw-story-media">
        @if (empty()) {
          <span class="pvw-need">Instagram needs an image or video.</span>
        } @else if (video()) {
          <video [src]="media()" muted playsinline></video>
        } @else {
          <img [src]="media()" alt="">
        }
      </div>
      <div class="pvw-story-foot">
        <span class="pvw-reply">Send message</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>
        <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
      </div>
    </div>
  `
})
export class PvIgStory extends PvBase { }

@Component({
  selector: 'pv-ig-reel',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-reel">
      @if (empty()) {
        <div class="pvw-reel-media pvw-need">Instagram needs an image or video.</div>
      } @else {
        <div class="pvw-reel-media">
          @if (video()) { <video [src]="media()" muted playsinline></video> }
          @else { <img [src]="media()" alt=""> }
        </div>
      }
      <div class="pvw-reel-top">Reels
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </div>
      <div class="pvw-reel-rail">
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 8a4.1 4.1 0 017.5 2.6C19.5 15.4 12 20 12 20z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></span>
      </div>
      <div class="pvw-reel-bottom">
        <div class="pvw-reel-who">
          <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="26"></sf-avatar>
          <strong>{{ handle() }}</strong>
          <button class="pvw-follow" type="button">Follow</button>
        </div>
        <div class="pvw-reel-cap">{{ data().caption || 'Your caption appears here' }}</div>
        <div class="pvw-reel-audio">♪ original audio — {{ handle() }}</div>
      </div>
    </div>
  `
})
export class PvIgReel extends PvBase { }

/* -------------------------------------------------------------- Facebook */

@Component({
  selector: 'pv-fb-feed',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-fbfeed">
      <div class="pvw-gap"></div>
      <div class="pvw-fbcard">
        <div class="pvw-head">
          <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="38" [badge]="data().account?.platform"></sf-avatar>
          <div class="pvw-who">
            <strong>{{ name() }}</strong>
            <span>{{ data().when }} · 🌐</span>
          </div>
          <span class="pvw-dots" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
          </span>
        </div>

        @if (data().caption) { <div class="pvw-fbtext">{{ data().caption }}</div> }

        @if (!empty()) {
          <div class="pvw-media">
            @if (video()) { <video [src]="media()" muted controls playsinline></video> }
            @else { <img [src]="media()" alt=""> }
          </div>
        }

        <div class="pvw-fbstats">Like · Comment · Share</div>
        <div class="pvw-fbactions">
          <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v10H3V10zM7 10l4-7a2 2 0 013 1.8V9h5a2 2 0 012 2.4l-1.4 6A2 2 0 0116.6 20H7"/></svg>Like</span>
          <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg>Comment</span>
          <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>Send</span>
          <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7"/><path d="M12 15V3M8 7l4-4 4 4"/></svg>Share</span>
        </div>
      </div>
      <div class="pvw-gap"></div>
    </div>
  `
})
export class PvFbFeed extends PvBase { }

@Component({
  selector: 'pv-fb-story',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-story pvw-fbstory">
      <div class="pvw-bars"><span class="on"></span><span></span><span></span></div>
      <div class="pvw-story-head">
        <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="26" [badge]="data().account?.platform"></sf-avatar>
        <strong>{{ name() }}</strong>
        <span class="pvw-time">now</span>
        <svg class="pvw-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </div>
      <div class="pvw-story-media">
        @if (empty()) {
          <span class="pvw-need">Stories need an image or video.</span>
        } @else if (video()) {
          <video [src]="media()" muted playsinline></video>
        } @else {
          <img [src]="media()" alt="">
        }
      </div>
      <div class="pvw-story-foot">
        <span class="pvw-reply">Reply to {{ name() }}…</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>
        <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>
      </div>
    </div>
  `
})
export class PvFbStory extends PvBase { }

@Component({
  selector: 'pv-fb-reel',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-reel pvw-fbreel">
      @if (empty()) {
        <div class="pvw-reel-media pvw-need">Reels need a video.</div>
      } @else {
        <div class="pvw-reel-media">
          @if (video()) { <video [src]="media()" muted playsinline></video> }
          @else { <img [src]="media()" alt=""> }
        </div>
      }
      <div class="pvw-reel-top">Reels
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </div>
      <div class="pvw-reel-rail">
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v10H3V10zM7 10l4-7a2 2 0 013 1.8V9h5a2 2 0 012 2.4l-1.4 6A2 2 0 0116.6 20H7"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></span>
      </div>
      <div class="pvw-reel-bottom">
        <div class="pvw-reel-who">
          <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="26"></sf-avatar>
          <strong>{{ name() }}</strong>
        </div>
        <div class="pvw-reel-cap">{{ data().caption || 'Your caption appears here' }}</div>
        <div class="pvw-reel-audio">♪ {{ data().when }}</div>
      </div>
    </div>
  `
})
export class PvFbReel extends PvBase { }

/* -------------------------------------------------------------- YouTube */

@Component({
  selector: 'pv-yt-video',
  imports: [Avatar],
  template: `
    <div class="pvw pvw-yt">
      <div class="pvw-yt-thumb">
        @if (empty()) {
          <span class="pvw-need">Your video appears here</span>
        } @else if (video()) {
          <video [src]="media()" muted controls playsinline></video>
        } @else {
          <img [src]="media()" alt="">
        }
        <span class="pvw-yt-play">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 6.5l9 5.5-9 5.5z"/></svg>
        </span>
      </div>
      <div class="pvw-yt-info">
        <sf-avatar [src]="data().account?.pictureUrl" [name]="name()" [size]="36" [badge]="data().account?.platform"></sf-avatar>
        <div class="pvw-yt-meta">
          <strong class="pvw-yt-title">{{ data().title }}</strong>
          <span>{{ name() }} · {{ data().when }}</span>
        </div>
      </div>
    </div>
  `
})
export class PvYtVideo extends PvBase { }

@Component({
  selector: 'pv-yt-short',
  template: `
    <div class="pvw pvw-short">
      @if (empty()) {
        <div class="pvw-short-media pvw-need">Your video appears here</div>
      } @else {
        <div class="pvw-short-media">
          @if (video()) { <video [src]="media()" muted playsinline></video> }
          @else { <img [src]="media()" alt=""> }
        </div>
      }
      <span class="pvw-short-pill">Shorts</span>
      <div class="pvw-short-rail">
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 8a4.1 4.1 0 017.5 2.6C19.5 15.4 12 20 12 20z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg></span>
        <span><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></span>
      </div>
      <div class="pvw-short-bottom">
        <strong>@{{ handle() }}</strong>
        <span class="pvw-short-title">{{ data().title }}</span>
        <span class="pvw-short-audio">♪ original audio</span>
      </div>
    </div>
  `
})
export class PvYtShort extends PvBase { }
