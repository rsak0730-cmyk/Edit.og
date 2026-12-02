/**
 * Background scene shaders.
 *
 * The background renders an animated optical light field — moving violet/cyan
 * orbs, caustic-like bands, and drifting light sources. This is the "scene
 * behind the glass" that glass surfaces refract and disperse in screen space.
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

  // Two drifting light orbs (violet + cyan).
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

  // Colour accumulation: violet base, cyan secondary, warm specular from lights.
  vec3 col = vec3(0.20, 0.11, 0.40) * l1;
  col += vec3(0.04, 0.26, 0.34) * l2;
  col += vec3(0.55, 0.30, 0.85) * l3;   // violet light
  col += vec3(0.20, 0.65, 0.75) * l4;   // cyan light
  col += vec3(0.40, 0.55, 0.75) * caustic;

  // Vignette for depth.
  float vign = smoothstep(1.15, 0.15, length((uv - 0.5) * vec2(1.0, 0.82)));
  col *= vign;

  // Opaque output: this layer is the full-screen base ambience. The glass
  // shader samples only .rgb from the scene texture, so alpha is irrelevant
  // there; on screen the opaque base composites correctly.
  fragColor = vec4(col, 1.0);
}
`
