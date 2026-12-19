export const waterVertex = /* glsl */ `
uniform float uTime;
uniform vec4 uWaves[WAVE_COUNT];
uniform float uSwell;
varying vec3 vPoint;
varying vec3 vSlope;

void main() {
  vec2 point = position.xz + modelMatrix[3].xz;
  float distanceFromCenter = length(position.xz);
  float height = 0.0;
  vec2 slope = vec2(0.0);
  float crest = 0.0;
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec4 wave = uWaves[i];
    float phase = dot(wave.xy, point) - uTime * wave.z + float(i) * 2.377;
    float waveNumber = length(wave.xy);
    float weight = 1.0 - smoothstep(18.0, 85.0, (distanceFromCenter - 8.0) * waveNumber);
    float amplitude = wave.w * weight;
    float h = sin(phase);
    height += amplitude * (h + 0.2 * (h * h - 0.5));
    slope += amplitude * wave.xy * cos(phase) * (1.0 + 0.4 * h);
    crest += amplitude * waveNumber * h;
  }
  vSlope = vec3(slope * uSwell, crest);
  vPoint = vec3(point.x, height * uSwell, point.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPoint, 1.0);
}
`

export const waterFragment = /* glsl */ `
uniform sampler2D uWeather;
uniform sampler2D uRipples;
uniform vec3 uSun;
uniform vec3 uHorizon;
uniform vec3 uLowSky;
uniform vec3 uZenith;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uRider;
uniform vec3 uKite;
uniform float uTime;
uniform float uTwilight;
uniform float uStorm;
uniform float uGulf;
uniform float uWind;
varying vec3 vPoint;
varying vec3 vSlope;

float castShadows(vec2 p, vec2 slopes) {
  vec2 ray = uSun.xz / max(uSun.y, 0.19);
  vec2 along = normalize(ray);
  vec2 across = vec2(along.y, -along.x);
  float altitude = max(0.0, uRider.y - vPoint.y);
  vec2 origin = p - uRider.xz;
  vec2 contact = origin / vec2(0.60, 0.21);
  float board = exp2(-dot(contact, contact) * 1.6 - altitude * 3.2);
  vec2 rider = origin + ray * (altitude + 0.71) + slopes * 0.24;
  float softness = 0.02 * altitude;
  vec2 ellipse = vec2(dot(across, rider) / (0.39 + softness),
                      dot(along, rider) / (0.59 + 0.48 * length(ray) + softness));
  float body = exp2(-1.75 * dot(ellipse, ellipse));
  vec2 kite = p - uKite.xz + ray * uKite.y + slopes * 0.66;
  float span = dot(kite, across);
  float arc = dot(kite, along) + 0.13 * span * span;
  float canopy = (1.0 - smoothstep(1.8, 3.4, abs(span))) * (1.0 - smoothstep(0.3, 1.75, abs(arc)));
  return max(board * 0.62, max(body * 0.58, canopy * 0.43));
}

void main() {
  vec3 toEye = cameraPosition - vPoint;
  float distanceToEye = length(toEye);
  vec3 eye = toEye / distanceToEye;
  vec2 p = vPoint.xz;
  float wind = clamp((uWind - 18.0) / 20.0, 0.0, 1.0);
  float farField = smoothstep(17.0, 116.0, distanceToEye);
  // At grazing angles the footprint is long and narrow. Base each mip level
  // on the equivalent square area so crests keep their lateral detail.
  vec2 dx = dFdx(p);
  vec2 dy = dFdy(p);
  float footprint = abs(dx.x * dy.y - dx.y * dy.x);
  float lod = 0.5 * log2(max(footprint, 0.0000001)) - 0.62;

  // Wave trains translate at different speeds, from the long cross-swell to
  // short wind ripples. Sample in world space so the rider can outrun them.
  vec4 swell = textureLod(uRipples, p * vec2(0.03, 0.034) + uTime * vec2(0.013, 0.11), lod + 3.0) - 0.5;
  vec2 chopUV = vec2(0.94 * p.x - 0.34 * p.y, 0.34 * p.x + 0.94 * p.y);
  vec4 chop = textureLod(uRipples, chopUV * vec2(0.124, 0.153) + uTime * vec2(-0.028, 0.181) + swell.rg * 0.035, lod + 5.2) - 0.5;
  vec2 windUV = vec2(0.9 * p.x + 0.43 * p.y, -0.43 * p.x + 0.9 * p.y);
  vec4 ripple = textureLod(uRipples, windUV * vec2(0.43, 0.51) + uTime * vec2(0.062, 0.30) + chop.rg * 0.068, lod + 6.9) - 0.5;
  vec4 fleck = textureLod(uRipples, p * vec2(1.57, 1.86) + uTime * vec2(0.038, 0.41) + chop.rg * 0.17, lod + 8.8) - 0.5;
  vec2 slopes = swell.rg * 0.34;
  slopes += vec2(0.94 * chop.r + 0.34 * chop.g, -0.34 * chop.r + 0.94 * chop.g) * 0.41;
  slopes += vec2(0.90 * ripple.r - 0.43 * ripple.g, 0.43 * ripple.r + 0.9 * ripple.g) * 0.39;
  slopes += fleck.rg * 0.33;
  slopes *= 0.81 + 0.46 * wind;
  slopes += vSlope.xy;
  vec3 normal = normalize(vec3(-slopes.x, 1.0, -slopes.y));
  vec3 reflected = reflect(-eye, normal);
  float facing = clamp(dot(normal, eye), 0.0, 1.0);
  float fresnel = 0.038 + 0.66 * pow(1.0 - facing, 3.7);

  // Vary seabed depth independently of the current. A slight perturbation of
  // the seabed UVs makes the sandbanks appear through a refracting surface.
  vec2 bed = p - 1.6 * slopes;
  vec4 sediment = texture2D(uWeather, bed * vec2(0.0012, 0.0024) + vec2(0.62, 0.35));
  float shoal = smoothstep(0.24, 0.77, dot(sediment, vec4(0.50, 0.22, 0.22, 0.06)));
  float deep = smoothstep(65.0, 194.0, distanceToEye);
  vec3 volume = mix(uDeep, uShallow, (0.28 + 0.72 * shoal) * (1.0 - 0.87 * deep));
  // Wind-cut sandbars lie below a broad light-green shelf at El Playón.
  if (uGulf > 0.5) {
    float ridges = sin(bed.y * 0.22 + bed.x * 0.042 + sediment.b * 7.0);
    float shallows = smoothstep(0.30, 0.86, sediment.r + ridges * 0.115 + 0.22 * sediment.g);
    volume = mix(volume, vec3(0.27, 0.92, 0.71), (0.07 + 0.40 * shallows) * (1.0 - deep));
  }
  float sunSlope = dot(normal, uSun);
  float shade = 0.85 + 2.6 * (sunSlope - uSun.y) + (swell.b + chop.b) * 0.22;
  volume *= clamp(shade, 0.32, 1.66);
  float throughCrest = smoothstep(-0.04, 0.16, vSlope.z) * (0.27 + 0.56 * uStorm);
  volume += uShallow * throughCrest * max(0.0, 1.0 - sunSlope);
  vec3 reflectedSky = mix(uLowSky, uZenith, smoothstep(0.1, 0.95, reflected.y));
  reflectedSky = mix(reflectedSky, uHorizon, (0.48 + 0.52 * uTwilight) * exp(-4.2 * abs(reflected.y)));
  reflectedSky = mix(uDeep * 0.62 + 0.17 * volume, reflectedSky * 0.73, smoothstep(-0.2, 0.19, reflected.y));
  vec3 water = mix(volume, reflectedSky, fresnel);

  // Retain the broad sun path after individual specular flashes become too
  // small to resolve. A smaller, sharper lobe lights the nearest facets.
  vec3 halfway = normalize(eye + uSun);
  float offAxis = max(0.0, 1.0 - dot(normal, halfway));
  float width = 0.00021 + wind * 0.00018 + farField * 0.0017;
  float flash = width / (width + offAxis);
  float glimmer = 0.012 / (0.012 + offAxis);
  vec3 sunlight = mix(vec3(1.0, 0.94, 0.75), vec3(1.0, 0.44, 0.12), uTwilight);
  water += sunlight * (flash * flash * mix(12.5, 1.15, farField) + glimmer * glimmer * 0.21);

  // A crest breaks in patches and leaves small, wind-torn streamers behind it.
  // Shear the streamers with the long current. Otherwise every parallel
  // lane repeats the same breaking patches across an aerial view.
  vec2 streakUV = p * vec2(0.097, 0.019) + vec2(0.0, 0.04) * uTime;
  streakUV += vec2(0.0018 * p.y, -0.0027 * p.x) + vPoint.y * vec2(0.083, 0.055);
  vec4 streak = textureLod(uRipples, streakUV + slopes * 0.022, lod + 3.8) - 0.5;
  float fold = vSlope.z * 3.3 + swell.b * 0.52 + chop.b * 0.69 + 0.54 * swell.g;
  float threshold = 0.75 - wind * 0.25 - uStorm * 0.04 - 0.23 * farField;
  float lace = 0.40 * ripple.a + 0.35 * ripple.b + 0.49 * chop.a + fleck.b * 0.5;
  float crest = smoothstep(threshold, threshold + 0.17, fold + lace);
  float spindrift = smoothstep(0.44 - wind * 0.17, 0.64, streak.b + 0.59 * swell.b + lace);
  float foam = max(crest, spindrift * (0.23 + 0.48 * wind)) * (0.74 + fleck.a * 0.58);
  vec3 white = mix(vec3(0.83, 0.96, 1.0), vec3(0.90, 0.52, 0.34), uTwilight);
  water = mix(water, white * (0.86 + 0.28 * ripple.a), foam);
  water *= 1.0 - castShadows(p, slopes);

  float mist = 1.0 - exp(-distanceToEye * mix(0.00078, 0.00135, uStorm));
  water = mix(water, uHorizon, mist * 0.79);
  gl_FragColor = vec4(water, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
