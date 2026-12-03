/**
 * Background scene shaders.
 *
 * The background renders an animated optical light field — moving orbs,
 * caustic-like bands, and drifting light sources. This is the "scene behind
 * the glass" that glass surfaces refract and disperse in screen space.
 *
 * The scene is theme-aware: a `uBase` colour and a `uLightMode` flag drive
 * whether the board is tinted toward lifted accents (light) or given an
 * additive accent glow (dark). Three `uAccent*` uniforms carry the theme's
 * aurora masses, so the whole board re-skins with the user's theme without
 * recompiling.
 *
 * Rendered to an offscreen framebuffer texture so glass surfaces can sample it.
 */

export const backgroundVert = /* glsl */ `#version 300 es
in vec2 p;
out vec2 vUv;
void main() {
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

export const backgroundFrag = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform vec2  uRes;
uniform vec2  uLightA;   // moving light source A position (uv)
uniform vec2  uLightB;   // moving light source B position (uv)

// Theme-driven scene.
uniform vec3  uBase;      // base board colour (theme or user background)
uniform float uLightMode; // 1 = light scene (tinted wash), 0 = dark (glow)
uniform vec3  uAccentA;
uniform vec3  uAccentB;
uniform vec3  uAccentC;

// Smooth soft blob.
float blob(vec2 p, vec2 c, float r) {
  float d = length(p - c);
  return exp(-d * d / (r * r));
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;
  vec2 p = uv;
  p.x *= aspect;

  float t = uTime;

  // Two drifting light orbs, positioned from the theme accents so the board
  // matches the chosen skin.
  vec2 a = vec2(0.24 + 0.09 * sin(t * 0.16), 0.72 + 0.09 * cos(t * 0.13));
  vec2 b = vec2(0.77 + 0.08 * cos(t * 0.11), 0.30 + 0.09 * sin(t * 0.15));

  // Pass light-source positions through uniforms for dynamic highlights.
  vec2 la = uLightA;
  vec2 lb = uLightB;

  float l1 = blob(p, a, 0.20) * 0.85;
  float l2 = blob(p, b, 0.24) * 0.70;
  float l3 = blob(p, la, 0.16) * 0.60;
  float l4 = blob(p, lb, 0.14) * 0.55;

  // Caustic-like interference bands.
  float wave = sin((p.x * 3.1 + p.y * 2.0 + t * 0.5) * 5.0 + sin(p.y * 8.0 - t)) * 0.5 + 0.5;
  float caustic = pow(max(0.0, wave - 0.72), 3.0) * (0.30 + 0.70 * blob(p, vec2(0.52, 0.5), 0.55));

  // Light scene: orbs carry the accent tints, tinted toward the base.
  // Dark scene: orbs are additive glows over the base.
  vec3 orbA = uAccentA;
  vec3 orbB = uAccentB;
  vec3 glow = vec3(0.40, 0.55, 0.75); // neutral caustic tint

  vec3 col = vec3(0.0);
  if (uLightMode > 0.5) {
    // Lifted, tinted board: accents mixed into the base, soft caustic wash.
    col = uBase;
    col = mix(col, orbA, l1 * 0.55);
    col = mix(col, orbB, l2 * 0.42);
    col = mix(col, orbA, l3 * 0.30);
    col = mix(col, orbB, l4 * 0.26);
    col = mix(col, mix(glow, uAccentC, 0.4), caustic * 0.32);
  } else {
    // Dark board: additive aurora glow over the base.
    col = uBase;
    col += orbA * l1;
    col += orbB * l2;
    col += orbA * l3 * 0.8;
    col += orbB * l4 * 0.7;
    col += mix(glow, uAccentC, 0.4) * caustic;
  }

  // Vignette for depth (softer on light scenes so the board stays lifted).
  float vign = smoothstep(1.15, 0.15, length((uv - 0.5) * vec2(1.0, 0.82)));
  col *= mix(vign, 1.0, uLightMode);

  // Opaque output: this layer is the full-screen base ambience. The glass
  // shader samples only .rgb from the scene texture, so alpha is irrelevant
  // there; on screen the opaque base composites correctly.
  fragColor = vec4(col, 1.0);
}
`
