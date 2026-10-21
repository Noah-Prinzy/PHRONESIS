# App flow, UI and UX: the brief

How Phronesis should feel as you move through it, on the web app now and the mobile app next. Part 1 is the
standard we hold ourselves to; part 2 is the audit of the web app against it, ranked by how much a driver
would feel each flaw.

Phronesis is voice-first and used in a car: often one-handed, glanced at, in bright sun or at night, on a
mid-range Android phone over a patchy connection. Everything below leans that way: calm motion, big
targets, nothing that waits for the network without saying so.

## Sources

Studied October 2026. Patterns and principles only, unless a line says code was borrowed.

| Source | What we took | Licence |
| --- | --- | --- |
| [shadcn/ui](https://ui.shadcn.com) (Dialog, Sheet, Drawer, Skeleton, Empty, Toast, Spinner source; dark-mode guide) | Overlay timings (dialog 200 ms fade + zoom 95→100; sheet 500 ms in / 300 ms out, `ease-in-out`); the `data-starting-style` / `data-ending-style` pattern our Base UI sheet already uses; `Skeleton` = `animate-pulse` block in `bg-muted`; `Empty` = icon + title + one line + one action; `disableTransitionOnChange` on theme switch. | MIT. Our `components/ui` already derive from it. |
| [Astro view transitions](https://docs.astro.build/en/guides/view-transitions/) | Crossfade old/new view (Astro's default fade: out ≈90 ms ease-in, in ≈210 ms ease-out, slightly overlapped); `transition:persist` = keep the persistent thing (our voice line, his voice) alive across views; reset scroll on forward navigation, restore it on Back; all animation off under `prefers-reduced-motion`. | MIT (docs). No code copied. |
| [HTML5 UP](https://html5up.net) (Dimension demo CSS) | The `is-preload` guard: no transitions or animations run until the page has loaded, so nothing animates from its unstyled state; staggered entrance (header blurs in, then content); a single house timing (0.325 s ease-in-out) used everywhere. | CC BY 3.0: credit required if code is used. **No code copied**, so no credit line is needed in the app. |
| [Unicorn Studio](https://www.unicorn.studio) (home, Events, Performance and Embed docs) | Motion that answers the user: *appear*, *hover*, *mousemove* events with momentum and spring rather than fixed tweens; one decisive easing (`cubic-bezier(0,0,0,1)`, i.e. fast start, long settle) and short UI durations (0.1–0.3 s); a marquee that becomes a plain scroller under reduced motion. Performance: render fewer pixels (cap DPR at 1–1.5, scale soft layers down), cap ambient scenes at 30 fps, pause rendering off-screen, lazy-load below-the-fold scenes, keep WebGL contexts few (8 per page on Android). Signed in: the editor's easing set is the classic Penner family plus damped springs written as `1 − e^(−k·t)·cos(ω·t)` (no physics library); the templates gallery shows dozens of effects as pre-rendered muted videos (`preload="metadata"`) over dark placeholder tiles instead of live WebGL per tile, and filters by chip. | Site/docs: all rights reserved. `unicornstudio.js` on GitHub has no licence, so nothing copied. |
| [Manus](https://manus.im) | A whole first screen given to one serif question and one input; everything else waits below. The same shape as our Home (his greeting + the voice line). | Proprietary. Look only. |
| [PrebuiltUI](https://prebuiltui.com), [ReactJS Templates](https://reactjstemplates.com), [FreeHTML5](https://freehtml5.co) | Mostly marketing-page templates (Tailwind, Framer Motion `whileInView` staggers). Useful mainly as what *not* to do inside an app: scroll-triggered entrance animation on every block slows a tool down. | PrebuiltUI: free to use. Nothing copied. |
| [Mobbin](https://mobbin.com) | Left out (it blocks automated browsing with a 403). Onboarding/empty-state notes below come from Material and HIG instead. | — |
| Material 3 motion, Apple HIG, Nielsen's 10 heuristics | Durations, easing roles, touch targets, system status, error recovery. | Guidelines. |

## Part 1: what makes a flow feel smooth

### 1. Continuity over replacement
- **One room.** Intro, onboarding and Home share the same room (`.ph-room`), the same header height and the same
  voice line, so moving between them is a change of words, not of place. Keep it that way: anything that
  persists (header, voice line, his voice, the hologram) must not re-mount or jump when the view changes.
- **Overlays come from where they were opened.** Account slides from the right (its button is top right);
  Show and Conversations rise from the bottom on phones (where the thumb is), from the right on wide screens.
  They leave the way they came.
- **Shared elements.** When one thing becomes another (the intro's drop becoming the voice line; a card becoming
  the hologram), it should visibly travel or morph, never disappear and reappear. Prefer the View Transitions
  API (`document.startViewTransition`, `view-transition-name`) for same-document changes where the browser
  supports it, with an instant swap as the fallback.
- **Theme continuity.** The hologram turns Home dark. That change should be a crossfade (≈400 ms), not a cut.

### 2. Timing and easing (house values)

| Use | Duration | Easing |
| --- | --- | --- |
| Press feedback, hover, colour | 100–150 ms | `ease-out` |
| Small element in/out (error line, chip, tray item) | 150–200 ms in, 120–150 ms out | in `cubic-bezier(0,0,.2,1)`, out `cubic-bezier(.4,0,1,1)` |
| Sheet / panel | 300 ms in, 200–250 ms out | `cubic-bezier(.22,.8,.26,1)` (Home already uses this for Account) |
| Full-screen takeover (camera, hologram) | 300–400 ms fade | `ease-out` in, `ease-in` out |
| Crossfade between views | out 90–120 ms, in 200–250 ms, overlapped | as above |
| His words (`.ph-word`) | 380 ms, staggered with his voice | `ease-out` |

Rules: exits are faster than entrances (people wait for what's coming, not for what's going); one curve per role
across the app; nothing in the UI over 500 ms except the intro and his presence, which are performance, not chrome.

### 3. Never a blank or a wrong answer while waiting
- **Skeleton, not empty state, while loading.** "No car yet" shown for 300 ms before the car arrives is a lie the
  user reads. Keep `null` (not loaded) separate from `[]` (loaded, empty). Skeletons match the final layout's size
  so nothing shifts when content lands.
- **Feedback within 100 ms of every tap.** If an action takes time (sign-in code, saving a number, opening a past
  conversation) the control shows it (spinner in the button, pressed row) and ignores repeat taps.
- **Optimistic where it's safe.** Theme, voice and settings switches change at once and roll back on failure.
  Sending a message shows your words immediately (Home already does this).
- **Empty states** say what this is, why it's empty and what to do next, in one line, with the next action as a
  button where there is one (shadcn's `Empty` shape).
- **Errors** appear next to what failed, in plain words, with a way out (try again, change email). They animate
  in gently and never shift the control you're about to tap.

### 4. Focus, scroll and keyboard
- Opening an overlay moves focus into it; closing returns focus to the button that opened it (Base UI dialogs
  do this; custom overlays like the camera must too).
- `Esc` closes the topmost layer, one layer per press. Every full-screen layer (camera, hologram, intro) obeys it.
- Going deeper in a panel (a past conversation) and coming back restores the list's scroll position and focus.
- Typing never triggers shortcuts (`d` for theme already checks this).
- Inputs that open with the keyboard use `autoFocus` only when the user just asked for them.

### 5. Touch, safe areas and small screens
- Targets at least 44×44 px (HIG; Material says 48 dp). Small visual controls (a ✕ on a thumbnail) get an
  invisible larger hit area.
- `viewport-fit=cover` plus `env(safe-area-inset-*)` padding on anything pinned to the top or bottom, so the
  voice line clears the home indicator and the header clears the notch. Use `svh`/`dvh`, never `100vh`.
- Set `theme-color` for both schemes so the browser chrome matches the room.
- Test at 375 px wide, with a long name and a long car description.

### 6. Reduced motion
`prefers-reduced-motion: reduce` keeps meaning and drops travel: fades stay (short), slides/zooms/blur/parallax
become instant or opacity-only, the intro is skipped, the hologram jumps between steps. Never remove feedback
(a pressed state, a spinner) under reduced motion, only movement.

### 7. Performance as UX (from Unicorn Studio)
- WebGL: cap device-pixel ratio at 1.5 (done), render soft layers at reduced resolution, cap idle/ambient frames
  at 30 fps, stop the loop when hidden or off-screen, and load the 3D code only when first needed (done).
- Animate only `opacity`, `transform` and `filter`; never width/height/top in a loop.
- No animation before first paint (HTML5 UP's preload guard): the first frame is the finished layout.

### 8. Onboarding and first run
- One question per screen, asked by him, answered right under his words (already the shape of ours).
- Every step can be undone or changed (change email, give number later).
- Progress is felt, not counted: each answer immediately leads to his next line.
- The first Home screen offers two concrete starts (the suggestion buttons) so a new user is never facing a blank.

### 9. Mobile app (Expo) carries the same rules
Same house timings (Reanimated `withTiming` with the curves above, or `withSpring` damping ≈20 for sheets),
safe-area insets from `react-native-safe-area-context`, 48 dp targets, `AccessibilityInfo.isReduceMotionEnabled`
in place of the media query, haptics on press for the voice line.

## Part 2: audit of the web app (21 October 2026)

Tested every route and overlay at 375×812 and desktop, light and dark, signed in with a local test account.
Replies came from a stand-in engine (the AI engine wasn't running), so speech-to-text and his real voice
weren't exercised. Ranked by how much a driver would feel it. ✅ = fixed on branch `claude/competent-kirch-42fcf8`.

| # | Where | Flaw | Status |
| --- | --- | --- | --- |
| 1 | Home, over the hologram (phones) | The floating card sheet sat **on top of his captions**: text over text, unreadable. The collapsed "peek" also showed the bottom of the card (its basis line) instead of its headline, because `flex-col-reverse` clips from the top. See `flow-screens/cards-over-car-before.png` / `-after.png`. | ✅ Captions keep clear of the sheet; the sheet lists newest first and clips from the bottom, so the headline shows. |
| 2 | Account | "No car yet" and "Nothing booked" **flashed up as facts** before the real car and bookings arrived, then the layout jumped (car photo). | ✅ Not-loaded is kept apart from empty; skeletons the size of the content. |
| 3 | Conversations | "Earlier" was blank until the list arrived; tapping a past conversation **did nothing visible** until it loaded (and you could tap again); Back from one lost your place in the list. | ✅ Skeleton rows; the tapped row shows a spinner and ignores repeat taps; Back restores scroll and focus to that row. |
| 4 | Hologram | Appeared and disappeared as a **hard cut** between the light room and the dark car room. | ✅ Fades in (350 ms) and out (250 ms) while the room returns. |
| 5 | Bottom sheets (Conversations, Show on phones) and every Sheet | Only nudged 40 px while fading, so a sheet didn't read as rising from the edge your thumb is on; overlay and panel used different timings; no room for the home indicator. | ✅ All sheets travel fully from their edge (300 ms in, 200 ms out, house curves), overlay in step, bottom safe-area padding; reduced motion = fade only. Account's one-off override folded into the shared Sheet. |
| 6 | Notch / home bar | No `viewport-fit=cover`, so `env(safe-area-inset-*)` (already used by the floating cards) was always 0; header and voice line weren't padded for it; no `theme-color`. | ✅ Viewport export with `viewportFit: "cover"` and light/dark `themeColor`; Home, Onboarding, Account, Camera and the intro's Skip pad for the insets. |
| 7 | Onboarding | Submit buttons only greyed out while sending a code / signing in: on a slow connection **the tap looked ignored**. | ✅ Spinner in the button, `aria-busy`. |
| 8 | Home after a failed try | His greeting **replayed** word by word and the suggestions waited 1.1 s again, so the error felt like a reload. | ✅ Already said, so it's simply there; suggestions return at once. |
| 9 | Home first visit | The two suggestions popped in **before** his greeting had been said. | ✅ They rise in after it (and reserve their space, so nothing shifts). |
| 10 | Camera | No `Esc`; focus stayed behind it on Home; it cut in from nothing; mode tabs were 36 px tall; top and bottom bars ignored the notch and home bar. | ✅ `Esc` closes, focus moves to ✕ and returns after, fades in, 44 px tabs, safe-area padding. (Live camera not exercised: it needs a permission prompt.) |
| 11 | Errors and notes | Appeared abruptly (read as a glitch). | ✅ Ease in (200 ms); onboarding errors are `role="alert"`. |
| 12 | Onboarding → Home | Home's header buttons popped in where onboarding had none. | ✅ They fade in on arrival. |
| 13 | Touch targets | Tray "remove" ✕ was 24 px; onboarding "Send a new code / Change email / Later" were 36 px. | ✅ 44 px hit areas (the ✕ keeps its small look). |
| 14 | Reduced motion | Auto-scroll to his latest words always animated. | ✅ Instant under reduced motion. |

Checked and already good: the intro → onboarding → Home room continuity; Account opens at `/account` and Back
closes it with focus returned to its button; Esc closes one layer at a time; theme changes don't animate
(`disableTransitionOnChange`); the voice carousel; `/demo`.

### Left for later
- **Onboarding steps swap instantly** (his previous line and the answer field vanish together). A short crossfade
  (90 ms out, 200 ms in) between steps would match the brief; it needs the step change to wait for the fade.
- **Page-to-page crossfades with the View Transitions API** (`document.startViewTransition`) for onboarding → Home
  and the hologram's arrival, once Safari support is broad enough to rely on.
- **Drag to dismiss** for bottom sheets (Base UI's Drawer supports swipe); until then they have no grab handle,
  on purpose, so they don't promise a gesture they lack.
- At 375 px the email field and its "Send code" button share a row, so a long address scrolls inside the field.

## Part 3: the phone app (first test build)

`frontend/mobile/App.tsx` now carries the brief to Android: the same room, his greeting word by word
(380 ms per word, decelerating), the suggestions rising in after it, a breathing voice line at the thumb that
lifts with a light haptic on press, safe-area insets, 48 dp targets, `AccessibilityInfo` reduced motion (all
motion off), and the splash held until the fonts load so the first frame is the finished room. It reads only
`/health` from production (through `phronesis-web.vercel.app`). The second build adds sign-in by email code
(Better Auth's Expo client; the session cookie lives in SecureStore and goes with each request by hand) and a
typed conversation: he answers aloud through `/speak`, sentence by sentence, his captions timed to his voice.
Voice input and Google sign-in come next.

Building the APK locally on Windows (no Expo account needed):

```bash
cd frontend/mobile && CI=1 npx expo prebuild --platform android --no-install
cd android && ./gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a --continue
# ^ from the real path: codegen needs it; the C++ step then fails on Windows' 260-character limit
subst P: <repo root>
cd /p/frontend/mobile/android && ./gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a
# ^ from the short drive: picks up the generated code and compiles the C++
```

The APK lands in `android/app/build/outputs/apk/release/app-release.apk`, signed with the debug key (fine for
testing, not for the Play Store).
