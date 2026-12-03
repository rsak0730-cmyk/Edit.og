# SyncBeat Appearance & Renderer Update — Project Report

This report documents the **intent-based adaptation** of the 5-part SyncBeat
update onto the existing SONORA architecture. Parts 4 and 5 were written against
a different project layout (`src/glass/*`, a `@/` alias, `src/lib/settings`);
per the user's instruction (`7-adapt-to-your-repo-prompt.md`), those diffs were
**ignored** and the same intent was implemented on the real `OpticalEngine` /
`OpticalProvider` architecture. Parts 2 and 3 were treated as **reference only**:
the portable colour maths was kept verbatim (with imports re-pointed to real
modules), and `themes.css` was rewritten to map the reference's class names and
tokens onto SONORA's actual classes.

## Verification status

- `npm run typecheck` — **clean** (no errors)
- `npm test` — **51/51 pass** (40 server tests + 11 new appearance tests)
- `npm run build` — **succeeds** (CSS 53.22 kB / gzip 11.43 kB; JS 217.60 kB / gzip 68.91 kB)
- GLSL sanity check — all shaders balanced; every uniform the engine sets is
  declared in the shaders. The two previously-known glass-shader compile bugs
  (`uLightPos` vec3→vec2, `fres` scope) are **fixed**.
- `themes.css` is imported **last** in `src/main.tsx`.

## A. Renderer glitches fixed

1. **Theme-driven backdrop** — `OpticalEngine` now owns a `SceneTheme`
   (`setSceneTheme({ base, light })`) and `AccentColors` (`setAccents`). The
   background shader gained `uBase`, `uLightMode`, `uAccentA/B/C`: dark scenes
   add an additive accent glow, light scenes tint the board toward lifted
   accents. The glass shader gained `uLightMode`, which lifts the glass body to
   milk glass in light scenes (additive white wash — not a replacement for the
   refraction/reflection pass).
2. **Opaque canvas** — `QualityManager.detectWebGL2` now requests `alpha:false`;
   the glass pass uses `blendFuncSeparate(SRC_ALPHA, ONE_MINUS_SRC_ALPHA, ONE,
   ONE_MINUS_SRC_ALPHA)` so the canvas never turns partly transparent under glass.
3. **Stable surface registration** — `useGlassSurface` uses a stable callback ref
   (registers on mount / engine change, never per render), unregisters on
   unmount, passes the owning element to the engine, and the engine prunes
   surfaces whose element is no longer connected each frame.
4. **Cached framebuffer & uniforms** — the scene framebuffer is created once;
   uniform/attribute locations are cached via `ResourceManager.getProgram`
   (the engine reads cached `attribs`/`uniforms` instead of re-querying).
5. **Context-loss recovery** — `OpticalProvider` listens for
   `webglcontextlost`; the engine stops and the canvas is keyed by a generation
   counter so React remounts a fresh canvas and rebuilds the engine.
6. **"Glass: Off" is live** — `OpticalEngine.setRunning(on)` stops/starts the
   renderer; `App` wires `settings.glass !== 'off'` to it via an effect, so
   switching back on restarts it (not read once at boot).
7. **Backend base-URL helper** — `musicApi.ts` centralizes `API_BASE`; every
   fetch uses it with `credentials: 'include'` and try/catch (relative URLs
   fail inside the Android WebView, so the base is overridable via
   `VITE_API_BASE_URL`).
8. **Space-bar guard** — the global Space→play/pause shortcut in `App` is
   ignored when focus is on a `button`/`a`/`input`/`textarea`/`role=button` or
   a content-editable element.
9. **Single attribute writer** — `applyAppearance` (in `appearance.ts`) is the
   only place that writes `data-theme`, `data-fluid`, `data-scene`, `data-glass`
   on `<html>`. The provider writes only the separate `data-glass-renderer`
   renderer-state attribute.

## B. Themes

Three themes selected by `<html data-theme>`, driven by CSS custom properties
(`src/styles/themes.css`) plus targeted overrides for SONORA's real surface
classes:

- **liquid** (default) — iOS-style liquid glass over a pale iridescent sky.
  Scene base `#e6eff9`, pastel peach/violet/aqua aurora, text `#0f1b2d`,
  accent `#3b82f6`. Translucent white gradients, 1px white edge, inset specular
  highlight, soft blue cast shadow, `backdrop-filter: blur(22px) saturate(185%)`
  — **only on this theme**, off for Glass Lite/Off, reduced transparency, and
  unsupported browsers. The WebGL engine remains the real glass renderer.
- **porcelain** — the existing SONORA dark look, unchanged (only motion tokens
  added).
- **ember** — dark gunmetal `#1b1c20`, text `#f4e9e4`, accent `#e8997f`
  (rose gold), copper-rimmed raised/sunken surfaces, warm glow on primary
  buttons.

## C. Appearance settings screen

A **Settings** page (added to the sidebar/profile navigation) hosts the
**AppearanceStudio**: theme picker (3 cards), text colour, background colour,
accent colour (native `<input type="color">`, each with Reset), text visibility
slider 50–100%, glass body 30–100%, glass softness 0–40px, animation style
(lively / smooth / off), a live WCAG contrast readout that shows "Low contrast"
under 4.5:1, and a "Reset colours and glass" button. Also on the Settings page:
a Glass on/lite/off segmented control and a Quality low/medium/high control.

Behaviour: persisted in the `useSettings` store (localStorage, validated on
load); switching theme clears custom colours; a custom background with no
custom text auto-picks readable ink; the renderer scene colour follows the
chosen background (`sceneBase`); artwork colours are blended into light themes
at ~40% (`blendAccents`) so a cover cannot wash out text.

## D. Motion

- **Page change** slides in from the right (forward) / left (back) — opacity +
  translate only, `animation-fill-mode: backwards` (never forwards), on a
  keyed `.route` wrapper.
- **Cards** rise in a short capped stagger (`riseIn` on `.music-card`,
  `.playlist-card`, `.library-card`, `.mood-tile`, `.hero-panel`,
  `.upgrade-card`, `.search-box`).
- **Sheets, player, mini player, toasts** spring in via `linear()` spring
  easing with a `cubic-bezier` fallback.
- **Press-scale** on buttons/cards (scoped to liquid/ember, off for fluid "off").
- Everything collapses to 1ms for `prefers-reduced-motion` and animation style
  "Off".

## Files changed / created

### New files

- `src/lib/settings.ts` — settings store (theme, colours, glass, animation,
  quality), localStorage-persisted, validated on load.
- `src/lib/appearance.ts` — pure themes + colour maths (hex/rgb/mix/luminance/
  contrast/readableOn) + `resolveAppearance` / `blendAccents` / `sceneBase` /
  `appearanceVars` / `applyAppearance`. Single writer of `data-theme`/`data-glass`.
- `src/lib/useAppearance.ts` — React hook wiring appearance to `<html>` and the
  OpticalEngine (`setSceneTheme` / `setAccents`).
- `src/lib/useArtAccents.ts` — samples a track's artwork into three accent
  masses for the renderer scene.
- `src/components/AppearanceStudio.tsx` — the appearance controls UI.
- `src/styles/themes.css` — motion tokens, three theme token blocks + surface
  overrides, degradation rules, appearance-studio styles (imported last).
- `tests/unit/appearance.test.ts` — 11 colour-maths / theme tests (node:test).

### Modified files

- `src/App.tsx` — Settings page, `useSettings` + `useAppearance` wiring, glass
  on/off + quality live effects, space-bar guard, keyed `.route` slide wrapper.
- `src/main.tsx` — imports `themes.css` **last**.
- `src/graphics/engine/OpticalEngine.ts` — `AccentColors`/`SceneTheme` types,
  `setSceneTheme`/`setAccents`/`setRunning`/`handleContextLost`, opaque
  `blendFuncSeparate`, theme + accent uniforms, plate pruning, cached attribs,
  dispose guard.
- `src/graphics/engine/QualityManager.ts` — `alpha:false` context request.
- `src/graphics/context/OpticalContext.tsx` — keyed canvas for context-loss
  recovery, `data-glass-renderer` attribute, exposes `setRunning`/`setSceneTheme`
  /`setAccents`, engine via state for surface adoption.
- `src/graphics/hooks/useGlassSurface.ts` — stable callback ref, element
  passing, adoption on engine change.
- `src/graphics/shaders/background.ts` — `uBase`/`uLightMode`/`uAccentA/B/C`,
  light-vs-dark scene modes.
- `src/graphics/shaders/glass.ts` — `uLightMode` milk-glass lift; **fixed the
  two compile bugs** (`uLightPos.xy`, hoisted `fres`).
- `src/components/GlassSurface.tsx`, `GlassButton.tsx`, `GlassDock.tsx`,
  `GlassSlider.tsx` — callback-ref cast fix; `GlassButton.id` now optional
  (auto-generated via `useId`).
- `src/services/musicApi.ts` — centralized `API_BASE` helper, `credentials`,
  try/catch on every fetch.
- `package.json` — `test` script now runs `tests/unit/*.test.ts` too.
- `docs/SYNCBEAT_APPEARANCE_UPDATE.md` — this report.

## What could not be verified

- **Live GPU rendering / visual appearance**: the sandbox has no browser or
  GPU, so the WebGL shaders could not be compiled against a real GL context or
  screenshotted. The two known shader compile errors were fixed and a static
  brace/uniform check passes, but actual on-screen glass appearance is unverified.
- **Live provider playback**: music APIs are unreachable in the sandbox; the
  backend adapters remain proven by fixtures only. No live provider response was
  tested.
- **Context-loss recovery in a real browser**: the keyed-canvas rebuild path is
  implemented and typechecks, but could not be exercised without a browser that
  can force a `webglcontextlost` event.
- **Android WebView base-URL behaviour**: the relative-URL fix is implemented
  (centralized `API_BASE` + `VITE_API_BASE_URL` override), but actual WebView
  resolution could not be tested here.
