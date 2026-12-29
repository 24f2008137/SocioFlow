# FIXES.md — Publishr UI upgrade

Running log of each phase: what was changed, what broke, how it was fixed, and how it was verified.
Builds: frontend `npm run build` (Angular), backend `dotnet build` — see notes per phase.

---

## Phase 1 — Caption in the post-history API

**Goal.** `GET /api/posts` returns the caption (from `Content`) plus media, account, creator and
status for every job, including scheduled posts.

**Trace.** `GET /api/posts` → `PostEndpoints.List` in `backend/Posts/PostJobs.cs` → response class is
the anonymous object produced by `PostEndpoints.View(JobRow, PostQueue?, IReadOnlyDictionary<string,
AccountBrief>, IReadOnlyDictionary<string,string>)`. `JobRow` is hydrated by `sp_job_list`.

**Schema (applied — see `migrations/20261229_phase1_post_history.sql`).**
- `publish_jobs`: new nullable `caption`, `media_url`, `media_type`, `thumbnail_url`,
  `created_by_user_id` — backfilled from `request_json` (no data deleted).
- `social_accounts.account_type` enum (`Profile`/`Page`/`Channel`), backfilled: YouTube→Channel,
  Facebook→Page, else Profile.
- `feedback` table for the Phase-2 feedback endpoint.
- Procedures re-created: `sp_job_add` (9 params incl. caption/media/creator), `sp_job_list` (all new
  fields + `request_json`), `sp_job_get`, `sp_social_list_accounts` (returns `AccountType`),
  `sp_social_save_account` (accepts `p_account_type`).

**Fixes during the phase.**
- MySQL has no `CREATE OR REPLACE PROCEDURE` → used `DROP PROCEDURE IF EXISTS` + `CREATE PROCEDURE`
  inside a `DELIMITER //` block.
- `PostContent.Caption` was added to the publisher and then **reverted** — the caption belongs on the
  job row, not on the per-publish content object. `git diff` for `ISocialProvider.cs` is clean.
- PowerShell has no `<` redirect → applied scripts with `cmd /c "mysql … < file"`; `DELIMITER`
  sections sliced starting at the `DELIMITER //` line preceding the section marker.

**Verified.** `CALL sp_job_list(...)` returns every new column; `account_type` shows
Page/Profile/Channel; backend compiles clean (`dotnet msbuild /t:Compile`, exit 0).

---

## Phase 2 — App shell, command palette, feedback, docs

**Goal.** Collapsible icon sidebar (Home, Connections, Posts, API keys, Settings + user block),
top bar with page title / Ctrl-Cmd+K search / Feedback / Docs, command palette, feedback popover,
`/docs` placeholder. Dashboard page and menu item removed (`/` → Home).

**Changed.** `app.ts`, `app.html`, `app.routes.ts` rewritten; new `command-palette.ts`,
`docs.ts`; `backend/Api/DocsFeedback.cs` (`GET /api/docs` anonymous placeholder +
`POST /api/feedback`), registered in `Program.cs`; `GET /api/auth/me` now returns `name`/`email` for
the sidebar user block.

**Fixes during the phase.**
- Palette rendered icons via `[innerHTML]` → replaced with an `@switch` on an icon key (no raw HTML
  injection).
- Palette `Escape` bubbled to the shell and could close the drawer behind the palette → palette host
  listener now calls `stopPropagation()` for handled keys.
- Shell loaded `/api/auth/me` only on auth pages (inverted condition) → fixed to load it whenever the
  user is *not* on login/signup/verify.
- `⌘ K` hint hard-coded → shows `Ctrl K` off macOS (`kHint` in `app.ts` / `command-palette.ts`).
- Ctrl/Cmd+K on the login screen no longer opens a palette that is not rendered there.
- Feedback popover gained a full-screen `.pop-veil` so a click outside closes it.

**Verified.** `npm run build` clean; `ng test` 2/2 pass (brand + create still render).

---

## Phase 3 — Home setup card + Connections table

**Goal.** Home = centered "Set up Publishr" card with a step timeline built from real API data.
Connections = table with avatar/platform badge, type, status, connected date and a "…" menu.

**Changed.** `home.ts` rewritten (steps read `/api/accounts` + `/api/posts`; loading skeletons, no
posts yet → CTA, error-safe), `accounts.ts` rewritten (search, reconnect banner, per-row menu:
Refresh profile / Reconnect / Disconnect, empty & error states), new `platform.ts`
(`sf-platform` inline SVG marks, `sf-avatar` with person-icon fallback + platform badge).

**Fixes during the phase.**
- `sf-avatar` referenced `platformKey()` and `<sf-platform>` without declaring them → exposed
  `key` as a class member and added `imports: [PlatformIcon]`; broken-picture recovery now resets via
  `effect()` when `src` changes.
- Connect popup never closed itself → backend callback now redirects to
  `/accounts?connected=N&popup=1` and the page calls `window.close()` for that flag.

**Verified.** Frontend build + tests pass; avatars/handles/types come from
`sp_social_list_accounts` (all columns confirmed present).

---

## Phase 4 — Posts grid

**Goal.** 3-column card grid (2 tablet, 1 mobile) with toolbar: search, platform filter, status
filter, sort, grid/list toggle, Create post. Pin and retry kept.

**Changed.** `history.ts` rewritten: `post-grid` cards (avatar + platform badge, status badge,
thumbnail/video play overlay, 3-line caption clamp, date + creator, copyable ID chip, account chip),
pin section, `…` menu (Copy ID / Pin / Retry / Cancel schedule / Publish draft / Delete draft),
list-view toggle, loading skeletons, error retry, empty states, auto-refresh while jobs are running.

**Fixes during the phase.**
- `status()` signal did not exist (the signal is `filter()`) → TS2339 in the template, fixed.
- `*ngTemplateOutlet` needed `NgTemplateOutlet` import → added.
- Video branch of the thumbnail used an invalid `@if … as` on a possibly-null expression → restructured
  to `@if (isVideo(job)) { … } @else { … }`.

**Verified.** Build clean, no template errors.

---

## Phase 5 — Create-post right drawer

**Goal.** Sliding right drawer: X/Esc close with unsaved-changes warning, round greyed-out account
avatars (real pictures + platform badges) with search/reset, drag-drop media, per-platform caption
rows with live character counts, Now / Schedule / Draft.

**Changed.** `new-post.ts` rewritten as a modal drawer component (`drawer-veil` + `.drawer`);
`CreatePostRequest` gained `Captions` (per-platform map) and `Draft`; `PostJobs.cs` validates
captions-or-media, saves the job with `status='Draft'` without queueing, applies per-platform caption
overrides in the worker (`PostEndpoints.CaptionKey`), and lets **Retry** publish a draft.

**Fixes during the phase.**
- `visibleAccounts` computed was closed with `};` instead of `});` → TS1005, fixed.
- Shell `Escape` could close a dirty drawer without asking → `drawerDirty` signal exported from
  `new-post.ts`; both the drawer's own Esc handler and the shell fallback confirm before closing.
  The drawer also refuses to close while an upload is in flight, and `beforeunload` warns on refresh.
- Empty per-platform rows would have posted nothing → typing in one row mirrors into untouched rows
  ("one caption until you customize"), and `Content` is sent as `null` so each platform row is the
  source of truth (server falls back to `Content` for older clients).
- **Quota bug found in SQL:** `sp_job_add` counted drafts against the monthly post quota because
  drafts also have `publish_at IS NULL` → new migration `migrations/20261229_phase2_composer.sql`
  re-creates `sp_job_add` so only `Draft` status skips quota (Queued/Scheduled behave as before).
  Applied and verified via `SHOW CREATE PROCEDURE`.
- `CaptionKey` was added to `PostEndpoints` but called from `PostWorker` → CS0103; made it public and
  qualified the call.

**Verified.** Frontend build + 2/2 tests; backend compiles clean.

---

## Phase 6 — Per-platform live previews

**Goal.** Right side of the drawer shows live previews for Instagram, Facebook and YouTube —
"Select accounts to see previews" when nothing is selected, and **no invented likes/comments**.

**Changed.** Preview column inside the drawer: Instagram square-media card (avatar, handle, media,
caption), Facebook feed card (avatar, "Now", caption, media), YouTube card (16:9 thumbnail with play
badge, title = first caption line, channel name). All data is real: account picture/handle from
`/api/accounts`, media from the local object URL, captions from the rows. No engagement numbers
anywhere.

**Fixes during the phase.** Preview frames stacked below the form under 1100px and the drawer goes
full-width under 700px, so 1366×768 and smaller never scroll sideways.

**Verified.** `npm run build` clean; `ng test` 2/2.

---

## Build status at end of run

- **Frontend:** `npm run build` → success (only the pre-existing `qrcode` CommonJS warning);
  `ng test` → 2/2 pass.
- **Backend:** full `dotnet build` → **0 errors** after stopping the running app (the first attempt
  failed only at the copy step — MSB3027/MSB3021 — because `SocioFlow.exe` locked its own output).
  The app was restarted afterwards with the Development profile
  (`ASPNETCORE_ENVIRONMENT=Development`, `https://localhost:7034`), PID 16908.
- **Smoke-tested live:** `GET /api/docs` → `{"status":"coming-soon",…}`; `POST /api/feedback`
  without a session → 401 (auth required, as designed).
- **Database:** both migrations applied (`20261229_phase1_post_history.sql`,
  `20261229_phase2_composer.sql`); no data deleted.


---

## UI spec run (5 steps) — 2026-12-29

Baseline + Step 1 `84ccba6` · Step 2 `78f717a` · Step 3 `f1752c5` · Step 4 `381d007` · Step 5 `2e0a128`.
All commits local only, nothing pushed.

- **Step 1 — rename:** every user-visible "SocioFlow" is now "Publishr" (tab title, emails incl.
  recovery/OTP, authenticator label, Swagger title, UI copy). Kept as-is per spec: folders, namespaces,
  DB/config keys, token issuer/audience, encryption strings, OAuth URLs, `SocioFlow.exe`, README.
- **Step 2 — landing:** signed-out visitors at `/` get the public Publishr landing page (hero, supported
  platforms, features, Sign in / Get started); signed-in users get the app Home. `HomeGate` probes
  `/api/auth/me`; the shell hides its chrome while the landing is up.
- **Step 3 — composer:** toolbar (account search, platform filter, Reset), one horizontal row of round
  avatars greyed until selected, compact media box (Image/Video buttons + drag-drop), ONE caption box
  (no link field, no big dropzone), Schedule/Now/Draft row, full-width bottom button, unframed sections.
- **Step 4 — per-account settings:** one collapsed row per selected account (platform icon, char count,
  handle, avatar) expanding to that account's options — FB/IG: Feed/Story/Reel + first comment +
  "Write a different caption"; IG: collaborators (max 3) + AI label; YT: Video/Short + title + visibility
  + different-caption toggle. Unfit types are disabled with the reason (needs image/video, Reel needs a
  video, Story ≤60 s, Short ≤3 min). Options ride on `PostTarget.Options` in `request_json`, so the
  worker applies them for scheduled posts, drafts and retry; per-account shape (story vs feed), caption
  (account id overrides platform key), title/privacy are resolved per target. IG: reel guard,
  collaborators + `ai_label`, best-effort first comment. FB: Reels via `/video_reels` three-phase
  upload, best-effort first comment. New scopes for new connections: `instagram_manage_comments`,
  `pages_manage_engagement`.
- **Step 5 — preview:** ONE preview at a time — avatar tabs + left/right arrows, textured backdrop with
  faded placeholder posts above/below, centered phone-width card, footer with the selected time and that
  account's char count. Separate component per platform AND post type (`frontend/src/app/previews.ts`):
  FB grey feed gaps + page header + Like/Comment/Send/Share; IG white feed + heart/comment/repost/share/
  bookmark; Story/Reel full-height 9:16 with their own overlays; YT video card + Shorts layout. Real
  avatar/name/media/caption from the composer; IG/FB without media say the post needs an image or video;
  no invented likes or comment counts anywhere.

**Verified at the end of the run:** `npm run build` clean (only the pre-existing `qrcode` warning);
`ng test` 2/2; full `dotnet build` 0 errors after stopping the app; bundle warning budget raised
500 → 550 kB for the preview components.

**Could not be done:** `SOCIOFLOW_SPEC.md` does not exist anywhere in the repo (rules were taken from
the prompt); `docs/design/` screenshots and the chat-pasted images are not on disk, so steps 2–5 were
implemented from the written spec text alone — visual details may differ from the mockups.
