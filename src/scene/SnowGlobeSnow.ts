import * as THREE from 'three';
import {
  GLOBE_CENTER_Y,
  GLOBE_RADIUS,
  getSnowTerrainEdgeRadius,
  getSnowTerrainHeight,
} from './SnowGlobeBuilder';
import {
  TREE_BOTTOM_Y,
  TREE_HEIGHT,
  TREE_TOP_Y,
  getOuterFoliageRadiusAt,
  seededRandom,
} from './treeMath';

export interface SnowGlobeSnowResult {
  group: THREE.Group;
  update: (elapsedTime: number, gravX?: number, gravY?: number, gravZ?: number) => void;
  agitate: (
    impulseX?: number,
    impulseY?: number,
    impulseZ?: number,
    intensity?: number,
    continuous?: boolean
  ) => void;
  dispose: () => void;
}

const SPRITE_COUNT = 5;

/**
 * Generates a 5-sprite horizontal atlas of distinct snowflake crystals inspired by
 * Three.js webgl_points_sprites.html — zero network fetches, crisp alpha, mipmapped.
 */
function createSnowflakeAtlasTexture(): THREE.CanvasTexture {
  const cell = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cell * SPRITE_COUNT;
  canvas.height = cell;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Brighter core & crisp branches so sprites stay luminous even at outside-globe camera distance
    const drawSoftGlow = (cx: number, cy: number, r: number, alpha: number) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.5, `rgba(244,250,255,${alpha * 0.72})`);
    g.addColorStop(1, 'rgba(230,244,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  };

  // Sprite 0: Lush 6-arm stellar dendrite crystal (crisp luminous core + bold branches)
  {
    const cx = cell * 0.5;
    const cy = cell * 0.5;
    drawSoftGlow(cx, cy, 56, 0.72);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(255,255,255,1.0)';
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    for (let a = 0; a < 6; a++) {
      ctx.save();
      ctx.rotate((a * Math.PI) / 3);
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -50);
      ctx.stroke();

      ctx.lineWidth = 4.6;
      for (const [yPos, len] of [
        [-18, 15],
        [-32, 16],
        [-43, 10],
      ]) {
        ctx.beginPath();
        ctx.moveTo(0, yPos);
        ctx.lineTo(-len * 0.76, yPos - len * 0.6);
        ctx.moveTo(0, yPos);
        ctx.lineTo(len * 0.76, yPos - len * 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // Sprite 1: Delicate 6-point ice crystal star with bright center
  {
    const cx = cell * 1.5;
    const cy = cell * 0.5;
    drawSoftGlow(cx, cy, 54, 0.76);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(255,255,255,1.0)';
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    for (let a = 0; a < 6; a++) {
      ctx.save();
      ctx.rotate((a * Math.PI) / 3);
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -50);
      ctx.stroke();

      ctx.lineWidth = 3.8;
      for (const [yPos, len] of [
        [-16, 12],
        [-29, 17],
        [-40, 11],
      ]) {
        ctx.beginPath();
        ctx.moveTo(0, yPos);
        ctx.lineTo(-len * 0.8, yPos - len * 0.45);
        ctx.moveTo(0, yPos);
        ctx.lineTo(len * 0.8, yPos - len * 0.45);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // Sprite 2: Plush irregular snowglobe flake (organic clumped snow)
  {
    const cx = cell * 2.5;
    const cy = cell * 0.5;
    drawSoftGlow(cx, cy, 50, 1.0);
    const puffs = [
      [-12, -8, 28],
      [13, -6, 26],
      [-8, 12, 27],
      [11, 10, 25],
      [0, -15, 23],
      [0, 0, 34],
    ];
    for (const [ox, oy, rad] of puffs) {
      drawSoftGlow(cx + ox, cy + oy, rad, 0.92);
    }
  }

  // Sprite 3: Crisp faceted hexagonal snowglobe glitter plate
  {
    const cx = cell * 3.5;
    const cy = cell * 0.5;
    drawSoftGlow(cx, cy, 48, 0.88);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(255,255,255,1.0)';
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 - Math.PI / 6;
      const r = 34;
      const x = Math.cos(ang) * r;
      const y = Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Sprite 4: Luminous round soft snow speck
  {
    const cx = cell * 4.5;
    const cy = cell * 0.5;
    drawSoftGlow(cx, cy, 46, 1.0);
    drawSoftGlow(cx + 4, cy - 3, 30, 0.92);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

const SNOW_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aSprite;
  attribute float aPhase;
  attribute float aAirborne;
  attribute float aTumble;

  uniform float uPixelRatio;

  varying float vSprite;
  varying float vAirborne;
  varying float vAngle;
  varying float vSparkle;
  varying float vTiltAspect;
  varying float vDepthFactor;
  varying float vTreeWarmth;
  varying float vKeyLight;
  varying float vNearFade;

  void main() {
    vSprite = aSprite;
    vAirborne = aAirborne;
    // Physics-driven orientation: brisk spin in turbulence, gentle falling-leaf rock while settling
    vAngle = aTumble;

    // 3D tumbling foreshortening & material-accurate facet specular glint:
    // Flat hexagonal glitter (3) & ice dendrites (0, 1) rock in 3D and flash crisply when aligned
    // with the key light; plush clumps (2) and soft snow dust (4) stay velvety and diffuse.
    float pitchWave = sin(aTumble * 0.92 + aPhase * 6.283185);
    float isGlitter = step(2.5, aSprite) * step(aSprite, 3.5);
    float isCrystal = step(aSprite, 1.5);
    float isFlat = clamp(isGlitter + isCrystal, 0.0, 1.0);

    // Subtle 3D tilt compression along one sprite axis for flat crystals & glitter plates
    vTiltAspect = mix(1.0, 0.64 + 0.36 * abs(pitchWave), isFlat * aAirborne);

    // Sharp specular alignment flash when a flat facet catches the studio key light
    float facetAlign = abs(cos(aTumble * 1.15 + aPhase * 12.56637));
    float glitterGlint = pow(facetAlign, 8.0) * 1.15 * isGlitter;
    float crystalGlint = pow(facetAlign, 4.5) * 0.58 * isCrystal;
    float diffuseSheen = (0.5 + 0.5 * pitchWave) * 0.12 * (1.0 - isFlat);
    vSparkle = (glitterGlint + crystalGlint + diffuseSheen) * aAirborne;

    // Warm fairy-light subsurface scatter picked up by flakes drifting close to the Christmas tree
    float treeDist = length((position - vec3(0.0, 2.15, 0.0)) * vec3(1.0, 0.72, 1.0));
    vTreeWarmth = (1.0 - smoothstep(0.60, 2.25, treeDist)) * aAirborne;

    // Directional studio key-light shading across the 3D snow cloud
    vec3 relPos = normalize(position - vec3(0.0, 1.92, 0.0) + vec3(0.0001));
    float keyDot = dot(relPos, normalize(vec3(0.45, 0.72, 0.52)));
    vKeyLight = mix(0.80, 1.20, clamp(keyDot * 0.5 + 0.5, 0.0, 1.0));

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(0.8, -mvPosition.z);

    // Normalize depth across the globe diameter (~6.2 units) relative to globe center
    vec4 centerMv = modelViewMatrix * vec4(0.0, 1.92, 0.0, 1.0);
    float relZ = (mvPosition.z - centerMv.z) / 3.1; // +1 near front glass, -1 near back glass
    vDepthFactor = clamp(relZ * 0.5 + 0.5, 0.0, 1.0);

    // Crisp natural scale right down to touchdown (only shrinks as it nestles into the snowpack)
    float sizeFactor = mix(0.42, 1.0, aAirborne);
    gl_PointSize = clamp(aSize * sizeFactor * uPixelRatio * (660.0 / dist), 1.6, 22.0);
    // Cinematic soft fade if a flake drifts very close to the camera lens when zoomed inside the globe
    vNearFade = smoothstep(1.3, 3.6, dist);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uSpriteCount;

  varying float vSprite;
  varying float vAirborne;
  varying float vAngle;
  varying float vSparkle;
  varying float vTiltAspect;
  varying float vDepthFactor;
  varying float vTreeWarmth;
  varying float vKeyLight;
  varying float vNearFade;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float c = cos(vAngle);
    float s = sin(vAngle);
    vec2 rotLocal = vec2(
      centered.x * c - centered.y * s,
      centered.x * s + centered.y * c
    );
    // Apply subtle 3D tumbling foreshortening along local Y for flat crystals & glitter plates
    rotLocal.y /= max(0.55, vTiltAspect);
    vec2 rotated = rotLocal + vec2(0.5);

    if (rotated.x < 0.0 || rotated.x > 1.0 || rotated.y < 0.0 || rotated.y > 1.0) discard;

    float cellU = (floor(vSprite + 0.5) + clamp(rotated.x, 0.02, 0.98)) / uSpriteCount;
    vec4 tex = texture2D(uAtlas, vec2(cellU, clamp(rotated.y, 0.02, 0.98)));

    // Layered depth translucency: back-of-globe flakes are softer & cooler; foreground flakes crisp & luminous
    float depthAlpha = mix(0.34, 0.90, vDepthFactor);
    float alpha = tex.a * depthAlpha * vNearFade * vAirborne * (0.86 + 0.24 * vSparkle);
    if (alpha < 0.012) discard;

    vec3 backTint = vec3(0.74, 0.86, 0.98);
    vec3 frontTint = mix(vec3(0.95, 0.98, 1.0), vec3(1.0, 0.99, 0.94), clamp(vSparkle * 0.65, 0.0, 1.0));
    vec3 baseColor = mix(backTint, frontTint, vDepthFactor);
    // Subtle warm champagne-gold scatter near the tree's fairy lights + directional studio key-light
    vec3 color = mix(baseColor, vec3(1.0, 0.94, 0.80), vTreeWarmth * 0.44) * vKeyLight;
    gl_FragColor = vec4(color * (1.0 + vSparkle * 0.42), alpha);
  }
`;

export function buildSnowGlobeSnow(isMobile = false): SnowGlobeSnowResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const innerSphereR = GLOBE_RADIUS - 0.10;
  const count = isMobile ? 1600 : 3000;

  const rand = seededRandom(20261225);

  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const sprites = new Float32Array(count);
  const phases = new Float32Array(count);
  const airborne = new Float32Array(count);
  const spins = new Float32Array(count);

  const restY = new Float32Array(count);
  const terminalVel = new Float32Array(count);
  const relaxTime = new Float32Array(count);
  const quadDragCoeff = new Float32Array(count);
  const wakeThreshold = new Float32Array(count);
  const flutterAmp = new Float32Array(count);
  const flutterFreq = new Float32Array(count);
  const tumble = new Float32Array(count);
  const tumbleVel = new Float32Array(count);
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const vz = new Float32Array(count);

  // Initialize every flake nestled on the 3D rolling snow terrain
  for (let i = 0; i < count; i++) {
    const idx = i * 3;
    const angle = rand() * Math.PI * 2;
    const maxR = Math.max(0.4, getSnowTerrainEdgeRadius(angle, 0.12));
    const rad = Math.sqrt(rand()) * maxR;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const floorY = getSnowTerrainHeight(x, z) + 0.012 + rand() * 0.02;

    positions[idx] = x;
    positions[idx + 1] = floorY;
    positions[idx + 2] = z;

    restY[i] = floorY;
    phases[i] = rand();
    airborne[i] = 0;
    spins[i] = (rand() - 0.5) * 2.2;
    tumble[i] = rand() * Math.PI * 2;
    tumbleVel[i] = 0;

    // Physical size & shape hierarchy in glycerin-water snowglobe fluid:
    // 52% fine snow dust & micro-glitter (tiny tau, slow Stokes settling ~16-26s),
    // 36% mid snowflakes & plush clumps (intermediate drag, settling ~9-15s),
    // 12% hero dendritic crystals (higher inertia, flat-plate falling-leaf flutter, settling ~5-10s)
    const tier = rand();
    if (tier < 0.52) {
      const isGlitter = rand() >= 0.62;
      sprites[i] = isGlitter ? 3 : 4;
      sizes[i] = 0.055 + rand() * 0.045;
      terminalVel[i] = 0.092 + rand() * 0.062;
      relaxTime[i] = 0.09 + rand() * 0.055;
      quadDragCoeff[i] = 0.34 + rand() * 0.18;
      wakeThreshold[i] = 0.16 + rand() * 0.34;
      flutterAmp[i] = isGlitter ? 0.065 + rand() * 0.05 : 0.02 + rand() * 0.025;
      flutterFreq[i] = isGlitter ? 2.4 + rand() * 1.4 : 1.5 + rand() * 0.9;
    } else if (tier < 0.88) {
      const sp = rand() < 0.45 ? 2 : rand() < 0.5 ? 0 : 1;
      sprites[i] = sp;
      sizes[i] = 0.10 + rand() * 0.065;
      terminalVel[i] = 0.175 + rand() * 0.095;
      relaxTime[i] = 0.17 + rand() * 0.10;
      quadDragCoeff[i] = 0.54 + rand() * 0.24;
      wakeThreshold[i] = 0.30 + rand() * 0.44;
      flutterAmp[i] = sp === 2 ? 0.045 + rand() * 0.04 : 0.095 + rand() * 0.065;
      flutterFreq[i] = sp === 2 ? 1.4 + rand() * 0.8 : 1.9 + rand() * 1.1;
    } else {
      sprites[i] = rand() < 0.5 ? 0 : 1;
      sizes[i] = 0.165 + rand() * 0.065;
      terminalVel[i] = 0.28 + rand() * 0.13;
      relaxTime[i] = 0.28 + rand() * 0.13;
      quadDragCoeff[i] = 0.72 + rand() * 0.28;
      wakeThreshold[i] = 0.46 + rand() * 0.50;
      flutterAmp[i] = 0.11 + rand() * 0.075;
      flutterFreq[i] = 1.6 + rand() * 0.95;
    }
  }

  const atlasTex = createSnowflakeAtlasTexture();
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const airAttr = new THREE.BufferAttribute(airborne, 1);
  const tumbleAttr = new THREE.BufferAttribute(tumble, 1);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSprite', new THREE.BufferAttribute(sprites, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aAirborne', airAttr);
  geo.setAttribute('aTumble', tumbleAttr);

  const mat = new THREE.ShaderMaterial({
    vertexShader: SNOW_VERTEX_SHADER,
    fragmentShader: SNOW_FRAGMENT_SHADER,
    uniforms: {
      uAtlas: { value: atlasTex },
      uSpriteCount: { value: SPRITE_COUNT },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 7;
  group.add(points);
  disposables.push(atlasTex, geo, mat);

  // --- 3D Incompressible Spherical Fluid State (glycerin-water inside glass dome) ---
  // 1. 3D rigid-vortex angular velocity omega (rad/s): v_vort = omega x r (zero normal flow at glass)
  let omegaX = 0;
  let omegaY = 0;
  let omegaZ = 0;
  // 2. 3D Hill's spherical vortex dipole momentum P (units/s):
  //    v_hill = (1 - 2*r^2/R^2)*P + ((P.r)/R^2)*r  (exact div=0 AND exact v.r=0 at r=R!)
  let hillPx = 0;
  let hillPy = 0;
  let hillPz = 0;
  // 3. Decaying 3D divergence-free ABC turbulence energy (units/s)
  let turbEnergy = 0;
  // 4. Residual bed shear energy for trailing snow-bed erosion after a vigorous shake
  let bedShearEnergy = 0;
  // 5. Decaying convective updraft energy that lofts snow evenly into the upper dome
  let updraftEnergy = 0;

  let activeCount = 0;
  let needsUpload = false;
  let liftCursor = 0;
  let agitateSeq = 1;

  const invSphereR2 = 1 / (innerSphereR * innerSphereR);
  const innerSphereRSq = innerSphereR * innerSphereR;

  // Fast deterministic signed hash in [-1, 1] for zero-allocation per-particle 3D dispersion
  const hashSigned = (n: number): number => {
    let h = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = h ^ (h >>> 16);
    return ((h & 0xffff) / 32767.5) - 1.0;
  };

  // L1-cache-resident 2048-entry sine LUT (max error < 0.0015) for fast 3D curl & flutter trig
  const TRIG_BITS = 11;
  const TRIG_SIZE = 1 << TRIG_BITS;
  const TRIG_MASK = TRIG_SIZE - 1;
  const TRIG_QUARTER = TRIG_SIZE >> 2;
  const RAD_TO_LUT = TRIG_SIZE / (Math.PI * 2);
  const sinLUT = new Float32Array(TRIG_SIZE);
  for (let k = 0; k < TRIG_SIZE; k++) {
    sinLUT[k] = Math.sin((k / TRIG_SIZE) * Math.PI * 2);
  }

  // Precomputed O(1) lookup tables (zero Math.pow / iterative loops inside hot particle update)
  const TREE_LUT_SIZE = 64;
  const invTreeHeight = TREE_LUT_SIZE / TREE_HEIGHT;
  const treeRadiusLUT = new Float32Array(TREE_LUT_SIZE + 1);
  for (let k = 0; k <= TREE_LUT_SIZE; k++) {
    // Slightly inset from extreme needle tips (0.94x) so flakes can graze outer boughs naturally
    treeRadiusLUT[k] = getOuterFoliageRadiusAt(k / TREE_LUT_SIZE) * 0.94;
  }

  const EDGE_LUT_SIZE = 128;
  const EDGE_LUT_MASK = EDGE_LUT_SIZE - 1;
  const RAD_TO_EDGE = EDGE_LUT_SIZE / (Math.PI * 2);
  const edgeRadiusLUT = new Float32Array(EDGE_LUT_SIZE);
  for (let k = 0; k < EDGE_LUT_SIZE; k++) {
    const ang = (k / EDGE_LUT_SIZE) * Math.PI * 2;
    edgeRadiusLUT[k] = Math.max(0.4, getSnowTerrainEdgeRadius(ang, 0.12));
  }

  const agitate = (
    impulseX = 0,
    impulseY = 0,
    impulseZ = 0,
    intensity = 1.0,
    continuous = false
  ) => {
    const clamped = Math.max(0.08, Math.min(2.2, intensity));
    const gain = continuous ? 0.45 : 1.0;

    // Normalize/soft-clamp raw directional impulse so fluid receives realistic inertia
    const impMag = Math.hypot(impulseX, impulseY, impulseZ);
    const ix = impMag > 0.001 ? impulseX : 0;
    const iy = impMag > 0.001 ? impulseY : continuous ? 0.2 : 0.85;
    const iz = impMag > 0.001 ? impulseZ : 0;

    // 1. Spin up 3D fluid vorticity:
    //    Keep swirl gentle & mostly azimuthal (omegaY) with very subtle roll (omegaX/Z)
    //    so centrifugal force never plasters snow to the glass and roll never empties one side of the dome.
    const swirlSign = Math.abs(ix) > 0.04 ? Math.sign(ix) : Math.abs(iz) > 0.04 ? Math.sign(iz) : 1;
    omegaY = THREE.MathUtils.clamp(
      omegaY + swirlSign * (0.32 + Math.abs(ix) * 0.34 + Math.abs(iz) * 0.24) * clamped * gain,
      -1.35,
      1.35
    );
    omegaZ = THREE.MathUtils.clamp(omegaZ - ix * 0.14 * clamped * gain, -0.35, 0.35);
    omegaX = THREE.MathUtils.clamp(omegaX + iz * 0.14 * clamped * gain, -0.35, 0.35);

    // 2. Inject gentle 3D Hill's spherical vortex dipole momentum:
    const lateralMag = Math.hypot(ix, iz);
    const plumeDrive = (Math.abs(iy) * 0.55 + lateralMag * 0.45 + 0.28) * clamped * gain;
    hillPx = THREE.MathUtils.clamp(hillPx + ix * 0.24 * clamped * gain, -0.65, 0.65);
    hillPy = THREE.MathUtils.clamp(hillPy - plumeDrive * 0.38, -0.85, 0.65);
    hillPz = THREE.MathUtils.clamp(hillPz + iz * 0.24 * clamped * gain, -0.65, 0.65);

    // 3. Energize 3D turbulent dispersion, convective updraft, & bed shear
    turbEnergy = Math.min(2.8, turbEnergy + clamped * (continuous ? 0.62 : 1.55));
    updraftEnergy = Math.min(2.6, updraftEnergy + clamped * (continuous ? 0.58 : 1.45));
    bedShearEnergy = Math.min(2.8, bedShearEnergy + clamped * (continuous ? 0.50 : 1.45));

    // Immediate inertial impulse + isotropic 3D turbulent dispersion so shaking spreads flakes
    // throughout the full interior dome volume instead of herding them into clumps or onto the glass.
    const shearStress = clamped * (continuous ? 0.78 : 1.45);
    agitateSeq = (agitateSeq + 1) | 0;
    const seqSalt = Math.imul(agitateSeq, 0x9e3779b1);
    const kickScale = continuous ? 0.38 : 0.80;
    const burstSpread = (0.95 + clamped * 1.05) * (continuous ? 0.62 : 1.0);

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const isAirborne = airborne[i] > 0.02;

      if (!isAirborne) {
        // Shields bed erosion: lighter grains erode first, heavier grains need stronger local shear
        const hWake = 0.5 + 0.5 * hashSigned(i * 73 + seqSalt);
        const localStress = shearStress * (0.62 + hWake * 0.76);
        if (localStress < wakeThreshold[i]) continue;
        positions[idx + 1] = restY[i] + 0.02;
        airborne[i] = 0.25;
      }

      // Compute local incompressible fluid velocity at particle position (with viscous no-slip wall taper)
      const rx = positions[idx];
      const ry = positions[idx + 1] - GLOBE_CENTER_Y;
      const rz = positions[idx + 2];
      const r2 = rx * rx + ry * ry + rz * rz;
      const rNorm2 = Math.min(1.0, r2 * invSphereR2);
      const swirlProfile = 1.0 - 0.76 * rNorm2 * rNorm2;
      const pDotR = (hillPx * rx + hillPy * ry + hillPz * rz) * invSphereR2;
      const coreFactor = 1.0 - 2.0 * rNorm2;

      const fvX = (omegaY * rz - omegaZ * ry) * swirlProfile + coreFactor * hillPx + pDotR * rx;
      const fvY = (omegaZ * rx - omegaX * rz) * swirlProfile + coreFactor * hillPy + pDotR * ry;
      const fvZ = (omegaX * ry - omegaY * rx) * swirlProfile + coreFactor * hillPz + pDotR * rz;

      // Per-particle 3D turbulent burst dispersion (breaks up sheets & prevents octant clumping)
      const hX = hashSigned(i * 197 + seqSalt + 17);
      const hY = hashSigned(i * 313 + seqSalt + 53);
      const hZ = hashSigned(i * 461 + seqSalt + 97);

      // Lighter flakes (smaller tau) couple faster to the fluid surge
      const coupling = (0.38 / (relaxTime[i] + 0.14)) * kickScale;
      const cClamped = Math.min(0.88, coupling);
      vx[i] += (fvX - vx[i]) * cClamped;
      vy[i] += (fvY - vy[i]) * cClamped;
      vz[i] += (fvZ - vz[i]) * cClamped;

      if (!isAirborne) {
        // Launch eroded grains into a wide 3D distribution (both inward over the tree and across all azimuths)
        const stratRand = 0.5 + 0.5 * hY;
        const grainLift = (1.15 + plumeDrive * 0.65 + clamped * 0.55) / (relaxTime[i] * 1.9 + 0.48);
        vy[i] = Math.max(vy[i], 0.65) + grainLift * (0.45 + stratRand * 1.25);

        // Gently bias outer-rim grains slightly inward so they loft into the central dome volume
        const horizR = Math.hypot(rx, rz);
        const inwardBias = horizR > 0.35 ? -0.36 * (horizR / innerSphereR) : 0;
        const invH = horizR > 0.001 ? 1 / horizR : 0;
        vx[i] += hX * burstSpread * 1.15 + rx * invH * inwardBias * burstSpread;
        vz[i] += hZ * burstSpread * 1.15 + rz * invH * inwardBias * burstSpread;

        tumbleVel[i] = (spins[i] * 1.4 + (stratRand - 0.5) * 3.0) * clamped;
      } else {
        // Scatter airborne flakes isotropically so repeated shakes spread the cloud further
        const airScatter = burstSpread * (continuous ? 0.58 : 0.85);
        vx[i] += hX * airScatter;
        vy[i] += hY * airScatter * 0.90 + 0.32 * clamped * kickScale;
        vz[i] += hZ * airScatter;
        tumbleVel[i] += (spins[i] * 0.65 + (Math.abs(fvX) + Math.abs(fvZ)) * 0.4) * kickScale;
      }
    }

    needsUpload = true;
    activeCount = Math.max(activeCount, 1);
  };

  let prevTime = 0;

  const update = (elapsedTime: number, gravX = 0, gravY = -1, gravZ = 0) => {
    const dt = Math.min(0.05, Math.max(0.001, elapsedTime - prevTime));
    prevTime = elapsedTime;

    // Normalize 3D gravity direction vector (defaults to straight down: 0, -1, 0)
    const gLen = Math.hypot(gravX, gravY, gravZ);
    const gx = gLen > 0.001 ? gravX / gLen : 0;
    const gy = gLen > 0.001 ? gravY / gLen : -1;
    const gz = gLen > 0.001 ? gravZ / gLen : 0;

    // If the phone is tilted steeply or turned upside-down, gravity naturally dislodges settled snow!
    const tiltAwayFromDown = Math.max(0, gy + 0.82);

    const fluidEnergy =
      Math.abs(omegaX) +
      Math.abs(omegaY) +
      Math.abs(omegaZ) +
      Math.abs(hillPx) +
      Math.abs(hillPy) +
      Math.abs(hillPz) +
      turbEnergy +
      updraftEnergy +
      bedShearEnergy;

    if (activeCount === 0 && !needsUpload && fluidEnergy < 0.015 && tiltAwayFromDown < 0.02) {
      return;
    }

    // Viscous dissipation of the 3D fluid modes in glycerin-water:
    // - Large-scale swirl (omega) decays smoothly (~3s)
    // - Hill's dipole slosh decays quickly (~1.2s) so it never pins flakes to one pole
    // - Small-scale turbulent eddies linger slightly longer (~2.2s) to keep snow well-dispersed
    const omegaDecay = Math.exp(-dt * 0.38);
    omegaX *= omegaDecay;
    omegaY *= omegaDecay;
    omegaZ *= omegaDecay;
    if (Math.abs(omegaX) < 0.002) omegaX = 0;
    if (Math.abs(omegaY) < 0.002) omegaY = 0;
    if (Math.abs(omegaZ) < 0.002) omegaZ = 0;

    const hillDecay = Math.exp(-dt * 1.15);
    hillPx *= hillDecay;
    hillPy *= hillDecay;
    hillPz *= hillDecay;
    if (Math.abs(hillPx) < 0.002) hillPx = 0;
    if (Math.abs(hillPy) < 0.002) hillPy = 0;
    if (Math.abs(hillPz) < 0.002) hillPz = 0;

    turbEnergy *= Math.exp(-dt * 0.48);
    if (turbEnergy < 0.003) turbEnergy = 0;

    updraftEnergy *= Math.exp(-dt * 0.92);
    if (updraftEnergy < 0.004) updraftEnergy = 0;

    bedShearEnergy *= Math.exp(-dt * 1.15);
    if (bedShearEnergy < 0.008) bedShearEnergy = 0;

    // Trailing fluid-shear erosion off the snow bed while near-bottom current is strong
    if (bedShearEnergy > 0.06) {
      const wakeBudget = Math.min(72, Math.ceil(bedShearEnergy * 58 * dt * 60));
      let woken = 0;
      const wakeSalt = ((elapsedTime * 1000) | 0) ^ (agitateSeq * 37);
      for (let step = 0; step < wakeBudget * 2 && woken < wakeBudget; step++) {
        const i = (liftCursor + step * 7) % count;
        if (airborne[i] <= 0.01 && bedShearEnergy * 0.85 >= wakeThreshold[i]) {
          const idx = i * 3;
          positions[idx + 1] = restY[i] + 0.02;
          airborne[i] = 0.25;
          const rx = positions[idx];
          const ry = positions[idx + 1] - GLOBE_CENTER_Y;
          const rz = positions[idx + 2];
          const hX = hashSigned(i * 131 + wakeSalt);
          const hY = 0.5 + 0.5 * hashSigned(i * 227 + wakeSalt + 13);
          const hZ = hashSigned(i * 359 + wakeSalt + 29);
          const spread = 0.45 + bedShearEnergy * 0.48;
          vx[i] = (omegaY * rz - omegaZ * ry) * 0.45 + hX * spread;
          vy[i] = (0.72 + bedShearEnergy * 0.72) * (0.45 + hY * 0.95) / (relaxTime[i] * 2.0 + 0.62);
          vz[i] = (omegaX * ry - omegaY * rx) * 0.45 + hZ * spread;
          woken++;
        }
      }
      liftCursor = (liftCursor + wakeBudget * 13) % count;
    }

    // Gravity-driven avalanche/release when mobile phone is tilted sideways or flipped upside-down
    if (tiltAwayFromDown > 0.02) {
      const releaseBudget = Math.min(80, Math.ceil(tiltAwayFromDown * 52 * dt * 60));
      let released = 0;
      for (let step = 0; step < releaseBudget * 2 && released < releaseBudget; step++) {
        const i = (liftCursor + step * 11) % count;
        if (airborne[i] <= 0.01) {
          const idx = i * 3;
          positions[idx + 1] = restY[i] + 0.015;
          airborne[i] = 0.08;
          const gKick = (0.45 + tiltAwayFromDown * 0.55) * terminalVel[i];
          vx[i] = gx * gKick;
          vy[i] = Math.max(0.06, gy * gKick);
          vz[i] = gz * gKick;
          released++;
        }
      }
      liftCursor = (liftCursor + releaseBudget * 17) % count;
    }

    // Precompute time-drifting phases for 3D divergence-free ABC turbulence field
    // Higher wavenumber (2.65) creates multiple realistic eddies inside the dome instead of one giant lobe
    const kAbc = 2.65;
    const phiX = elapsedTime * 0.92;
    const phiY = elapsedTime * 0.76;
    const phiZ = elapsedTime * 0.84;
    // Calm glycerin-water has minimal thermal micro-convection; turbulence dominates during & after shakes
    const turbAmp = 0.014 + turbEnergy * 0.24;
    const microDispAmp = turbEnergy * 0.82;
    const updraftAmp = updraftEnergy * 1.15;
    const wallPushGain = 0.18 + turbEnergy * 0.46;
    const seqPhaseOffset = (agitateSeq * 137) & TRIG_MASK;
    const tumbleDrag = Math.exp(-dt * 1.35);

    // Build an orthonormal basis (u, w) perpendicular to 3D gravity (gx, gy, gz)
    // so anisotropic falling-leaf flutter always glides orthogonal to gravity (even when phone is tilted!)
    let perpAx = 1;
    let perpAy = 0;
    let perpAz = 0;
    if (Math.abs(gx) > 0.85) {
      perpAx = 0;
      perpAy = 1;
      perpAz = 0;
    }
    // u = normalize(g x perpA)
    let ux = gy * perpAz - gz * perpAy;
    let uy = gz * perpAx - gx * perpAz;
    let uz = gx * perpAy - gy * perpAx;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;
    // w = g x u
    const wx = gy * uz - gz * uy;
    const wy = gz * ux - gx * uz;
    const wz = gx * uy - gy * ux;

    const halfDt = 0.5 * dt;
    const bedFriction = Math.exp(-dt * 7.5);
    const invTumbleDrag = 1.0 - tumbleDrag;
    const kAbcLut = kAbc * RAD_TO_LUT;
    const phiXLut = phiX * RAD_TO_LUT;
    const phiYLut = phiY * RAD_TO_LUT;
    const phiZLut = phiZ * RAD_TO_LUT;
    const treeMinCheckY = TREE_BOTTOM_Y - 0.15;
    const treeMaxCheckY = TREE_TOP_Y + 0.25;
    const treeColMaxY = TREE_TOP_Y + 0.08;

    let suspended = 0;

    for (let i = 0; i < count; i++) {
      const oldVx = vx[i];
      const oldVy = vy[i];
      const oldVz = vz[i];
      if (airborne[i] <= 0.001 && oldVx === 0 && oldVy === 0 && oldVz === 0) {
        continue;
      }

      const idx = i * 3;
      const px = positions[idx];
      const py = positions[idx + 1];
      const pz = positions[idx + 2];

      // Relative coordinates from sphere center
      const rx = px;
      const ry = py - GLOBE_CENTER_Y;
      const rz = pz;
      const r2 = rx * rx + ry * ry + rz * rz;
      const rNorm2 = r2 < innerSphereRSq ? r2 * invSphereR2 : 1.0;

      // 1. Incompressible 3D vorticity flow with viscous no-slip wall taper:
      //    Peaks in the interior and softens near the stationary glass so centrifugal force doesn't pin flakes to the dome.
      const swirlProfile = 1.0 - 0.76 * rNorm2 * rNorm2;
      let fvX = (omegaY * rz - omegaZ * ry) * swirlProfile;
      let fvY = (omegaZ * rx - omegaX * rz) * swirlProfile;
      let fvZ = (omegaX * ry - omegaY * rx) * swirlProfile;

      // 2. Exact incompressible Hill's spherical vortex dipole:
      //    v_hill = (1 - 2 r^2/R^2) P + ((P . r) / R^2) r
      const pDotR = (hillPx * rx + hillPy * ry + hillPz * rz) * invSphereR2;
      const coreFactor = 1.0 - 2.0 * rNorm2;
      fvX += coreFactor * hillPx + pDotR * rx;
      fvY += coreFactor * hillPy + pDotR * ry;
      fvZ += coreFactor * hillPz + pDotR * rz;

      // 3. Divergence-free 3D ABC curl turbulence via L1-cache LUT + per-particle phase-decorrelated micro-eddies
      //    so neighboring flakes diffuse apart instead of locking into Lagrangian stagnation pockets.
      const wallDamp = 1.0 - 0.72 * rNorm2 * rNorm2;
      if (wallDamp > 0.01) {
        const ixLut = ((px * kAbcLut + phiXLut) | 0) & TRIG_MASK;
        const iyLut = ((py * kAbcLut + phiYLut) | 0) & TRIG_MASK;
        const izLut = ((pz * kAbcLut + phiZLut) | 0) & TRIG_MASK;
        const amp = turbAmp * wallDamp;
        fvX += (sinLUT[izLut] + sinLUT[(iyLut + TRIG_QUARTER) & TRIG_MASK]) * amp;
        fvY += (sinLUT[ixLut] + sinLUT[(izLut + TRIG_QUARTER) & TRIG_MASK]) * amp;
        fvZ += (sinLUT[iyLut] + sinLUT[(ixLut + TRIG_QUARTER) & TRIG_MASK]) * amp;

        if (microDispAmp > 0.008) {
          // Slowly-evolving per-particle 3D turbulent gust so flakes disperse smoothly throughout the entire dome
          const pSeed = (phases[i] * TRIG_SIZE) | 0;
          const m1 = (((elapsedTime * 0.62 * RAD_TO_LUT) | 0) + pSeed * 3 + seqPhaseOffset) & TRIG_MASK;
          const m2 = (((elapsedTime * 0.48 * RAD_TO_LUT) | 0) + pSeed * 5 + seqPhaseOffset * 2) & TRIG_MASK;
          const m3 = (((elapsedTime * 0.56 * RAD_TO_LUT) | 0) + pSeed * 7 + seqPhaseOffset * 3) & TRIG_MASK;
          const mAmp = microDispAmp * (0.45 + 0.55 * wallDamp);
          fvX += sinLUT[m1] * mAmp;
          fvY += sinLUT[m2] * mAmp * 0.85;
          fvZ += sinLUT[m3] * mAmp;
        }
      }

      // 3a-up. Convective shake updraft: lofts snow evenly from the lower/mid dome up toward the crown,
      //        stratified by each particle's phase so flakes spread from bottom to top instead of bunching at one height.
      if (updraftAmp > 0.01) {
        const heightNorm = Math.max(0, Math.min(1, (py - 0.6) * 0.24)); // 0 at floor, 1 near crown (4.75)
        const targetCeiling = 0.32 + phases[i] * 0.66; // per-flake vertical target spread across dome height
        const riseRoom = Math.max(0, targetCeiling - heightNorm);
        fvY += updraftAmp * (0.25 + riseRoom * 1.85);
      }

      // 3a. Soft viscous wall-eddy peel-back near the glass dome so flakes don't hug the outer shell
      if (rNorm2 > 0.68 && r2 > 0.01) {
        const edgeFrac = (rNorm2 - 0.68) * 3.125; // 0..1 near glass
        const invR = 1.0 / Math.sqrt(r2);
        const inward = edgeFrac * wallPushGain;
        fvX -= rx * invR * inward;
        fvY -= ry * invR * inward * 0.55;
        fvZ -= rz * invR * inward;
      }

      // 3b. Fluid streamline deflection around the central Christmas tree cone (O(1) LUT)
      if (py > treeMinCheckY && py < treeMaxCheckY) {
        let tTree = (py - TREE_BOTTOM_Y) * invTreeHeight;
        let rTree: number;
        if (tTree <= 0) rTree = treeRadiusLUT[0];
        else if (tTree >= TREE_LUT_SIZE) rTree = treeRadiusLUT[TREE_LUT_SIZE];
        else {
          const k0 = tTree | 0;
          rTree = treeRadiusLUT[k0] + (treeRadiusLUT[k0 + 1] - treeRadiusLUT[k0]) * (tTree - k0);
        }
        const horizSq = px * px + pz * pz;
        const influenceR = rTree + 0.36;
        if (horizSq < influenceR * influenceR && horizSq > 0.0001) {
          const horizR = Math.sqrt(horizSq);
          const prox = 1.0 - (horizR > rTree ? (horizR - rTree) * 2.7777778 : 0.0);
          const invH = 1.0 / horizR;
          const radX = px * invH;
          const radZ = pz * invH;
          const fInward = -(fvX * radX + fvZ * radZ);
          if (fInward > 0) {
            const deflect = fInward * prox * 0.92;
            fvX += radX * deflect;
            fvZ += radZ * deflect;
            fvY += deflect * 0.28;
          }
        }
      }

      // 4. Physical Stokes + Quadratic hydrodynamic drag, buoyancy-corrected 3D gravity,
      //    and anisotropic "falling-leaf" hydrodynamic flutter orthogonal to gravity.
      const vt = terminalVel[i];
      const fFreq = flutterFreq[i];
      const phase = phases[i];
      const fIdx = (((elapsedTime * fFreq + phase * 6.2831853) * RAD_TO_LUT) | 0) & TRIG_MASK;
      const fIdx2 = (((elapsedTime * fFreq * 0.73 + phase * 10.3831853) * RAD_TO_LUT) | 0) & TRIG_MASK;
      const fSin = sinLUT[fIdx];
      const fCos = sinLUT[(fIdx2 + TRIG_QUARTER) & TRIG_MASK];

      const fAmp = flutterAmp[i];
      const flutterU = fSin * fAmp;
      const flutterW = fCos * fAmp * 0.85;
      const vtMod = vt * (1.0 + 0.14 * (fSin * fSin - 0.5));

      const targetVx = fvX + gx * vtMod + ux * flutterU + wx * flutterW;
      const targetVy = fvY + gy * vtMod + uy * flutterU + wy * flutterW;
      const targetVz = fvZ + gz * vtMod + uz * flutterU + wz * flutterW;

      const slipX = targetVx - oldVx;
      const slipY = targetVy - oldVy;
      const slipZ = targetVz - oldVz;
      const slipSpeed = Math.sqrt(slipX * slipX + slipY * slipY + slipZ * slipZ);

      // Unconditionally stable rational Padé approximation of 1 - exp(-dt / tauEff)
      const xDrag = (dt * (1.0 + quadDragCoeff[i] * slipSpeed)) / relaxTime[i];
      const alpha = xDrag / (1.0 + 0.5 * xDrag + 0.1666667 * xDrag * xDrag);

      let newVx = oldVx + slipX * alpha;
      let newVy = oldVy + slipY * alpha;
      let newVz = oldVz + slipZ * alpha;

      // Fluid-shear & falling-leaf coupled tumble dynamics
      const sp = spins[i];
      const naturalRock = fCos * fFreq * 0.55 + sp * 0.25;
      const nextTumbleVel = tumbleVel[i] * tumbleDrag + naturalRock * invTumbleDrag + slipSpeed * sp * dt * 0.55;
      tumbleVel[i] = nextTumbleVel;
      tumble[i] += nextTumbleVel * dt;

      // Trapezoidal integration for smooth, inertia-preserving trajectories
      let nxPos = px + (oldVx + newVx) * halfDt;
      let nyPos = py + (oldVy + newVy) * halfDt;
      let nzPos = pz + (oldVz + newVz) * halfDt;

      // 5. Christmas tree foliage collision & sloped bough sliding
      if (nyPos >= TREE_BOTTOM_Y && nyPos <= treeColMaxY) {
        let tTree = (nyPos - TREE_BOTTOM_Y) * invTreeHeight;
        let rTree: number;
        if (tTree <= 0) rTree = treeRadiusLUT[0];
        else if (tTree >= TREE_LUT_SIZE) rTree = treeRadiusLUT[TREE_LUT_SIZE];
        else {
          const k0 = tTree | 0;
          rTree = treeRadiusLUT[k0] + (treeRadiusLUT[k0 + 1] - treeRadiusLUT[k0]) * (tTree - k0);
        }
        const hSq = nxPos * nxPos + nzPos * nzPos;
        if (hSq < rTree * rTree) {
          let outX = 1;
          let outZ = 0;
          if (hSq > 0.00001) {
            const invHDist = 1.0 / Math.sqrt(hSq);
            outX = nxPos * invHDist;
            outZ = nzPos * invHDist;
          }

          nxPos = outX * (rTree + 0.012);
          nzPos = outZ * (rTree + 0.012);

          const cnx = outX * 0.927;
          const cny = 0.375;
          const cnz = outZ * 0.927;
          const vDotCone = newVx * cnx + newVy * cny + newVz * cnz;
          if (vDotCone < 0) {
            newVx = (newVx - 1.05 * vDotCone * cnx) * 0.76;
            newVy = (newVy - 1.05 * vDotCone * cny) * 0.76;
            newVz = (newVz - 1.05 * vDotCone * cnz) * 0.76;
          }
        }
      }

      // 6. Confine strictly inside the crystal glass sphere with viscous boundary-layer glide
      const dx = nxPos;
      const dy = nyPos - GLOBE_CENTER_Y;
      const dz = nzPos;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq > innerSphereRSq) {
        const invDist = 1.0 / Math.sqrt(distSq);
        const nx = dx * invDist;
        const ny = dy * invDist;
        const nz = dz * invDist;

        nxPos = nx * innerSphereR;
        nyPos = GLOBE_CENTER_Y + ny * innerSphereR;
        nzPos = nz * innerSphereR;

        const vDotN = newVx * nx + newVy * ny + newVz * nz;
        if (vDotN > 0) {
          // Gentle inward rebound off the glass wall so flakes re-enter the interior fluid instead of sticking
          const rebound = 1.24 * vDotN;
          newVx = (newVx - rebound * nx) * 0.88;
          newVy = (newVy - rebound * ny) * 0.88;
          newVz = (newVz - rebound * nz) * 0.88;
        }
      }

      vx[i] = newVx;
      vy[i] = newVy;
      vz[i] = newVz;
      positions[idx] = nxPos;
      positions[idx + 1] = nyPos;
      positions[idx + 2] = nzPos;

      // Fast path: max snow terrain height is 1.42, so skip terrain height evaluation when well above ground
      if (nyPos > 1.50) {
        airborne[i] = 1.0;
        suspended += 1;
        continue;
      }

      // 7. Settle & slide smoothly on the 3D undulating snow terrain
      let terrainY = getSnowTerrainHeight(nxPos, nzPos) + 0.014;
      if (nyPos <= terrainY) {
        let ang = Math.atan2(nzPos, nxPos);
        if (ang < 0) ang += Math.PI * 2;
        const maxFloorR = edgeRadiusLUT[((ang * RAD_TO_EDGE) | 0) & EDGE_LUT_MASK];
        const rFloorSq = nxPos * nxPos + nzPos * nzPos;
        if (rFloorSq > maxFloorR * maxFloorR) {
          const clampR = (maxFloorR * 0.98) / Math.sqrt(rFloorSq);
          nxPos *= clampR;
          nzPos *= clampR;
          positions[idx] = nxPos;
          positions[idx + 2] = nzPos;
          terrainY = getSnowTerrainHeight(nxPos, nzPos) + 0.014;
        }
        positions[idx + 1] = terrainY;
        restY[i] = terrainY;

        if (gy < -0.55) {
          const horizSpeedSq = newVx * newVx + newVz * newVz;
          if (newVy <= 0.05 && horizSpeedSq < 0.018 && bedShearEnergy < 0.14) {
            vx[i] = 0;
            vy[i] = 0;
            vz[i] = 0;
            tumbleVel[i] = 0;
            airborne[i] = 0;
          } else {
            vx[i] = newVx * bedFriction;
            vz[i] = newVz * bedFriction;
            vy[i] = newVy > 0 ? newVy * 0.25 : 0;
            const slideAlpha = Math.sqrt(horizSpeedSq) * 1.1 + 0.08;
            airborne[i] = slideAlpha < 0.45 ? slideAlpha : 0.45;
            suspended += 1;
          }
        } else {
          vy[i] = newVy > 0 ? newVy : 0;
          airborne[i] = airborne[i] > 0.2 ? airborne[i] : 0.2;
          suspended += 1;
        }
      } else {
        // Crisp touchdown blend right at the snowpack surface (final 0.06 units, never mid-air)
        const aboveTerrain = nyPos - terrainY;
        if (aboveTerrain >= 0.06) {
          airborne[i] = 1.0;
        } else {
          const s = aboveTerrain * 16.6666667;
          airborne[i] = s * s * (3.0 - 2.0 * s);
        }
        suspended += 1;
      }
    }

    activeCount = suspended;
    needsUpload = false;
    posAttr.needsUpdate = true;
    airAttr.needsUpdate = true;
    tumbleAttr.needsUpdate = true;
  };

  return {
    group,
    update,
    agitate,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
