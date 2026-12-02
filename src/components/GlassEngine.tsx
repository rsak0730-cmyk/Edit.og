/**
 * GlassEngine — mounts the OpticalProvider, which initializes the WebGL2
 * optical-glass rendering engine and exposes it via context.
 *
 * The engine renders the animated background scene and all registered glass
 * surfaces (refraction, chromatic dispersion, Fresnel reflections, GPU frost,
 * liquid distortion, specular highlights) on a single WebGL2 canvas behind the
 * app content. No CSS backdrop-filter is used anywhere.
 *
 * If WebGL2 is unavailable, the provider adds a `no-webgl` class to the
 * document root and the app falls back to CSS-only optical surfaces — the app
 * never crashes.
 */

import { OpticalProvider } from '../graphics/context/OpticalContext'

export default function GlassEngine({ children }: { children?: React.ReactNode }) {
  return <OpticalProvider>{children}</OpticalProvider>
}
