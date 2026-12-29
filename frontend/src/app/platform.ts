import { Component, computed, effect, input, signal } from '@angular/core';

/* --------------------------------------------------------------------------
   Platform helpers — every component reads its limits and shapes from here
   -------------------------------------------------------------------------- */
const LIMITS: Record<string, number> = {
  instagram: 2200,
  facebook: 63206,
  youtube: 5000,
  x: 280,
  tiktok: 2200,
  linkedin: 3000
};

export function platformKey(platform?: string | null): string {
  const p = (platform ?? '').toLowerCase();
  if (p.includes('insta')) return 'instagram';
  if (p.includes('face')) return 'facebook';
  if (p.includes('you') || p.includes('tube')) return 'youtube';
  if (p.includes('tik')) return 'tiktok';
  if (p.includes('linked')) return 'linkedin';
  if (p === 'x' || p.includes('twitter')) return 'x';
  return p || 'social';
}

export function charLimit(platform?: string | null): number {
  return LIMITS[platformKey(platform)] ?? 3000;
}

export function isVideoType(type?: string | null): boolean {
  return (type ?? '').startsWith('video');
}

export function platformLabel(platform?: string | null): string {
  const key = platformKey(platform);
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/* --------------------------------------------------------------------------
   Inline platform marks — no icon library, one source of truth
   -------------------------------------------------------------------------- */
@Component({
  selector: 'sf-platform',
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" [attr.aria-label]="label()">
      @switch (key()) {
        @case ('instagram') {
          <rect x="3" y="3" width="18" height="18" rx="5"/>
          <circle cx="12" cy="12" r="4"/>
          <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none"/>
        }
        @case ('facebook') {
          <path fill="currentColor" stroke="none"
                d="M13.5 21v-8h2.7l.4-3.1h-3.1V7.9c0-.9.25-1.5 1.55-1.5H16.7V3.6c-.3-.04-1.3-.13-2.47-.13-2.45 0-4.13 1.5-4.13 4.24V9.9H7.4V13h2.7v8z"/>
        }
        @case ('youtube') {
          <rect x="2.5" y="5.5" width="19" height="13" rx="4"/>
          <path fill="currentColor" stroke="none" d="M10.2 9.2l5.4 2.8-5.4 2.8z"/>
        }
        @case ('tiktok') {
          <path d="M14 4v9.6a3.4 3.4 0 11-2.6-3.3"/>
          <path d="M14 4c.4 2.2 2 3.7 4.3 3.9"/>
        }
        @case ('linkedin') {
          <rect x="3" y="3" width="18" height="18" rx="3"/>
          <path d="M7.5 10.5V17M7.5 7.4v.1M11.5 17v-3.6c0-1.2.9-2.1 2.1-2.1s2.1.9 2.1 2.1V17"/>
        }
        @case ('x') {
          <path d="M4 4l7.4 9.6L4.4 20M20 4l-7.3 7.6L20 20"/>
        }
        @default {
          <circle cx="12" cy="12" r="9"/>
          <path d="M3.5 9h17M3.5 15h17M12 3c2.5 2.6 2.5 15.4 0 18M12 3c-2.5 2.6-2.5 15.4 0 18"/>
        }
      }
    </svg>
  `
})
export class PlatformIcon {
  platform = input<string | null | undefined>('');
  label = input('');
  key = computed(() => platformKey(this.platform()));
}

@Component({
  selector: 'sf-avatar',
  imports: [PlatformIcon],
  template: `
    <span class="sf-avatar" [style.width.px]="size()" [style.height.px]="size()" [class.with-badge]="!!badge()">
      @if (shown()) {
        <img [src]="shown()" [alt]="name()" (error)="broken.set(true)">
      } @else {
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="8.4" r="3.7"/>
          <path d="M4.8 20a7.2 7.2 0 0114.4 0"/>
        </svg>
      }
      @if (badge(); as platform) {
        <span class="sf-avatar-badge" [attr.data-platform]="key(platform)">
          <sf-platform [platform]="platform"></sf-platform>
        </span>
      }
    </span>
  `
})
export class Avatar {
  src = input<string | null | undefined>(null);
  name = input('');
  size = input(36);
  badge = input<string | null | undefined>(null);
  broken = signal(false);
  shown = computed(() => {
    const url = this.src();
    return url && !this.broken() ? url : null;
  });

  readonly key = platformKey;

  constructor() {
    // a new picture gets a fresh chance after a broken one
    effect(() => { this.src(); this.broken.set(false); });
  }
}
