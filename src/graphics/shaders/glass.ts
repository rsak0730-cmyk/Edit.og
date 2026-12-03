/**
 * Glass surface shaders.
 *
 * Renders a single glass surface in screen space. Samples the shared background
 * scene texture and applies, in combination:
 *   - screen-space refraction (IOR, thickness, curvature, edge distortion)
 *   - chromatic dispersion (RGB channel separation, violet/cyan fringes)
 *   - Fresnel reflections + specular highlights from moving light sources
 *   - GPU frosted-glass diffusion (no CSS blur) with adjustable roughness
 *   - liquid distortion (animated displacement responsive to mouse/touch)
 *
 * Quality features are toggled via u-flag uniforms so the same shader serves
 * all three quality levels without recompilation.
 *
 * The surface is clipped to a rounded rectangle (uRadius) so it matches the
 * CSS border-radius of the host element, and outputs premultiplied alpha for
 * correct compositing over the base ambience layer.
 *
 * uLightMode lifts the glass body to milk glass in light scenes: the tint is
 * strengthened and alpha raised so text on a light board stays readable, while
 * dark scenes keep the clear refractive look.
 */

export const glassVert = /* glsl */ `#version 300 es
in vec2 p;
out vec2 vUv;
void main() {
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

export const glassFrag = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;     // background scene texture
uniform vec2  uRes;           // glass surface size (px)
uniform vec2  uSceneRes;      // scene texture size (px)
uniform float uTime;

// Mouse / touch position in surface uv (0..1).
uniform vec2  uMouse;
uniform float uMouseActive;

// Rounded-rectangle corner radius (fraction of min(uRes), 0..0.5).
uniform float uRadius;

// Material parameters.
uniform float uIor;           // refractive index
uniform float uThickness;     // glass thickness factor
uniform float uCurvature;     // surface curvature
uniform float uDispersion;    // chromatic dispersion intensity
uniform float uRoughness;     // frost roughness (0 = clear, 1 = heavy frost)
uniform vec3  uTint;          // material tint colour
uniform float uTintAlpha;     // material tint opacity
uniform float uSpecular;      // specular highlight strength
uniform float uFresnelPower;  // Fresnel edge falloff
uniform vec3  uLightPos;      // moving light source position (uv, scene space)

// Theme / scene.
uniform float uLightMode;     // 1 = light scene (milk glass), 0 = dark

// Quality feature flags (0 or 1).
uniform float uRefraction;
uniform float uDispersionOn;
uniform float uReflections;
uniform float uFrost;
uniform float uLiquid;

// Hash + value noise for frost surface imperfections.
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.0;
    a *= 0.5;
  }
  return v;
}

// Signed distance to a rounded box centered in uv (0..1) with radius r.
float sdRoundBox(vec2 p, float r) {
  vec2 h = vec2(0.5) - r;
  vec2 q = abs(p) - h;
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// Sample the scene with chromatic dispersion.
vec3 sampleDispersed(vec2 uv, float offset, float dispersion) {
  float o = offset * (1.0 + dispersion);
  float r = texture(uScene, uv + vec2(o, 0.0)).r;
  float g = texture(uScene, uv).g;
  float b = texture(uScene, uv - vec2(o, 0.0)).b;
  // Subtle violet/cyan spectral fringes.
  float fringe = dispersion * 0.5;
  r = mix(r, texture(uScene, uv + vec2(o, o * 0.5)).r, fringe * 0.3);
  b = mix(b, texture(uScene, uv - vec2(o, o * 0.5)).b, fringe * 0.3);
  return vec3(r, g, b);
}

// Frosted glass diffusion: multi-tap GPU blur with surface imperfections.
vec3 frostSample(vec2 uv, float roughness) {
  vec2 texel = 1.0 / uSceneRes;
  vec2 spread = texel * (4.0 + roughness * 22.0);
  // Add subtle surface noise so frost isn't perfectly uniform.
  float n = fbm(uv * uSceneRes * 0.5 + uTime * 0.05);
  vec2 dir = vec2(cos(n * 6.283), sin(n * 6.283));

  vec3 acc = vec3(0.0);
  float w = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float ang = fi * 1.047; // 60° steps
    vec2 off = vec2(cos(ang), sin(ang)) * spread * (0.4 + fi * 0.6);
    float wt = 1.0 - fi * 0.12;
    acc += texture(uScene, uv + off).rgb * wt;
    w += wt;
  }
  // Central sample.
  acc += texture(uScene, uv).rgb;
  w += 1.0;
  return acc / w;
}

// Fresnel mix: combines distance-based Fresnel with edge reflectivity.
float fresnelMix(float d, float edge, float power) {
  float f = pow(1.0 - clamp(1.0 - d * 1.6, 0.0, 1.0), power);
  return mix(f, 0.85, edge);
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;
  vec2 p = uv;
  p.x *= aspect;

  // Clip to the rounded rectangle (matches CSS border-radius).
  float sd = sdRoundBox(uv - vec2(0.5), uRadius);
  if (sd > 0.0) discard;
  // Soft edge AA for a smooth glass boundary.
  float edgeMask = 1.0 - smoothstep(-0.004, 0.004, sd);

  // --- Refraction offset ------------------------------------------------
  // Surface normal varies with curvature (lens-like). Edge distortion is
  // stronger toward the borders.
  vec2 center = vec2(0.5 * aspect, 0.5);
  float d = length(p - center);
  // Curvature creates a lens: offset grows from center to edge.
  float lens = uCurvature * (d * 2.0) * (1.0 - smoothstep(0.0, 0.6, d));
  // Edge distortion: pushes sampling outward near borders.
  float edge = smoothstep(0.35, 0.0, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  float edgeDistort = edge * uThickness * 0.18;

  // Liquid distortion: animated fluid-like displacement, responsive to mouse.
  vec2 liquidOff = vec2(0.0);
  if (uLiquid > 0.5) {
    vec2 m = uMouse;
    m.x *= aspect;
    float ml = length(p - m);
    float influence = exp(-ml * ml * 18.0) * uMouseActive;
    float wave = sin(uTime * 1.8 + ml * 12.0 - uTime * 0.7) * 0.5 + 0.5;
    liquidOff = vec2(cos(ml * 9.0 - uTime), sin(ml * 9.0 - uTime)) * (influence * 0.04 + wave * 0.012 * (1.0 - influence));
    // Ambient liquid motion even without mouse.
    liquidOff += vec2(sin(uTime * 0.6 + p.y * 6.0), cos(uTime * 0.5 + p.x * 5.0)) * 0.006;
  }

  // Total refraction offset (combines lens + edge + liquid).
  vec2 refr = vec2(lens + edgeDistort, lens * 0.7 + edgeDistort * 0.5) + liquidOff;
  refr *= uIor;

  // --- Sample the scene -------------------------------------------------
  vec2 sampleUv = uv + refr;
  // Wrap/clamp sample uv to scene bounds.
  sampleUv = clamp(sampleUv, vec2(0.0), vec2(1.0));

  vec3 refracted;
  if (uDispersionOn > 0.5 && uRefraction > 0.5) {
    refracted = sampleDispersed(sampleUv, length(refr) * 1.5, uDispersion);
  } else if (uRefraction > 0.5) {
    refracted = texture(uScene, sampleUv).rgb;
  } else {
    refracted = texture(uScene, uv).rgb;
  }

  // --- Frosted glass diffusion ----------------------------------------
  if (uFrost > 0.5 && uRoughness > 0.01) {
    vec2 frostUv = clamp(sampleUv, vec2(0.0), vec2(1.0));
    vec3 frosted = frostSample(frostUv, uRoughness);
    refracted = mix(refracted, frosted, uRoughness * 0.85);
  }

  // --- Fresnel reflections + specular --------------------------------
  vec3 reflected = vec3(0.0);
  // Hoisted so it is valid in scope for the composite below (previously this
  // was declared inside the if block, which is a compile error in GLSL ES 3.00).
  float fres = 0.0;
  if (uReflections > 0.5) {
    // Fresnel: stronger at grazing angles (edges).
    fres = pow(1.0 - clamp(1.0 - d * 1.6, 0.0, 1.0), uFresnelPower);
    fres = mix(fres, 0.85, edge); // edges are highly reflective.
    // Reflect the scene across the surface (mirror the uv vertically + offset).
    vec2 reflUv = clamp(vec2(uv.x, 1.0 - uv.y) + refr * 0.5, vec2(0.0), vec2(1.0));
    reflected = texture(uScene, reflUv).rgb;

    // Specular highlight from the moving light source.
    // uLightPos is a vec3; the light is in the xy plane, so take .xy.
    vec2 lp = uLightPos.xy;
    lp.x *= aspect;
    float specD = length(p - lp);
    float spec = exp(-specD * specD * 60.0) * uSpecular;
    // Glossy broaden at higher roughness.
    spec *= (1.0 - uRoughness * 0.5);
    reflected += vec3(1.0, 0.92, 0.85) * spec;
  }

  // --- Composite: refraction + reflection + tint --------------------
  float fresMix = uReflections > 0.5 ? fresnelMix(d, edge, uFresnelPower) : 0.0;
  vec3 glass = mix(refracted, reflected, clamp(fresMix, 0.0, 0.85));

  // Material tint (smoke = dark, crystal = clear, etc.).
  glass = mix(glass, glass * uTint, uTintAlpha);

  // In light scenes the glass body lifts to milk glass: a white wash raises
  // readability without replacing the optical refraction. The wash is added,
  // not used as a substitute for the refraction/reflection pass.
  float milk = uLightMode * (1.0 - uTintAlpha) * 0.5;
  glass = mix(glass, mix(glass, vec3(0.97, 0.98, 1.0), 0.6), milk);

  // Reflective edge rim.
  float rim = edge * 0.5 * (uReflections > 0.5 ? 1.0 : 0.3);
  glass += vec3(0.75, 0.70, 0.85) * rim;

  // Alpha: glass is mostly transparent, with edge opacity and tint.
  // High enough to clearly show the refracted/distorted background. In light
  // scenes the milk glass raises alpha so text on the surface stays readable.
  float alpha = clamp(
    0.78 + uTintAlpha * 0.15 + rim * 0.2 + (uReflections > 0.5 ? fres * 0.15 : 0.0) + milk * 0.22,
    0.0,
    0.96
  );

  // Premultiplied output for correct compositing.
  fragColor = vec4(glass * alpha * edgeMask, alpha * edgeMask);
}
`
