export const skyVertex = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uLowSky;
uniform float uTwilight;
varying vec3 vDirection;
varying vec3 vSky;

void main() {
  vec3 ray = position;
  vDirection = ray;
  float altitude = max(0.0, ray.y);
  float alignment = max(0.0, dot(ray, uSun));
  float separation = max(0.0, 1.0 - alignment);
  float forward = 1.0 / (1.0 + 5.5 * separation);
  vec3 haze = mix(uHorizon, uHorizon * vec3(0.61, 0.84, 1.25), uTwilight * (1.0 - forward));
  vec3 sky = mix(uLowSky, uZenith, smoothstep(0.0, 0.98, pow(altitude, 0.69)));
  sky = mix(sky, haze, exp(-altitude * mix(9.5, 5.7, uTwilight)));
  vec3 corona = mix(vec3(1.0, 0.87, 0.59), vec3(1.0, 0.36, 0.075), uTwilight);
  sky += corona * (0.155 + 0.20 * uTwilight) / (1.0 + 13.0 * separation);

  // The smooth atmospheric gradient varies slowly across the dome. Shade
  // it at the vertices, retaining per-pixel lighting for the disc and halo.
  vSky = sky;
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = clip.xyww;
}
`

export const skyFragment = /* glsl */ `
uniform sampler2D uWeather;
uniform vec3 uSun;
uniform float uTime;
uniform float uTwilight;
uniform float uStorm;
uniform float uGulf;
varying vec3 vDirection;
varying vec3 vSky;

void main() {
  vec3 ray = normalize(vDirection);
  float altitude = max(0.0, ray.y);
  float separation = 1.0 - clamp(dot(ray, uSun), 0.0, 1.0);
  float forward = 1.0 / (1.0 + 5.5 * separation);
  vec3 sky = vSky;
  vec3 corona = mix(vec3(1.0, 0.87, 0.59), vec3(1.0, 0.36, 0.075), uTwilight);

  // Cloud layers drift downwind. The projection converges to a narrow, hazy
  // band at the horizon and expands to large, delicate streaks overhead.
  vec2 drift = vec2(0.0, uTime * 0.0016) + cameraPosition.xz * 0.00008;
  vec2 cirrusUV = ray.xz * vec2(0.08, 0.21) / (altitude + 0.24) + drift * 0.56;
  vec4 high = texture2D(uWeather, cirrusUV + 0.33);
  vec4 veil = texture2D(uWeather, cirrusUV + high.rb * 0.043);
  float cirrus = smoothstep(0.4, 0.94, veil.g * 0.53 + high.r * 0.47);
  cirrus *= smoothstep(0.05, 0.41, altitude) * (0.24 + 0.21 * uStorm);
  sky = mix(sky, mix(vec3(0.91, 0.95, 1.0), vec3(1.0, 0.54, 0.42), uTwilight), cirrus);

  vec2 uv = 0.133 * ray.xz / (altitude + 0.15) + drift;
  vec4 distortion = texture2D(uWeather, uv * 1.67 + 0.18);
  uv += 0.029 * (distortion.gb - 0.5);
  vec4 n = texture2D(uWeather, uv);
  vec4 cap = texture2D(uWeather, uv * 1.09 - 0.006 * uSun.xz);
  float cloudMass = n.r * 0.74 + n.g * 0.26;
  float tuft = cap.r * 0.64 + cap.g * 0.36;
  float opacity = max(cloudMass, tuft - 0.04) + (distortion.a - 0.5) * 0.12;
  float cover = 0.6 + 0.22 * altitude - 0.036 * uStorm;
  float cloud = smoothstep(cover - 0.07, cover + 0.105, opacity);
  cloud *= smoothstep(0.012, 0.08, altitude) * (1.0 - smoothstep(0.48, 0.82, altitude));

  float light = smoothstep(-0.17, 0.12, tuft - cloudMass + n.a * 0.23 - 0.075);
  vec3 base = mix(vec3(0.42, 0.58, 0.73), vec3(0.27, 0.15, 0.23), uTwilight);
  vec3 top = mix(vec3(1.02, 1.0, 0.98), vec3(1.0, 0.49, 0.27), uTwilight);
  vec3 vapor = mix(base, top, light * (0.91 - 0.31 * uStorm));
  vapor += corona * (0.04 + 0.19 * forward);
  sky = mix(sky, vapor, cloud * mix(0.87, 0.74, uTwilight));

  if (uGulf > 0.5 && altitude < 0.56) {
    // Distant cumulus has a common, nearly level condensation base. Two
    // noise scales sculpt the rising turrets and the sunlit scalloped edge.
    float az = atan(ray.z, ray.x) * 0.159154943;
    vec2 bankUV = vec2(az * 2.0 - 0.29, altitude * 0.41 + 0.21) + drift * 0.45;
    vec4 mass = textureLod(uWeather, bankUV, 0.0);
    vec4 billow = textureLod(uWeather, bankUV * 3.0 + mass.bb * 0.029, 0.0);
    float rise = (mass.b - 0.24) * 0.44 + (mass.r - 0.56) * 0.39;
    float rim = rise + (billow.r - 0.5) * 0.125 + (billow.g - 0.5) * 0.058 - altitude;
    float baseY = 0.017 + (billow.b - 0.5) * 0.021;
    float clouds = smoothstep(-0.026, 0.014, rim) * smoothstep(baseY, baseY + 0.033, altitude);
    clouds *= 1.0 - smoothstep(0.41, 0.55, altitude);
    float sunlight = clamp(0.25 + 0.39 * smoothstep(0.01, 0.245, altitude)
      + 0.31 * (1.0 - smoothstep(0.01, 0.082, rim)) + (billow.r - 0.5) * 0.77, 0.0, 1.0);
    vec3 bank = mix(vec3(0.26, 0.43, 0.63), vec3(1.14, 1.13, 1.10), sunlight);
    sky = mix(sky, bank, clouds * 0.955);
    cloud = max(cloud, clouds);
  }

  // A finite solar disc inside the Mie aureole keeps the sun legible even
  // against a pale sky, without requiring a fullscreen bloom pass.
  float sunAngle = length(ray - uSun);
  float radius = mix(0.010, 0.015, uTwilight);
  float disc = 1.0 - smoothstep(radius, radius + 0.0018, sunAngle);
  float halo = 0.40 / (1.0 + 240.0 * separation) + 0.56 / (1.0 + 1900.0 * separation);
  sky += (1.0 - cloud * 0.6) * (corona * halo + vec3(1.55, 1.31, 1.02) * disc);
  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(dot(gl_FragCoord.xy, vec2(0.75488, 0.56984))) - 0.5) / 255.0;
}
`
