export const landVertex = /* glsl */ `
attribute vec3 surface;
uniform float uRiderX;
varying vec3 vNormal;
varying vec3 vLand;
varying vec3 vWorld;

void main() {
  vNormal = normal;
  vLand = surface;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  if (surface.z < 0.5) {
    float end = smoothstep(906.0, 1148.0, abs(vWorld.x - uRiderX));
    vWorld.y -= end * (vWorld.y + 4.0);
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`

// Aerial perspective varies with both altitude and distance. A valley floor
// catches the sea haze, while the high edges retain their blue silhouette.
const atmosphere = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uHorizon;
uniform float uSunset;

vec3 air(vec3 color, vec3 world) {
  vec3 ray = world - cameraPosition;
  float d = length(ray);
  float forward = max(0.0, dot(ray / d, uSun));
  float valley = exp(-0.012 * max(world.y, 0.0)) * smoothstep(250.0, 1250.0, d);
  float fog = 1.0 - exp(-d * d * 0.00000030);
  fog += (1.0 - fog) * valley * 0.36;
  vec3 tint = mix(uHorizon * vec3(0.28, 0.52, 0.72), vec3(0.39, 0.13, 0.17), uSunset);
  tint = mix(tint, uHorizon, valley * 0.52 + 0.19 * pow(forward, 5.0));
  return mix(color, tint, fog);
}
`

export const landFragment = /* glsl */ `
uniform sampler2D uWeather;
uniform float uCape;
uniform float uTime;
uniform vec3 uSand;
uniform vec3 uPlant;
uniform vec3 uRock;
uniform vec3 uGrass;
varying vec3 vNormal;
varying vec3 vLand;
varying vec3 vWorld;
${atmosphere}

void main() {
  vec3 n = normalize(vNormal);
  float y = vWorld.y;
  float inland = vLand.y;
  float cliff = 1.0 - max(0.0, n.y);
  vec2 contour = vec2(vLand.x, inland + 0.76 * y);
  vec4 region = texture2D(uWeather, contour * vec2(0.001302083, 0.0027));
  vec4 leaf = texture2D(uWeather, contour * vec2(0.014648438, 0.015) + region.rb * 0.039);
  vec2 wall = vec2(vLand.x + 0.16 * y, y + inland * 0.34);
  vec4 rock = texture2D(uWeather, wall * vec2(0.005859375, 0.004) + 0.19 * region.rb);
  vec4 grit = texture2D(uWeather, wall * vec2(0.037109375, 0.045) + 0.13 * rock.rg, -0.75);
  float stone = smoothstep(0.20, 0.51, cliff + region.g * 0.32 + leaf.g * 0.18 + grit.g * 0.17 - 0.32);
  float light = clamp(0.19 + 0.95 * dot(n, uSun) + 0.58 * (rock.r - 0.5) + 0.48 * (grit.g - 0.5), 0.0, 1.0);
  float cut = smoothstep(0.15, 0.82, rock.g + grit.r * 0.47 + leaf.g * 0.36 - 0.41);
  float strata = 0.115 * sin(y * 1.82 + region.a * 14.0 + grit.r * 4.0);
  vec3 cliffColor = uRock * (0.24 + 1.1 * cut + strata + 0.25 * grit.a);

  float meadow = smoothstep(0.35, 0.90, region.r * 0.64 + region.b * 0.36 + (leaf.g - 0.5) * 0.31);
  vec3 thicket = mix(uPlant, uGrass, meadow);
  thicket *= 0.18 + 0.80 * leaf.r + 0.41 * grit.g + 0.38 * grit.a;
  if (vLand.z > 1.5) {
    // Dark, stratified walls above the fynbos on Table Mountain.
    stone = max(stone, smoothstep(115.0, 180.0, y - rock.r * 22.0));
    cliffColor *= 0.52 + 0.98 * cut;
  }
  vec3 color = mix(thicket, cliffColor, stone);
  color *= vec3(0.33, 0.42, 0.55) + light * vec3(1.18, 1.07, 0.91);
  color *= mix(vec3(1.0), vec3(1.12, 0.63, 0.43), uSunset);

  if (vLand.z < 0.5) {
    vec3 sand = uSand * (0.57 + 0.40 * region.g + 0.23 * leaf.a + 0.20 * grit.a);
    sand *= 0.54 + 0.46 * smoothstep(0.0, 9.0, inland);
    float wash = 2.0 + 0.88 * sin(uTime * 1.7 + vLand.x * 0.1) + leaf.a * 2.3;
    float foam = 1.0 - smoothstep(wash - 1.2, wash + 0.5, inland);
    sand = mix(sand, mix(vec3(0.91, 0.98, 1.0), vec3(1.0, 0.56, 0.31), uSunset), foam);
    float edge = 39.0 + 14.0 * uCape + 10.0 * uSunset + (region.g - 0.5) * 12.0 + (leaf.g - 0.5) * 10.0;
    float dry = smoothstep(edge - 4.0, edge + 6.0, inland);
    float slope = smoothstep(4.0, 9.0, y + 8.0 * cliff + 3.5 * (grit.b - 0.5));
    color = mix(sand, color, max(dry, slope));
  }
  gl_FragColor = vec4(air(color, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export const brushVertex = /* glsl */ `
attribute vec4 corner;
attribute float shade;
uniform float uRiderX;
uniform float uPeriod;
varying vec2 vUV;
varying vec3 vWorld;
varying float vLight;

void main() {
  vWorld = position;
  vWorld.z += modelMatrix[3].z;
  vWorld.x += uPeriod * floor((uRiderX - position.x) / uPeriod + 0.5);
  float fade = smoothstep(906.0, 1148.0, abs(vWorld.x - uRiderX));
  vWorld.y -= fade * (vWorld.y + 4.0);
  vUV = corner.zw;
  vLight = shade;
  vec4 view = viewMatrix * vec4(vWorld, 1.0);
  view.xy += corner.xy * (1.0 - fade);
  gl_Position = projectionMatrix * view;
}
`

export const brushFragment = /* glsl */ `
uniform sampler2D uCanopy;
uniform vec3 uPlant;
uniform vec3 uGrass;
varying vec2 vUV;
varying vec3 vWorld;
varying float vLight;
${atmosphere}

void main() {
  vec4 crown = texture2D(uCanopy, vUV);
  if (crown.a < 0.48) discard;
  vec3 color = mix(uPlant * vec3(0.21, 0.30, 0.38), uGrass, crown.r * crown.r);
  color *= mix(vec3(1.0), vec3(1.07, 0.65, 0.54), uSunset) * vLight;
  gl_FragColor = vec4(air(color, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
