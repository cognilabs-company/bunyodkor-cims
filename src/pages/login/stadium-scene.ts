/**
 * "Stadion" — the 3D login scene (lazy-loaded chunk).
 *
 * A floodlit football pitch in front of one goal. The ball follows the
 * pointer across the grass (rolling by the distance it travels), the
 * floodlights switch on one by one during the intro, the crowd in the stands
 * flickers with camera flashes, and the login result plays out as a shot:
 * a goal (net bulge, confetti, flashes) on success, the post on error.
 *
 * Night in dark mode, a sunny afternoon in light mode. All GPU resources are
 * disposed in dispose(); rendering pauses while the tab is hidden.
 */
import * as THREE from "three";

export type FocusMode = "none" | "user" | "password";

export interface StadiumScene {
  setTheme(dark: boolean): void;
  setFocus(mode: FocusMode): void;
  /** 0..1 — how much has been typed; the crowd gets louder (more flashes). */
  setCharge(value: number): void;
  /** Ball goes to the penalty spot and waits for the result. */
  prepareShot(): void;
  goal(): Promise<void>;
  miss(): Promise<void>;
  dispose(): void;
}

type Options = {
  dark: boolean;
  reduced: boolean;
  mobile: boolean;
  /** Called once if the device can't keep a usable frame rate. */
  onLowFps?: () => void;
};

// ---------------------------------------------------------------------------
// Pitch geometry (stylised units; the goal is at x = -GOAL_X)
// ---------------------------------------------------------------------------
const L = 100; // pitch length
const W = 64; // pitch width
const GOAL_X = L / 2;
const GOAL_HW = 7; // half width of the goal mouth
const GOAL_H = 5;
const GOAL_D = 4;
const BALL_R = 0.95;
const SPOT_X = -GOAL_X + 11;

const BRAND = {
  blue: new THREE.Color("#1d4ed8"),
  gold: new THREE.Color("#fbbf24"),
  green: new THREE.Color("#22c55e"),
  red: new THREE.Color("#ef4444"),
  white: new THREE.Color("#ffffff"),
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------
function pitchTexture(maxAniso: number) {
  // The plane is 140 x 100 units; 16 px per unit.
  const PX = 16;
  const PW = 140;
  const PH = 100;
  const { c, g } = canvas(PW * PX, PH * PX);
  const ox = ((PW - L) / 2) * PX;
  const oy = ((PH - W) / 2) * PX;
  // mowed stripes across the whole plane, aligned to the pitch
  const stripes = 20;
  const sw = (L * PX) / stripes;
  const first = ox - Math.ceil(ox / sw) * sw;
  for (let x = first, i = 0; x < c.width; x += sw, i++) {
    g.fillStyle = i % 2 === 0 ? "#2f8f3a" : "#287f33";
    g.fillRect(Math.floor(x), 0, Math.ceil(sw) + 1, c.height);
  }
  // subtle noise
  const n = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < n.data.length; i += 4) {
    const r = (Math.random() - 0.5) * 14;
    n.data[i] += r;
    n.data[i + 1] += r * 1.2;
    n.data[i + 2] += r * 0.6;
  }
  g.putImageData(n, 0, 0);
  // lines
  g.strokeStyle = "rgba(255,255,255,0.92)";
  g.lineWidth = 0.22 * PX;
  const X = (u: number) => ox + (u + L / 2) * PX;
  const Y = (v: number) => oy + (v + W / 2) * PX;
  g.strokeRect(X(-L / 2), Y(-W / 2), L * PX, W * PX);
  g.beginPath();
  g.moveTo(X(0), Y(-W / 2));
  g.lineTo(X(0), Y(W / 2));
  g.stroke();
  g.beginPath();
  g.arc(X(0), Y(0), 9.15 * PX, 0, Math.PI * 2);
  g.stroke();
  const spot = (u: number, v: number, r = 0.35) => {
    g.beginPath();
    g.arc(X(u), Y(v), r * PX, 0, Math.PI * 2);
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.fill();
  };
  spot(0, 0);
  for (const side of [-1, 1]) {
    const gx = side * (L / 2);
    // penalty area 16.5 x 40.3, goal area 5.5 x 18.3 (stretched to our goal)
    g.strokeRect(side < 0 ? X(gx) : X(gx - 16.5), Y(-20.15), 16.5 * PX, 40.3 * PX);
    g.strokeRect(side < 0 ? X(gx) : X(gx - 5.5), Y(-GOAL_HW - 2.5), 5.5 * PX, (GOAL_HW + 2.5) * 2 * PX);
    spot(gx - side * 11, 0);
    // penalty arc
    g.save();
    g.beginPath();
    g.rect(side < 0 ? X(gx + 16.5) : 0, 0, side < 0 ? c.width : X(gx - 16.5), c.height);
    g.clip();
    g.beginPath();
    g.arc(X(gx - side * 11), Y(0), 9.15 * PX, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  // corner arcs
  for (const [u, v, a0] of [
    [-L / 2, -W / 2, 0],
    [L / 2, -W / 2, Math.PI / 2],
    [L / 2, W / 2, Math.PI],
    [-L / 2, W / 2, Math.PI * 1.5],
  ] as const) {
    g.beginPath();
    g.arc(X(u), Y(v), 1 * PX, a0, a0 + Math.PI / 2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

/** Truncated-icosahedron ball texture: the Voronoi cells of the 12
 * icosahedron vertices (black pentagons) and 20 face centres (white
 * hexagons) on the sphere, with dark seams on the cell borders. */
function ballTexture() {
  const W2 = 512;
  const H2 = 256;
  const { c, g } = canvas(W2, H2);
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((v) => new THREE.Vector3(...(v as [number, number, number])).normalize());
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const centres = faces.map(([a, b, d]) =>
    new THREE.Vector3().add(verts[a]).add(verts[b]).add(verts[d]).normalize(),
  );
  const pts = [...verts, ...centres];
  const img = g.createImageData(W2, H2);
  const dir = new THREE.Vector3();
  for (let y = 0; y < H2; y++) {
    const phi = (y / H2) * Math.PI;
    for (let x = 0; x < W2; x++) {
      const th = (x / W2) * Math.PI * 2;
      dir.set(-Math.cos(th) * Math.sin(phi), Math.cos(phi), Math.sin(th) * Math.sin(phi));
      let b1 = -2;
      let b2 = -2;
      let i1 = 0;
      for (let i = 0; i < pts.length; i++) {
        const d = pts[i].dot(dir);
        if (d > b1) {
          b2 = b1;
          b1 = d;
          i1 = i;
        } else if (d > b2) b2 = d;
      }
      const seam = b1 - b2 < 0.012;
      const black = i1 < 12;
      const shade = 0.92 + 0.08 * Math.random();
      let r = black ? 22 : 246;
      let gg = black ? 26 : 247;
      let bb = black ? 40 : 250;
      if (seam) {
        r = 70;
        gg = 76;
        bb = 92;
      }
      const k = (y * W2 + x) * 4;
      img.data[k] = r * shade;
      img.data[k + 1] = gg * shade;
      img.data[k + 2] = bb * shade;
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Stand seating: rows of blue seats with the club name picked out in gold. */
function seatsTexture(word: string) {
  const { c, g } = canvas(2048, 512);
  const rows = 34;
  const cols = 230;
  const cw = c.width / cols;
  const rh = c.height / rows;
  // rasterise the word to a mask at seat resolution
  const m = canvas(cols, rows);
  m.g.fillStyle = "#000";
  m.g.fillRect(0, 0, cols, rows);
  m.g.fillStyle = "#fff";
  m.g.font = `900 ${Math.round(rows * 0.44)}px Inter, Arial, sans-serif`;
  m.g.textAlign = "center";
  m.g.textBaseline = "middle";
  // twice, so a whole word is in view whichever part of the stand is seen
  m.g.fillText(word, cols * 0.27, rows * 0.52);
  m.g.fillText(word, cols * 0.73, rows * 0.52);
  const mask = m.g.getImageData(0, 0, cols, rows).data;
  g.fillStyle = "#0b1120";
  g.fillRect(0, 0, c.width, c.height);
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const on = mask[(r * cols + k) * 4] > 110;
      g.fillStyle = on ? "#facc15" : r % 2 ? "#1e3a8a" : "#1d4ed8";
      g.fillRect(k * cw + 1, r * rh + 1.5, cw - 2, rh - 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function netTexture() {
  const { c, g } = canvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 3;
  for (let i = 0; i <= 256; i += 32) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 256);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(256, i);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function lampTexture() {
  const { c, g } = canvas(128, 64);
  g.fillStyle = "#0f172a";
  g.fillRect(0, 0, 128, 64);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 8; x++) {
      const gr = g.createRadialGradient(8 + x * 16, 8 + y * 16, 0, 8 + x * 16, 8 + y * 16, 8);
      gr.addColorStop(0, "#ffffff");
      gr.addColorStop(0.5, "#fef3c7");
      gr.addColorStop(1, "#334155");
      g.fillStyle = gr;
      g.fillRect(x * 16 + 1, y * 16 + 1, 14, 14);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
export function createStadiumScene(
  host: HTMLCanvasElement,
  opts: Options,
): StadiumScene | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: host,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    return null;
  }
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => {
    disposables.push(x);
    return x;
  };

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 600);
  const camBase = new THREE.Vector3(-4, 19, 44);
  const camLook = new THREE.Vector3(-34, 0, -3);

  // --- sky -----------------------------------------------------------------
  const skyUniforms = {
    top: { value: new THREE.Color() },
    mid: { value: new THREE.Color() },
    bottom: { value: new THREE.Color() },
    stars: { value: 1 },
    time: { value: 0 },
  };
  const sky = new THREE.Mesh(
    track(new THREE.SphereGeometry(400, 32, 16)),
    track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: skyUniforms,
        vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform float stars; uniform float time;
          varying vec3 vP;
          float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
          void main(){
            float y = vP.y;
            vec3 c = mix(bottom, mid, smoothstep(-0.05, 0.18, y));
            c = mix(c, top, smoothstep(0.18, 0.75, y));
            vec3 q = floor(vP * 220.0);
            float s = step(0.9965, h(q)) * smoothstep(0.12, 0.5, y);
            s *= 0.6 + 0.4 * sin(time * 2.0 + h(q + 3.0) * 30.0);
            c += vec3(s) * stars;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    ),
  );
  scene.add(sky);

  // --- lights --------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a2e1a, 0.6);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(-20, 60, 40);
  key.target.position.set(-38, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(opts.mobile ? 1024 : 2048, opts.mobile ? 1024 : 2048);
  key.shadow.camera.left = -30;
  key.shadow.camera.right = 30;
  key.shadow.camera.top = 30;
  key.shadow.camera.bottom = -30;
  key.shadow.camera.far = 160;
  key.shadow.bias = -0.0005;
  key.shadow.radius = 4;
  scene.add(key, key.target);

  // --- pitch ---------------------------------------------------------------
  const pitchTex = track(pitchTexture(renderer.capabilities.getMaxAnisotropy()));
  const pitchMat = track(new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.92, metalness: 0 }));
  const pitch = new THREE.Mesh(track(new THREE.PlaneGeometry(140, 100)), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  scene.add(pitch);

  // running track / ground beyond the pitch
  const ground = new THREE.Mesh(
    track(new THREE.PlaneGeometry(600, 600)),
    track(new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 1 })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  scene.add(ground);

  // --- goal ----------------------------------------------------------------
  const goal = new THREE.Group();
  goal.position.set(-GOAL_X, 0, 0);
  scene.add(goal);
  const postMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.08 }));
  const postGeo = track(new THREE.CylinderGeometry(0.2, 0.2, GOAL_H, 16));
  const barGeo = track(new THREE.CylinderGeometry(0.2, 0.2, GOAL_HW * 2 + 0.4, 16));
  const posts: THREE.Mesh[] = [];
  for (const z of [-GOAL_HW, GOAL_HW]) {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(0, GOAL_H / 2, z);
    p.castShadow = true;
    goal.add(p);
    posts.push(p);
  }
  const bar = new THREE.Mesh(barGeo, postMat);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0, GOAL_H, 0);
  bar.castShadow = true;
  goal.add(bar);
  // back frame
  const thin = track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 }));
  const tGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 1, 8));
  const rod = (a: THREE.Vector3, b: THREE.Vector3) => {
    const m = new THREE.Mesh(tGeo, thin);
    const d = new THREE.Vector3().subVectors(b, a);
    m.scale.y = d.length();
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    goal.add(m);
  };
  for (const z of [-GOAL_HW, GOAL_HW]) {
    rod(new THREE.Vector3(0, GOAL_H, z), new THREE.Vector3(-GOAL_D, GOAL_H * 0.75, z));
    rod(new THREE.Vector3(-GOAL_D, GOAL_H * 0.75, z), new THREE.Vector3(-GOAL_D, 0, z));
  }
  // net: back panel (deformable), roof and sides
  const netTex = track(netTexture());
  const netMat = track(
    new THREE.MeshBasicMaterial({
      map: netTex,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const backGeo = track(new THREE.PlaneGeometry(GOAL_HW * 2, GOAL_H * 0.75, 28, 10));
  const tex = (geo: THREE.BufferGeometry, rx: number, ry: number) => {
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
  };
  tex(backGeo, GOAL_HW * 2 * 1.4, GOAL_H * 0.75 * 1.4);
  const back = new THREE.Mesh(backGeo, netMat);
  back.rotation.y = Math.PI / 2;
  back.position.set(-GOAL_D, (GOAL_H * 0.75) / 2, 0);
  goal.add(back);
  const backRest = Float32Array.from((backGeo.attributes.position as THREE.BufferAttribute).array);
  const roofLen = Math.hypot(GOAL_D, GOAL_H * 0.25);
  const roofGeo = track(new THREE.PlaneGeometry(GOAL_HW * 2, roofLen));
  tex(roofGeo, GOAL_HW * 2 * 1.4, roofLen * 1.4);
  const roof = new THREE.Mesh(roofGeo, netMat);
  roof.rotation.order = "YXZ";
  roof.rotation.y = Math.PI / 2;
  roof.rotation.x = -Math.PI / 2 + Math.atan2(GOAL_H * 0.25, GOAL_D);
  roof.position.set(-GOAL_D / 2, GOAL_H * 0.875, 0);
  goal.add(roof);
  for (const z of [-GOAL_HW, GOAL_HW]) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0, GOAL_H);
    shape.lineTo(-GOAL_D, GOAL_H * 0.75);
    shape.lineTo(-GOAL_D, 0);
    shape.closePath();
    const sg = track(new THREE.ShapeGeometry(shape));
    const uv = sg.attributes.uv as THREE.BufferAttribute;
    const pos = sg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) * 1.4, pos.getY(i) * 1.4);
    const side = new THREE.Mesh(sg, netMat);
    side.position.z = z;
    goal.add(side);
  }

  // --- stands --------------------------------------------------------------
  const standGroup = new THREE.Group();
  scene.add(standGroup);
  const seatTex = track(seatsTexture("BUNYODKOR"));
  const seatTex2 = track(seatsTexture("2005"));
  const seatMat = track(new THREE.MeshStandardMaterial({ map: seatTex, roughness: 0.8 }));
  const seatMat2 = track(new THREE.MeshStandardMaterial({ map: seatTex2, roughness: 0.8 }));
  const shellMat = track(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 }));
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.3 }));
  const crowdPos: number[] = [];
  const crowdCol: number[] = [];
  const crowdSeed: number[] = [];
  const crowdPalette = [BRAND.blue, BRAND.gold, BRAND.white, new THREE.Color("#93c5fd"), new THREE.Color("#f87171"), BRAND.blue];
  const makeStand = (
    len: number,
    depth: number,
    height: number,
    at: THREE.Vector3,
    rotY: number,
    mat: THREE.Material,
    density: number,
  ) => {
    const g = new THREE.Group();
    const slope = Math.hypot(depth, height);
    const seats = new THREE.Mesh(track(new THREE.PlaneGeometry(len, slope)), mat);
    seats.rotation.x = -Math.atan2(height, depth);
    seats.position.set(0, height / 2, -depth / 2);
    seats.receiveShadow = true;
    g.add(seats);
    // back wall + roof
    const wall = new THREE.Mesh(track(new THREE.BoxGeometry(len, height + 6, 1)), shellMat);
    wall.position.set(0, (height + 6) / 2, -depth - 0.5);
    g.add(wall);
    const rf = new THREE.Mesh(track(new THREE.BoxGeometry(len + 2, 0.6, depth * 0.7)), roofMat);
    rf.position.set(0, height + 6, -depth * 0.62);
    rf.rotation.x = -0.08;
    g.add(rf);
    g.position.copy(at);
    g.rotation.y = rotY;
    g.updateMatrixWorld(true);
    // crowd on the seats
    const n = Math.floor(len * depth * density);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const s = Math.random();
      v.set((Math.random() - 0.5) * len * 0.98, s * height + 0.5, -s * depth);
      v.applyMatrix4(g.matrixWorld);
      crowdPos.push(v.x, v.y, v.z);
      const c = crowdPalette[(Math.random() * crowdPalette.length) | 0];
      crowdCol.push(c.r, c.g, c.b);
      crowdSeed.push(Math.random());
    }
    standGroup.add(g);
  };
  const dens = opts.mobile ? 0.55 : 1.2;
  const edge = 6;
  makeStand(W + 30, 20, 10, new THREE.Vector3(-GOAL_X - edge - 6, 0, 0), Math.PI / 2, seatMat, dens); // behind the goal
  makeStand(L + 20, 22, 11, new THREE.Vector3(0, 0, -W / 2 - edge - 2), 0, seatMat2, dens); // far side
  makeStand(L + 20, 24, 15, new THREE.Vector3(0, 0, W / 2 + edge + 10), Math.PI, seatMat, dens * 0.4); // near side (mostly off-screen)
  makeStand(W + 30, 22, 14, new THREE.Vector3(GOAL_X + edge + 2, 0, 0), -Math.PI / 2, seatMat2, dens * 0.4);

  const crowdGeo = track(new THREE.BufferGeometry());
  crowdGeo.setAttribute("position", new THREE.Float32BufferAttribute(crowdPos, 3));
  crowdGeo.setAttribute("color", new THREE.Float32BufferAttribute(crowdCol, 3));
  crowdGeo.setAttribute("seed", new THREE.Float32BufferAttribute(crowdSeed, 1));
  const crowdUniforms = {
    time: { value: 0 },
    flash: { value: 0.15 },
    hush: { value: 0 },
    jump: { value: 0 },
    px: { value: renderer.getPixelRatio() },
  };
  const crowd = new THREE.Points(
    crowdGeo,
    track(
      new THREE.ShaderMaterial({
        uniforms: crowdUniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: `
          attribute float seed; attribute vec3 color;
          uniform float time; uniform float flash; uniform float jump; uniform float px;
          varying vec3 vC; varying float vF;
          void main(){
            vec3 p = position;
            p.y += max(0.0, sin(time * 9.0 + seed * 40.0)) * jump * 0.9;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            float ph = fract(seed * 91.7 + time * (0.05 + seed * 0.08));
            vF = step(1.0 - flash * 0.02, ph);
            vC = color;
            gl_PointSize = (vF > 0.5 ? 2.6 : 1.4) * px * (160.0 / -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform float hush; varying vec3 vC; varying float vF;
          void main(){
            vec2 d = gl_PointCoord - 0.5; float r = length(d);
            if (r > 0.5) discard;
            vec3 c = mix(vC * (0.75 - hush * 0.35), vec3(1.0), vF);
            gl_FragColor = vec4(c, (1.0 - smoothstep(0.35, 0.5, r)) * (vF > 0.5 ? 1.0 : 0.9));
          }`,
      }),
    ),
  );
  scene.add(crowd);

  // --- floodlights ---------------------------------------------------------
  const lampTex = track(lampTexture());
  const towerMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6, metalness: 0.5 }));
  const beamUniforms = { strength: { value: 0 } };
  const beamMat = track(
    new THREE.ShaderMaterial({
      uniforms: { ...beamUniforms, power: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float power; varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ float rim = pow(abs(dot(vN, vV)), 1.6); float a = pow(vY, 1.8) * rim * 0.16 * power;
          gl_FragColor = vec4(vec3(1.0, 0.97, 0.88) * a, a); }`,
    }),
  );
  type Tower = { head: THREE.Mesh; mat: THREE.MeshStandardMaterial; beam: THREE.Mesh; mats: THREE.ShaderMaterial; light: THREE.PointLight; on: number; at: number };
  const towers: Tower[] = [];
  const towerSpots: [number, number][] = [
    [-GOAL_X - 4, -W / 2 - 16],
    [-GOAL_X - 4, W / 2 + 16],
    [6, -W / 2 - 24],
    [GOAL_X + 4, -W / 2 - 16],
  ];
  towerSpots.forEach(([x, z], i) => {
    const h = 38;
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.5, 0.9, h, 10)), towerMat);
    pole.position.set(x, h / 2, z);
    scene.add(pole);
    const mat = track(new THREE.MeshStandardMaterial({ map: lampTex, emissiveMap: lampTex, emissive: 0xffffff, emissiveIntensity: 0 }));
    const head = new THREE.Mesh(track(new THREE.BoxGeometry(9, 4.5, 0.8)), mat);
    head.position.set(x, h + 2, z);
    head.lookAt(-30, 0, 0);
    scene.add(head);
    // beam: an open cone from the lamp head to the pitch
    const target = new THREE.Vector3(lerp(x, -30, 0.75), 0, lerp(z, 0, 0.75));
    const from = head.position.clone();
    const len = from.distanceTo(target);
    const cone = track(new THREE.CylinderGeometry(5, 16, len, 24, 1, true));
    const mats = beamMat.clone();
    track(mats);
    const beam = new THREE.Mesh(cone, mats);
    beam.position.copy(from).add(target).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), target.clone().sub(from).normalize());
    scene.add(beam);
    const light = new THREE.PointLight(0xfff4d6, 0, 140, 1.4);
    light.position.copy(head.position);
    scene.add(light);
    towers.push({ head, mat, beam, mats, light, on: 0, at: 0.35 + i * 0.28 });
  });

  // --- ball ----------------------------------------------------------------
  const ballTex = track(ballTexture());
  const ball = new THREE.Mesh(
    track(new THREE.SphereGeometry(BALL_R, 48, 32)),
    track(new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.38, metalness: 0.02 })),
  );
  ball.castShadow = true;
  scene.add(ball);
  const blob = new THREE.Mesh(
    track(new THREE.CircleGeometry(BALL_R * 1.4, 24)),
    track(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })),
  );
  blob.rotation.x = -Math.PI / 2;
  scene.add(blob);

  // --- confetti ------------------------------------------------------------
  const CONF = opts.mobile ? 220 : 520;
  const confGeo = track(new THREE.PlaneGeometry(0.5, 0.28));
  const confMat = track(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true }));
  const confetti = new THREE.InstancedMesh(confGeo, confMat, CONF);
  confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const confState = Array.from({ length: CONF }, () => ({
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    r: new THREE.Euler(),
    w: new THREE.Vector3(),
  }));
  const confColors = [BRAND.blue, BRAND.gold, BRAND.green, BRAND.white, BRAND.red];
  for (let i = 0; i < CONF; i++) confetti.setColorAt(i, confColors[i % confColors.length]);
  confetti.visible = false;
  scene.add(confetti);
  let confT = -1;
  const dummy = new THREE.Object3D();
  const launchConfetti = () => {
    confT = 0;
    confetti.visible = true;
    confState.forEach((c, i) => {
      const fromGoal = i % 3 !== 0;
      if (fromGoal) {
        c.p.set(-GOAL_X - 8 + Math.random() * 4, 6 + Math.random() * 10, (Math.random() - 0.5) * 60);
        c.v.set(4 + Math.random() * 10, 6 + Math.random() * 10, (Math.random() - 0.5) * 8);
      } else {
        c.p.set(-40 + Math.random() * 60, 8 + Math.random() * 8, -W / 2 - 10 - Math.random() * 10);
        c.v.set((Math.random() - 0.5) * 6, 6 + Math.random() * 8, 6 + Math.random() * 10);
      }
      c.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      c.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
    });
  };

  // --- state ---------------------------------------------------------------
  let dark = opts.dark;
  let focus: FocusMode = "none";
  let charge = 0;
  let flood = 0; // 0..1 overall floodlight level (target driven)
  let floodTarget = 1;
  let introT = opts.reduced ? 10 : 0;
  const pointer = new THREE.Vector2(0, 0);
  let pointerActive = false;
  let lastPointerAt = 0;
  const target = new THREE.Vector3(-30, BALL_R, 8);
  const bpos = new THREE.Vector3(-30, BALL_R, 8);
  const bvel = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALL_R);
  const tmp = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const qStep = new THREE.Quaternion();

  type Shot = {
    from: THREE.Vector3;
    ctrl: THREE.Vector3;
    to: THREE.Vector3;
    t: number;
    dur: number;
    kind: "goal" | "post";
    done: () => void;
    after: number;
  };
  let shot: Shot | null = null;
  let aiming = false; // waiting on the penalty spot
  let bounceBack: { v: THREE.Vector3; t: number } | null = null;
  let netBulge = 0;
  const netHit = new THREE.Vector2(0, 2);
  let jump = 0;
  let flashBoost = 0;
  let shakeCam = 0;

  const applyTheme = () => {
    if (dark) {
      skyUniforms.top.value.set("#050a1f");
      skyUniforms.mid.value.set("#0f1b4d");
      skyUniforms.bottom.value.set("#1e2a5e");
      skyUniforms.stars.value = 1;
      scene.fog = new THREE.Fog(0x0b1230, 120, 420);
      hemi.color.set(0x9db4ff);
      hemi.groundColor.set(0x0b1a10);
      hemi.intensity = 0.35;
      key.color.set(0xdbe4ff);
      key.intensity = 0.25;
      renderer.toneMappingExposure = 1.05;
      floodTarget = focus === "password" ? 0.62 : 1;
    } else {
      skyUniforms.top.value.set("#3b82f6");
      skyUniforms.mid.value.set("#93c5fd");
      skyUniforms.bottom.value.set("#e0f2fe");
      skyUniforms.stars.value = 0;
      scene.fog = new THREE.Fog(0xcfe6ff, 160, 460);
      hemi.color.set(0xeaf2ff);
      hemi.groundColor.set(0x3f6b2a);
      hemi.intensity = 0.9;
      key.color.set(0xfff3dc);
      key.intensity = focus === "password" ? 1.6 : 2.3;
      renderer.toneMappingExposure = 1.0;
      floodTarget = 0;
    }
  };
  applyTheme();

  // --- sizing / input ------------------------------------------------------
  const resize = () => {
    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the goal in frame on tall/narrow screens
    camera.fov = w / h < 1 ? 60 : 40;
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  const onPointer = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    pointerActive = true;
    lastPointerAt = performance.now();
  };
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("pointerdown", onPointer, { passive: true });

  // --- loop ----------------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  let running = true;
  let t = 0;
  let fpsAcc = 0;
  let fpsN = 0;
  let lowFired = false;

  const bezier = (s: Shot, k: number, out: THREE.Vector3) => {
    const a = 1 - k;
    out.set(0, 0, 0)
      .addScaledVector(s.from, a * a)
      .addScaledVector(s.ctrl, 2 * a * k)
      .addScaledVector(s.to, k * k);
    return out;
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    introT += dt;

    // fps watchdog (after intro)
    if (introT > 3 && !lowFired) {
      fpsAcc += dt;
      fpsN++;
      if (fpsAcc > 2.5) {
        if (fpsN / fpsAcc < 22) {
          lowFired = true;
          opts.onLowFps?.();
        }
        fpsAcc = 0;
        fpsN = 0;
      }
    }

    // floodlights: switch on one by one, with a flicker
    flood = lerp(flood, floodTarget, 1 - Math.exp(-dt * 3));
    towers.forEach((tw, i) => {
      let on = introT > tw.at ? 1 : 0;
      if (introT > tw.at && introT < tw.at + 0.22) on = Math.random() > 0.45 ? 1 : 0.15;
      tw.on = lerp(tw.on, on, on > tw.on ? 0.6 : 0.2);
      const flick = 1 + flashBoost * 0.5 * Math.sin(t * 30 + i);
      const lvl = tw.on * flood * flick;
      tw.mat.emissiveIntensity = dark ? 2.2 * lvl : 0.15;
      (tw.mats.uniforms.power as { value: number }).value = dark ? lvl : 0;
      tw.light.intensity = dark ? 650 * lvl : 0;
    });
    if (dark) key.intensity = 0.25 + 1.3 * flood * Math.min(1, towers.reduce((a, b) => a + b.on, 0) / 4);

    // crowd
    crowdUniforms.time.value = t;
    skyUniforms.time.value = t;
    crowdUniforms.flash.value = lerp(crowdUniforms.flash.value, 0.15 + charge * 0.6 + flashBoost * 3, 0.08);
    crowdUniforms.hush.value = lerp(crowdUniforms.hush.value, focus === "password" || aiming ? 1 : 0, 0.05);
    crowdUniforms.jump.value = lerp(crowdUniforms.jump.value, jump, 0.1);
    flashBoost = Math.max(0, flashBoost - dt * 0.6);
    jump = Math.max(0, jump - dt * 0.45);

    // ---- ball ----
    if (shot) {
      shot.t += dt;
      const k = clamp(shot.t / shot.dur, 0, 1);
      const prev = bpos.clone();
      bezier(shot, ease(k * 0.85 + k * 0.15), bpos);
      bvel.subVectors(bpos, prev).divideScalar(Math.max(dt, 1e-3));
      if (k >= 1) {
        const s = shot;
        shot = null;
        if (s.kind === "goal") {
          netBulge = 1;
          netHit.set(bpos.z, bpos.y);
          bvel.set(-2, -3, 0);
          bounceBack = { v: new THREE.Vector3(1.5, 2, (Math.random() - 0.5) * 2), t: 0 };
          launchConfetti();
          flashBoost = 1;
          jump = 1;
          shakeCam = 0.5;
        } else {
          shakeCam = 0.8;
          bounceBack = { v: new THREE.Vector3(16, 5, (Math.random() - 0.5) * 6), t: 0 };
        }
        window.setTimeout(s.done, s.after);
      }
    } else if (bounceBack) {
      bounceBack.t += dt;
      bounceBack.v.y -= 22 * dt;
      bpos.addScaledVector(bounceBack.v, dt);
      if (bpos.y < BALL_R) {
        bpos.y = BALL_R;
        bounceBack.v.y *= -0.45;
        bounceBack.v.x *= 0.8;
        bounceBack.v.z *= 0.8;
      }
      // stay inside the net after a goal
      if (bpos.x < -GOAL_X - GOAL_D + BALL_R) bpos.x = -GOAL_X - GOAL_D + BALL_R;
      bvel.copy(bounceBack.v);
      if (bounceBack.t > 2.2) {
        bounceBack = null;
        target.copy(bpos);
      }
    } else {
      if (aiming) {
        target.set(SPOT_X, BALL_R, 0);
      } else if (pointerActive && performance.now() - lastPointerAt < 6000) {
        raycaster.setFromCamera(pointer, camera);
        if (raycaster.ray.intersectPlane(groundPlane, tmp)) {
          target.set(clamp(tmp.x, -GOAL_X + 3, 4), BALL_R, clamp(tmp.z, -W / 2 + 2, W / 2 - 2));
        }
      } else {
        // idle dribble: a lazy figure eight in front of the box
        target.set(-30 + Math.sin(t * 0.35) * 8, BALL_R, 6 + Math.sin(t * 0.7) * 7);
      }
      // critically-ish damped spring
      const k = aiming ? 30 : 9;
      const c = 2 * Math.sqrt(k) * 0.9;
      tmp.subVectors(target, bpos).multiplyScalar(k).addScaledVector(bvel, -c);
      bvel.addScaledVector(tmp, dt);
      const sp = bvel.length();
      if (sp > 26) bvel.multiplyScalar(26 / sp);
      bpos.addScaledVector(bvel, dt);
      bpos.y = BALL_R + Math.abs(Math.sin(t * 6)) * Math.min(0.25, sp * 0.012);
    }
    ball.position.copy(bpos);
    // roll: rotate about (up x velocity) by distance / radius
    const flat = tmp.set(bvel.x, 0, bvel.z);
    const d = flat.length() * dt;
    if (d > 1e-5) {
      axis.set(0, 1, 0).cross(flat).normalize();
      qStep.setFromAxisAngle(axis, d / BALL_R);
      ball.quaternion.premultiply(qStep);
    }
    blob.position.set(bpos.x, 0.02, bpos.z);
    const hgt = bpos.y - BALL_R;
    blob.scale.setScalar(1 + hgt * 0.15);
    (blob.material as THREE.MeshBasicMaterial).opacity = (dark ? 0.45 : 0.3) / (1 + hgt * 0.5);

    // ---- net bulge ----
    if (netBulge > 0.001 || netBulge < -0.001) {
      netBulge *= Math.exp(-dt * 3.2);
      const pos = backGeo.attributes.position as THREE.BufferAttribute;
      const wob = Math.cos(t * 18) * 0.35 + 0.65;
      for (let i = 0; i < pos.count; i++) {
        const x = backRest[i * 3];
        const y = backRest[i * 3 + 1];
        // plane local x ~ world -z, local y ~ world y - h/2
        const dz = -x - netHit.x;
        const dy = y + (GOAL_H * 0.75) / 2 - netHit.y;
        const f = Math.exp(-(dz * dz + dy * dy) / 7);
        pos.setZ(i, backRest[i * 3 + 2] + f * 2.6 * netBulge * wob);
      }
      pos.needsUpdate = true;
    }

    // ---- confetti ----
    if (confT >= 0) {
      confT += dt;
      confState.forEach((c, i) => {
        c.v.y -= 9 * dt;
        c.v.multiplyScalar(1 - dt * 0.9);
        c.v.x += Math.sin(t * 2 + i) * dt * 2;
        c.p.addScaledVector(c.v, dt);
        c.r.x += c.w.x * dt;
        c.r.y += c.w.y * dt;
        c.r.z += c.w.z * dt;
        dummy.position.copy(c.p);
        dummy.rotation.copy(c.r);
        dummy.scale.setScalar(c.p.y < 0 ? 0 : 1);
        dummy.updateMatrix();
        confetti.setMatrixAt(i, dummy.matrix);
      });
      confetti.instanceMatrix.needsUpdate = true;
      if (confT > 6) {
        confT = -1;
        confetti.visible = false;
      }
    }

    // ---- camera ----
    const intro = ease(clamp(introT / 2.4, 0, 1));
    const px = pointerActive ? pointer.x : Math.sin(t * 0.2) * 0.3;
    const py = pointerActive ? pointer.y : 0;
    camera.position.set(
      camBase.x + px * 2.2 + (1 - intro) * 18,
      camBase.y + py * 1.2 + (1 - intro) * 10,
      camBase.z + (1 - intro) * 14,
    );
    if (shakeCam > 0) {
      shakeCam = Math.max(0, shakeCam - dt * 1.6);
      camera.position.x += (Math.random() - 0.5) * shakeCam * 0.6;
      camera.position.y += (Math.random() - 0.5) * shakeCam * 0.6;
    }
    tmp.copy(camLook);
    tmp.x += px * 1.5 + (shot || bounceBack ? -3 : 0);
    camera.lookAt(tmp);

    renderer.render(scene, camera);
    if (opts.reduced && introT > 10.5) {
      // reduced motion: keep a still frame
      running = false;
    }
  };
  raf = requestAnimationFrame(frame);

  const onVis = () => {
    running = !document.hidden && !(opts.reduced && introT > 10.5);
    last = performance.now();
  };
  document.addEventListener("visibilitychange", onVis);

  const startShot = (kind: "goal" | "post", after: number) =>
    new Promise<void>((resolve) => {
      aiming = false;
      bounceBack = null;
      if (opts.reduced) {
        if (kind === "goal") launchConfetti();
        window.setTimeout(resolve, 200);
        return;
      }
      const from = bpos.clone();
      const to =
        kind === "goal"
          ? new THREE.Vector3(-GOAL_X - GOAL_D + 0.9, 1.6 + Math.random() * 2.2, (Math.random() > 0.5 ? 1 : -1) * (2 + Math.random() * 3.5))
          : new THREE.Vector3(-GOAL_X + 0.2, 2.6, GOAL_HW - 0.35);
      const ctrl = from.clone().lerp(to, 0.5);
      ctrl.y += kind === "goal" ? 4 : 3;
      shot = { from, ctrl, to, t: 0, dur: kind === "goal" ? 0.55 : 0.5, kind, done: resolve, after };
      flashBoost = 0.6;
    });

  return {
    setTheme(v) {
      dark = v;
      applyTheme();
    },
    setFocus(m) {
      focus = m;
      applyTheme();
    },
    setCharge(v) {
      charge = clamp(v, 0, 1);
    },
    prepareShot() {
      aiming = true;
      bounceBack = null;
    },
    goal() {
      return startShot("goal", 650);
    },
    miss() {
      return startShot("post", 350);
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("visibilitychange", onVis);
      confetti.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
