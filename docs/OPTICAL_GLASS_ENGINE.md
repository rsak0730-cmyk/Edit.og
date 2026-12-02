# SONORA — Optical Glass Engine

A real-time WebGL2 / GLSL optical-glass rendering engine for the SONORA frontend,
inspired by the visual language of Vision Pictures. It renders physically-plausible
glass surfaces — real-time refraction, chromatic dispersion, Fresnel reflections,
GPU frosted glass, liquid distortion, and six 3D glass materials — entirely on the
GPU. **No CSS `backdrop-filter` is used anywhere.**

## Architecture

```
src/graphics/
├── engine/
│   ├── OpticalEngine.ts    # Core render loop: background + glass passes, scissor-clipped surfaces
│   ├── Renderer.ts         # WebGL2 drawing primitives (fullscreen quad, scissor, texture binding)
│   ├── ResourceManager.ts  # Shader program cache, texture/framebuffer tracking, GPU cleanup
│   └── QualityManager.ts   # LOW/MEDIUM/HIGH profiles, WebGL2 detection, device classification
├── shaders/
│   ├── background.ts       # Animated violet/cyan light-field scene (rendered to framebuffer)
│   └── glass.ts            # Glass fragment shader: refraction, dispersion, Fresnel, frost, liquid
├── materials/
│   └── types.ts            # GlassMaterial type + 6 materials (clear, smoked, crystal, chrome, holographic, frosted)
├── context/
│   └── OpticalContext.tsx  # OpticalProvider mounts the canvas; useOptical() exposes engine
└── hooks/
    └── useGlassSurface.ts  # Registers a DOM element, measures rect + border-radius, tracks pointer
```

React components in `src/components/`:
- `GlassEngine.tsx` — mounts `OpticalProvider` (the engine canvas).
- `GlassSurface.tsx` — wraps any element as a rendered glass surface.
- `GlassDock.tsx` — floating navigation dock (per-item glass).
- `GlassButton.tsx`, `GlassSlider.tsx` — reusable glass controls.

## How rendering works

Each frame the engine performs three passes on a single full-screen WebGL2 canvas
(`pointer-events: none`, behind the content):

1. **Background pass** — renders the animated light-field scene to an offscreen
   framebuffer texture (half-res for sampling performance).
2. **Base ambience pass** — renders the same scene to the full screen (opaque),
   providing the animated background everywhere.
3. **Glass pass** — for each registered surface, renders the glass fragment shader
   scissor-clipped to the surface's CSS rectangle. The shader samples the scene
   texture and applies refraction, chromatic dispersion, Fresnel reflections,
   GPU frost, liquid distortion, and specular highlights. Glass is scissor-clipped
   and rounded-corner discarded (`uRadius`) to match the host element's
   `border-radius`, and composites with premultiplied-alpha blending.

HTML glass elements have transparent backgrounds; the engine renders the glass,
and text/icons render on top naturally.

## Optical effects

- **Real-time refraction** — screen-space ray-offset sampling with configurable
  IOR, thickness, and curvature (lens effect). Edge distortion strengthens near
  borders.
- **Chromatic dispersion** — RGB channel separation + violet/cyan spectral fringes,
  intensity per material.
- **Fresnel reflections** — grazing-angle reflectivity, mirror sampling, plus a
  moving specular highlight from animated light sources.
- **GPU frosted glass** — multi-tap blur with surface imperfections (no CSS blur).
- **Liquid distortion** — animated fluid displacement responsive to pointer position.
- **Six materials** — clear, smoked, crystal, liquid chrome, holographic, frosted crystal.

## Dependencies

**Zero new npm dependencies.** The engine is built on raw WebGL2 + custom GLSL —
no Three.js, no WebGL wrapper library. The only dependencies are the existing
project deps (React, Vite, lucide-react, TypeScript).

## Quality & performance

Three profiles (`src/graphics/engine/QualityManager.ts`):

| Profile  | Resolution | Max FPS | Refraction | Dispersion | Reflections | Frost | Liquid | Max surfaces |
|----------|-----------|---------|------------|------------|-------------|-------|--------|--------------|
| LOW      | 0.5×      | 20      | ✗          | ✗          | ✗           | ✗     | ✗      | 4            |
| MEDIUM   | 0.75×     | 30      | ✓          | ✓          | ✓           | ✗     | ✗      | 6            |
| HIGH     | 1.0×      | 60      | ✓          | ✓          | ✓           | ✓     | ✓      | 24           |

Additional safeguards:
- **WebGL2 detection** — a real shader-compile check (not just context presence);
  fails-closed to the CSS fallback if compilation fails.
- **Device classification** — `mobile-low` / `mobile` / `desktop` from UA, core
  count, and device memory. Low-end mobile caps at MEDIUM.
- **Adaptive resolution** — DPR capped (1.0 mobile / 1.5 desktop) × resolution scale.
- **Frame-rate caps** — per-profile max FPS.
- **Visibility pausing** — render loop skips work when the tab is hidden.
- **`prefers-reduced-motion`** — detected; reduces to a near-static low-quality render.
- **GPU cleanup** — `ResourceManager.dispose()` releases all programs, textures, and
  framebuffers; `WEBGL_lose_context` on teardown (no leaks on Android).
- **Max-surfaces cap** — limits concurrent full-effect surfaces per frame.

## Android / weak-device compatibility

- Raw WebGL2 (universally supported on modern Android) with a `mobile-low` profile
  that reduces resolution, FPS, and disables heavy effects.
- `powerPreference: 'high-performance'` requested; graceful if unavailable.
- The canvas uses `pointer-events: none` so touch interaction stays with HTML.
- If WebGL2 is unavailable or shader compilation fails, the provider adds a
  `no-webgl` class and the app falls back to CSS optical surfaces — **no crash**.
- The engine pauses rendering entirely when the surface is not visible.

## Build & run

```bash
npm install
npm run dev        # frontend dev server (Vite)
npm run build      # production build (tsc + vite)
npm run typecheck  # TypeScript check
npm run server     # backend (:3000)
npm test           # backend tests
```

## Testing results

- `npm run typecheck` — **clean** (no errors).
- `npm run build` — **clean** (≈199 kB JS / 28 kB CSS, gzip ≈63 kB / 7 kB).
- `npm test` — **40/40 passing** (backend, unchanged by this work).
- Vite dev server — all engine modules transform and serve (HTTP 200), HMR healthy.
- CSS audit — **no `backdrop-filter` blur** anywhere (only explicit `backdrop-filter: none`).
- Sandbox note: WebGL rendering requires a GPU/browser; verified via build/typecheck/
  module-transform. Live visual verification is performed in the browser preview.

## Applying glass to a new element

```tsx
import { GlassSurface } from './components/GlassSurface'
import { crystalGlass } from './graphics/materials/types'

<GlassSurface id="my-panel" material={crystalGlass} className="my-panel-class">
  {/* content — text, icons render on top of the rendered glass */}
</GlassSurface>
```

The element must have a `border-radius` (read automatically for the rounded-corner
clip) and a transparent background (handled by the engine's CSS overrides when
WebGL is active).
