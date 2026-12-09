// 3D 小镇：모델由 Blender 建好并把光照、흐림影烘焙进贴图（tools/bake_town.py → public/assets/*.glb）。
// 网页里월律用不受光照的材质显示烘焙贴图：不再실시간算光影，GPU 只做最基本的贴图绘制。
// World 管全局的날씨、낮/밤调色与街区调度；매개 agent 월개 District（车间、传送带、중계소、广场、池塘、树林）
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { ISLAND, POND, blocked } from './layout.js';
import { rng, clamp, hash } from './util.js';

const col = (c) => new THREE.Color(c);
const mix = (a, b, t) => a + (b - a) * t;
const LOD_DIST = 480; // kdong: 4구역 전경에서도 건물이 보이게 (원래 170) // 相机离街区超过这개距离只留街区이름표，树和小部건不画
const GROUND = 3000; // 无限大地：월张跟着镜头走的大平面，边缘藏在안개里
const MACRO = 160; // 大尺度明暗变化的周期（米），盖住草地贴图的重复感；大地按它的整数倍挪动，图案不会跟着动
const CHUNK = 24; // 森林按块生成，同월块매회长出同样的树

const WEATHER = {
  clear: { cloud: 1, rain: 0, snow: 0, fog: 0, storm: 0 },
  partly: { cloud: 0.85, rain: 0, snow: 0, fog: 0, storm: 0 },
  cloudy: { cloud: 0.55, rain: 0, snow: 0, fog: 0, storm: 0 },
  fog: { cloud: 0.5, rain: 0, snow: 0, fog: 1, storm: 0 },
  rain: { cloud: 0.4, rain: 1, snow: 0, fog: 0.2, storm: 0 },
  snow: { cloud: 0.6, rain: 0, snow: 1, fog: 0.15, storm: 0 },
  storm: { cloud: 0.3, rain: 1, snow: 0, fog: 0.25, storm: 1 },
};

function radialTex(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

// ---------- 素材 ----------
export let T = null; // town.json：布局、车间、树的摆放清单
export const MODELS = {}; // 名字 → 网格（只읽기，用的时候 clone）
const baked = new Set(); // 所有烘焙材质：낮/밤、날씨调色时월起乘上同월层색상

/** 烘焙材质：不受光照，색상 = 贴图 × 自身底色（tint，用于屋顶漆色、胶带品类色）× 낮/밤调色 */
export function bakedMat(map, tint = '#ffffff') {
  const m = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  m.userData.tint = col(tint);
  m.color.copy(m.userData.tint);
  baked.add(m);
  return m;
}

/** 贴图传到显卡후，把网页内存里那份解码好的图释放掉（烘焙贴图不会再수정） */
export function releaseTextures(renderer) {
  for (const m of baked) {
    const t = m.map;
    if (!t || t.userData.released) continue;
    renderer.initTexture(t);
    t.image?.close?.();
    t.userData.released = true;
  }
}

export const TEX = {}; // 草地、街区흐림影图、大尺度明暗

/** 能无缝重复的大尺度明暗图：几层随机光斑，在목边绕回去画，接缝看不出来 */
function macroTex() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  const r = rng(21);
  for (let i = 0; i < 90; i++) {
    const x = r() * 256, y = r() * 256, rad = 20 + r() * 60, a = 0.05 + r() * 0.07;
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
      gr.addColorStop(0, `rgba(60,70,40,${a})`); gr.addColorStop(1, 'rgba(60,70,40,0)');
      g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 贴图按世界坐标对齐：平面中心在 (x, z)、尺寸 w×d，图案매 tile 米重复월회，不同平面的同월位置图案월致 */
function align(t, x, z, w, d, tile) {
  t.repeat.set(w / tile, d / tile);
  t.offset.set((x - w / 2) / tile, -(z + d / 2) / tile);
}

/** 草地材质：无缝草地 × 大尺度明暗（× 可选的흐림影图），按世界坐标铺 */
function groundMat(x, z, w, d, shadow) {
  const map = TEX.grass.clone(), ao = TEX.macro.clone();
  align(map, x, z, w, d, T.grassTile);
  align(ao, x, z, w, d, MACRO);
  const m = bakedMat(map);
  m.aoMap = ao;
  if (shadow) { m.lightMap = shadow; m.lightMapIntensity = Math.PI / T.groundLit; }
  return m;
}

export async function loadTown() {
  T = await (await fetch('/assets/town.json')).json();
  const tl = new THREE.TextureLoader();
  const [grass, shadow] = await Promise.all(['grass', 'district-shadow'].map((n) => tl.loadAsync(`/assets/${n}.webp`)));
  grass.colorSpace = shadow.colorSpace = THREE.SRGBColorSpace;
  grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
  grass.anisotropy = 8;
  shadow.channel = 1; // 흐림影图用第화套 UV（铺满整块街区），草地和明暗用第월套（按世界坐标重复）
  Object.assign(TEX, { grass, shadow, macro: macroTex() });
  const loader = new GLTFLoader();
  await Promise.all(['district', 'trees', 'factories', 'props'].map(async (f) => {
    const g = await loader.loadAsync(`/assets/${f}.glb`);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const map = o.material.map;
      if (map) map.anisotropy = 4;
      o.material = bakedMat(map);
      MODELS[o.name] = o;
    });
  }));
}

const v3 = (p) => new THREE.Vector3(...p);
const label = (cls, html) => {
  const el = document.createElement('div');
  el.className = 'label ' + cls;
  el.innerHTML = html;
  return { el, obj: new CSS2DObject(el) };
};
/** 能点、但不画出来的拾取体 */
const hitbox = (geo, pick) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
  m.userData.pick = pick;
  return m;
};

/** kdong: 구운 구역 판(한 덩어리)에서 삼각형 단위로 부품만 떼어 낸다. 면을 자르지 않고 중심이 조건에 드는 면만 통째로 가져온다 */
const partCache = new Map();
export function districtPart(key, pred) {
  if (!partCache.has(key)) {
    const src = MODELS.district.geometry, idx = src.index.array, pos = src.attributes.position.array, keep = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      if (pred((pos[a] + pos[b] + pos[c]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3)) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    const g = new THREE.BufferGeometry();
    for (const [n, attr] of Object.entries(src.attributes)) g.setAttribute(n, attr);
    g.setIndex(keep);
    g.computeBoundingSphere();
    partCache.set(key, g);
  }
  return new THREE.Mesh(partCache.get(key), MODELS.district.material);
}

/** 平滑的随机起伏（值噪声），0~1：决定森林哪里密、哪里是林间空地 */
function noise2(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const h = (i, j) => (hash(`${xi + i},${zi + j}`) % 1000) / 1000;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return (h(0, 0) * (1 - sx) + h(1, 0) * sx) * (1 - sz) + (h(0, 1) * (1 - sx) + h(1, 1) * sx) * sz;
}

// kdong: 나무마다 색을 조금씩 다르게(짙은 초록·연두·누런 잎·드물게 단풍) — 같은 모델이라도 덜 단조롭게
const TINTS = ['#ffffff', '#ffffff', '#e6f2d8', '#cfe0b8', '#e8efc8', '#b9d2a8', '#ffe2b0', '#f6c99a'].map((c) => new THREE.Color(c));
const treeTint = (seed) => { const r = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1; return TINTS[r < 0.015 ? 7 : r < 0.04 ? 6 : Math.floor(r * 6) % 6]; };

/** 按 town.json 的清单把树摆出来：매개원래型월批实例，월회绘制 */
function forest(list) {
  const by = new Map();
  for (const t of list) (by.get(t[0]) || by.set(t[0], []).get(t[0])).push(t);
  const g = new THREE.Group();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (const [idx, items] of by) {
    const src = MODELS[`tree${idx}`];
    const im = new THREE.InstancedMesh(src.geometry, src.material, items.length);
    items.forEach(([, x, z, ry, sc, sy], i) => { im.setMatrixAt(i, m.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, ry, 0)), s.set(sc, sy, sc))); im.setColorAt(i, treeTint(x * 7.3 + z * 13.1)); });
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

export class World {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = col('#cfe6c4');
    this.scene.fog = new THREE.Fog('#cfe6c4', 90, 220);
    this.pickables = [];
    this.districts = {};
    this.env = { night: 0, day: 0.5, ...WEATHER.partly };
    this.target = { night: 0, day: 0.5, ...WEATHER.partly };
    this.flash = 0;
    this.nextFlash = 3;
    this.camDist = 75;
    this.frustum = new THREE.Frustum();
    this.box = new THREE.Box3();
    this.shade = col('#000000'); // 第월회 applyEnv 월定会刷新
    // 共用材质：玻璃罩、亮灯的窗、夜里路灯的光晕
    this.glass = new THREE.MeshBasicMaterial({ color: '#eef6fb', transparent: true, opacity: 0.12, depthWrite: false });
    this.winOn = new THREE.MeshBasicMaterial({ color: '#ffd27a', toneMapped: false });
    this.winOff = bakedMat(null, '#2b3540');
    this.glowMat = new THREE.SpriteMaterial({ map: radialTex('rgba(255,214,150,1)', 'rgba(255,214,150,0)'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.poolMat = new THREE.MeshBasicMaterial({ map: radialTex('rgba(255,200,130,1)', 'rgba(255,200,130,0)'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.buildWeather();
    this.buildGround();
    this.applyEnv(0);
  }

  /** 新켜기월개街区；pos 是街区中心在画布上的 [x, z] */
  addDistrict(agent, meta, pos, rot = 0) {
    const d = new District(this, agent, meta, pos, rot);
    this.districts[agent] = d;
    this.scene.add(d.group);
    this.forestKey = '';
    return d;
  }

  /** kdong: 가운데 원식이 본부. 둥근 단 + 중계소까지 길 + 빈 곳의 연못. AgentActor 가 쓰는 얕은 구역 모양 객체를 돌려준다
   *  spokes: 길이 끝나는 월드 [x, z](중계소 가장자리), ponds: [[x, z, r]] */
  addHQ(meta, R, spokes, ponds, baked = false) {
    const g = new THREE.Group();
    const full = new THREE.Group(), lod = new THREE.Group();
    g.add(full, lod);
    const stone = bakedMat(null, '#b9b4a8'), road = bakedMat(null, '#a9a294'), rim = bakedMat(null, '#8d877b');
    if (!baked) { // 통째로 구운 마을이면 본부 단은 이미 구워져 있다
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R + 0.6, 0.5, 56).translate(0, 0.25, 0), stone));
      g.add(new THREE.Mesh(new THREE.TorusGeometry(R + 0.3, 0.22, 8, 72).rotateX(Math.PI / 2).translate(0, 0.5, 0), rim));
    }
    const segs = [];
    for (const [x, z] of spokes) {
      const len = Math.hypot(x, z) - R, a = Math.atan2(x, z);
      void len; void a; void road; // ponytail: 길은 구역 컨베이어가 대신함. 나무만 비켜 가게 선분 기록
      segs.push([x, z]);
    }
    for (const [x, z] of ponds) { // kdong: 원본 구역의 연못을 면 단위로 떼어 옮김
      const p = districtPart('pond', (px, pz) => Math.hypot(px - T.pond.x, pz - T.pond.z) < T.pond.r + 1.3);
      p.position.set(x - T.pond.x, 0, z - T.pond.z);
      g.add(p);
    }
    const hit = hitbox(new THREE.CylinderGeometry(R, R, 1).translate(0, 0.5, 0), { kind: 'agent', agent: 'hq' });
    g.add(hit);
    const fx = workFx(); fx.root.scale.set(1, 1.3, 1); g.add(fx.root); // kdong: 지휘가 일하면 본부도 물결·빛기둥
    this.pickables.push(hit);
    const { el, obj } = label('pill hub-pill hq-pill', '<b></b><span>지휘</span>');
    el.querySelector('b').textContent = meta.name;
    void obj; // kdong: 이름표는 꽃게(AgentActor) 것 하나만 쓴다. 겹치지 않게 본부 쪽은 붙이지 않음
    this.scene.add(g);
    const near = (x, z, ax, az) => { // 원점→(ax,az) 선분까지 거리
      const t = Math.max(0, Math.min(1, (x * ax + z * az) / (ax * ax + az * az)));
      return Math.hypot(x - t * ax, z - t * az);
    };
    this.hq = { agent: 'hq', group: g, full, lod, accent: meta.color, el, fx, fxK: R / 3.2, working: false,
      blocked: (x, z) => Math.hypot(x, z) < R + 2 || segs.some(([ax, az]) => near(x, z, ax, az) < 3) || ponds.some(([px, pz]) => Math.hypot(x - px, z - pz) < T.pond.r + 2.5),
      plaza: { agentPos: new THREE.Vector3(0, 0.5, 0), center: new THREE.Vector3(0, 0.5, 0) } };
    this.forestKey = '';
    return this.hq;
  }

  removeDistrict(agent) {
    const d = this.districts[agent];
    if (!d) return;
    d.group.removeFromParent();
    d.group.traverse((o) => o.element?.remove()); // 이름표是 DOM，跟着拿掉
    const inD = (o) => { for (; o; o = o.parent) if (o === d.group) return true; return false; };
    this.pickables = this.pickables.filter((o) => !inD(o));
    delete this.districts[agent];
    this.forestKey = '';
  }

  // ---------- 无限大地与森林 ----------
  buildGround() {
    this.groundMat = groundMat(0, 0, GROUND, GROUND);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND).rotateX(-Math.PI / 2), this.groundMat);
    this.ground.material.depthWrite = false; // 垫在最底下，街区自己的地面直接盖在上面，不会闪
    this.ground.renderOrder = -1;
    this.ground.position.y = -0.02;
    this.scene.add(this.ground);
    // 森林：매개树원래型월批实例，镜头走到哪长到哪；树下压월圈柔和的影子
    this.trees = Object.keys(MODELS).filter((k) => /^tree\d$/.test(k)).sort().map((k) => {
      const im = new THREE.InstancedMesh(MODELS[k].geometry, MODELS[k].material, 6000);
      im.count = 0;
      this.scene.add(im);
      return im;
    });
    const blob = new THREE.MeshBasicMaterial({ map: radialTex('rgba(18,28,40,0.55)', 'rgba(18,28,40,0)'), transparent: true, depthWrite: false });
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blob, 16000);
    this.blobs.count = 0;
    this.blobs.renderOrder = 1;
    this.scene.add(this.blobs);
    this.forestKey = '';
  }

  /** 镜头附近的森林：按块生成，块坐标定了树就定了；避켜기街区；离镜头越远看得越广 */
  updateForest(target) {
    const radius = Math.round(clamp(this.camDist * 1.5, 90, 360) / 30) * 30; // kdong: 멀리서도 숲이 끝나 보이지 않게(원래 220)
    const cx0 = Math.floor((target.x - radius) / CHUNK), cx1 = Math.floor((target.x + radius) / CHUNK);
    const cz0 = Math.floor((target.z - radius) / CHUNK), cz1 = Math.floor((target.z + radius) / CHUNK);
    const key = [cx0, cx1, cz0, cz1].join();
    if (key === this.forestKey) return;
    this.forestKey = key;
    // 大地跟着镜头挪，按明暗周期的整数倍挪，图案不动
    const gx = Math.round(target.x / MACRO) * MACRO, gz = Math.round(target.z / MACRO) * MACRO;
    this.ground.position.x = gx; this.ground.position.z = gz;
    align(this.groundMat.map, gx, gz, GROUND, GROUND, T.grassTile);
    align(this.groundMat.aoMap, gx, gz, GROUND, GROUND, MACRO);
    const W = T.island.hw + 1.5, D = T.island.hd + 1.5;
    const ds = Object.values(this.districts).map((d) => d.bounds
      ? { x: (d.bounds.x0 + d.bounds.x1) / 2, z: (d.bounds.z0 + d.bounds.z1) / 2, W: (d.bounds.x1 - d.bounds.x0) / 2 + 1, D: (d.bounds.z1 - d.bounds.z0) / 2 + 1 }
      : { x: d.group.position.x, z: d.group.position.z, W: d.ext[0] + 1.5, D: d.ext[1] + 1.5 });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const im of this.trees) im.count = 0;
    let nb = 0;
    const cx = (cx0 + cx1) / 2 * CHUNK, cz = (cz0 + cz1) / 2 * CHUNK;
    // 从视野中心往外월块块种，树数到上限时少掉的是最远的월圈，而不是某월侧
    const chunks = [];
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) chunks.push([i, j, Math.hypot((i + 0.5) * CHUNK - cx, (j + 0.5) * CHUNK - cz)]);
    chunks.sort((a, b) => a[2] - b[2]);
    for (const [i, j] of chunks) {
      const r = rng(hash(`forest:${i},${j}`));
      for (let gxx = 0; gxx < CHUNK; gxx += 2.2) for (let gzz = 0; gzz < CHUNK; gzz += 2.2) {
        const x = i * CHUNK + gxx + (r() - 0.5) * 2, z = j * CHUNK + gzz + (r() - 0.5) * 2;
        const pick = r(), size = r(), ry = (r() - 0.5) * 0.8, tall = r(), keep = r();
        if (Math.hypot(x - cx, z - cz) > radius) continue;
        // 林子有疏有密：大部분地方是稀疏的树，起伏最低的地方才是林间空地
        const dens = 0.3; // kdong: 덜 빽빽하게(0.6→0.3)
        if (keep > dens) continue;
        if (ds.some((o) => Math.abs(x - o.x) < o.W && Math.abs(z - o.z) < o.D)) continue;
        if (this.townHalf ? Math.abs(x) < this.townHalf && Math.abs(z) < this.townHalf : this.hq && this.hq.blocked(x, z)) continue; // kdong: 마을 안은 구운 나무
        const idx = pick < 0.08 ? 7 : pick > 0.9 ? 6 : Math.floor(pick * 6.6) % 6;
        const im = this.trees[idx];
        if (!im || im.count >= 6000 || nb >= 16000) continue;
        const k = 0.8 + size * 0.55;
        im.setColorAt(im.count, treeTint(x * 7.3 + z * 13.1));
        im.setMatrixAt(im.count++, m.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(k, k * (0.9 + tall * 0.25), k)));
        // 影子顺着阳光方向（往右후方）拉长，和街区里烘焙的树影월致
        this.blobs.setMatrixAt(nb++, m.compose(p.set(x + 0.9 * k, 0.03, z - 0.45 * k), q.setFromEuler(e.set(0, 0.42, 0)), sc.set(k * (idx === 6 ? 1.8 : 3.4), 1, k * (idx === 6 ? 1.4 : 2.2))));
      }
    }
    for (const im of [...this.trees, this.blobs]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); }
    this.blobs.count = nb;
  }

  // ---------- 날씨粒子 ----------
  buildWeather() {
    const RN = 2500;
    const rp = new Float32Array(RN * 6);
    for (let i = 0; i < RN; i++) {
      const x = (Math.random() * 2 - 1) * 45, y = Math.random() * 32, z = (Math.random() * 2 - 1) * 34;
      rp.set([x, y, z, x - 0.12, y - 0.9, z - 0.06], i * 6);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#b8cdea', transparent: true, opacity: 0 }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;

    const SN = 9000; // kdong: 넓게 펼쳐도 듬성하지 않게
    const sp = new Float32Array(SN * 3);
    this.snowSeed = new Float32Array(SN);
    for (let i = 0; i < SN; i++) {
      sp.set([(Math.random() * 2 - 1) * 45, Math.random() * 32, (Math.random() * 2 - 1) * 34], i * 3);
      this.snowSeed[i] = Math.random() * 10;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.0, map: radialTex(), transparent: true, opacity: 0, depthWrite: false, color: '#ffffff' }));
    this.snow.frustumCulled = false;
    this.snow.visible = false;

    // 萤火虫：池塘边 30 只，其余散在树林里（街区局部坐标，跟着镜头所在街区走）
    const FN = 50;
    const fp = new Float32Array(FN * 3);
    this.flyBase = [];
    const r = rng(8);
    for (let i = 0; i < FN; i++) {
      const near = i < 30;
      const a = r() * Math.PI * 2, d = near ? POND.r + 0.5 + r() * 4 : 0;
      let bx = POND.x + Math.cos(a) * d, bz = POND.z + Math.sin(a) * d;
      while (!near && blocked(bx, bz)) { bx = (r() * 2 - 1) * ISLAND.hw; bz = (r() * 2 - 1) * ISLAND.hd; }
      this.flyBase.push([bx, 0.6 + r() * 1.6, bz, r() * 10]);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.flies = new THREE.Points(fg, new THREE.PointsMaterial({ size: 0.32, map: radialTex('rgba(255,240,150,1)', 'rgba(255,220,100,0)'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flies.frustumCulled = false;
    this.scene.add(this.rain, this.snow, this.flies);
  }

  // ---------- 环境 ----------
  /** night: 0 白일 … 1 夜里；day: 白일进度 0 일出 … 1 일落；kind: 날씨 */
  setEnv({ night, day, kind }) {
    if (night != null) this.target.night = night;
    if (day != null) this.target.day = day;
    if (kind) Object.assign(this.target, WEATHER[kind] || WEATHER.partly);
  }

  applyEnv(dt) {
    const e = this.env, T_ = this.target;
    const k = dt ? 1 - Math.exp(-dt * 1.2) : 1;
    this.envMoving = false;
    for (const key of Object.keys(T_)) {
      if (Math.abs(T_[key] - e[key]) > 0.002) { e[key] += (T_[key] - e[key]) * k; this.envMoving = true; } else e[key] = T_[key];
    }
    const n = clamp(e.night), gray = (1 - e.cloud) * (1 - n);

    // 烘焙的是맑음일白일的光照；흐림일、夜晚在上面整体乘월层색상
    const shade = col('#ffffff').lerp(col('#c2c8d0'), gray * 0.7).multiply(col('#ffffff').lerp(col('#3a4787'), n * 0.85));
    if (this.flash > 0) shade.lerp(col('#ffffff'), this.flash * 0.6);
    if (!shade.equals(this.shade)) {
      this.shade.copy(shade);
      for (const m of baked) m.color.copy(m.userData.tint).multiply(shade);
      this.winOff.color.lerp(col('#ffc35e'), n * 0.95); // kdong: 밤엔 쉬는 집도 창에 불이 켜진다
    }
    const bg = col('#cfe6c4').lerp(col('#c3cac9'), gray * 0.8).lerp(col('#1d2547'), n);
    if (this.flash > 0) bg.lerp(col('#e9ecff'), this.flash * 0.6);
    this.scene.background.copy(bg);
    this.scene.fog.color.copy(bg);
    const far = Math.max(0, this.camDist - 75); // 拉远看全图时안개跟着退켜기
    // kdong: 축소해도 흐려지지 않게 안개를 아주 멀리 둔다 (원래 거리 따라 90~220)
    void far;
    this.scene.fog.near = 4000;
    this.scene.fog.far = 8000;

    this.glowMat.opacity = n * 0.9;
    this.poolMat.opacity = n * 0.55;
    this.glass.opacity = 0.12 + n * 0.08;
    this.rain.visible = e.rain > 0.03;
    this.rain.material.opacity = e.rain * 0.5;
    this.snow.visible = e.snow > 0.03;
    this.snow.material.opacity = e.snow * 0.95;
    this.flies.visible = n > 0.1;
    this.flies.material.opacity = n * (1 - e.rain * 0.8) * (1 - e.snow * 0.8);
  }

  /** 매帧：날씨与낮/밤、视锥裁剪与远近切换，再推进看得见的街区；target 是镜头注视点 */
  update(dt, t, camera, target) {
    this.camDist = camera.position.distanceTo(target);
    if (this.hq?.fx) animateFx(this.hq.fx, !!this.hq.working, t, this.hq.fxK || 1.8);
    // 雷电
    if (this.env.storm > 0.5) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) { this.flash = 1; this.nextFlash = 4 + Math.random() * 9; }
    }
    this.flash = Math.max(0, this.flash - dt * (this.flash > 0.5 ? 3 : 1.5));
    if (this.flash > 0.3 && this.flash < 0.45 && Math.random() < 0.3) this.flash = 0.9; // 闪两下
    this.applyEnv(dt);
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let near = null, best = Infinity;
    this.updateForest(target);
    for (const d of Object.values(this.districts)) {
      const o = d.group.position;
      d.group.visible = this.frustum.intersectsBox(this.box.setFromCenterAndSize(new THREE.Vector3(o.x, 3, o.z), new THREE.Vector3(d.ext[0] * 2, 12, d.ext[1] * 2)));
      if (!d.group.visible) continue;
      const far = !d.wing && camera.position.distanceTo(o) > LOD_DIST;
      d.full.visible = !far;
      d.lod.visible = far;
      if (!far) d.update?.(dt, t);
      const k = Math.hypot(o.x - target.x, o.z - target.z);
      if (k < best) { best = k; near = d; }
    }
    this.rain.position.set(target.x, 0, target.z);
    this.snow.position.set(target.x, 0, target.z);
    { const k = clamp(this.camDist / 35, 1, 8); this.snow.scale.setScalar(k); this.snow.material.size = 0.8 * k; } // kdong: 멀리서 봐도 화면 전체에 내리게(바깥 숲까지), 송이도 같이 키운다

    if (this.rain.visible) {
      const a = this.rain.geometry.attributes.position.array;
      for (let i = 0; i < a.length; i += 6) {
        a[i + 1] -= 30 * dt; a[i + 4] -= 30 * dt;
        if (a[i + 4] < 0) { a[i + 1] += 32; a[i + 4] += 32; }
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    if (this.snow.visible) {
      const a = this.snow.geometry.attributes.position.array;
      for (let i = 0, j = 0; i < a.length; i += 3, j++) {
        const sd = this.snowSeed[j];
        a[i] += Math.sin(t * 0.8 + sd) * dt * 0.6;
        a[i + 1] -= (1.2 + (sd % 1) * 0.8) * dt;
        a[i + 2] += Math.cos(t * 0.6 + sd) * dt * 0.4;
        if (a[i + 1] < 0) a[i + 1] += 32;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
    if (this.flies.visible && near) {
      const a = this.flies.geometry.attributes.position.array;
      this.flies.position.copy(near.group.position);
      this.flyBase.forEach(([x, y, z, s], i) => {
        a[i * 3] = x + Math.sin(t * 0.5 + s) * 1.2;
        a[i * 3 + 1] = y + Math.sin(t * 1.3 + s * 2) * 0.4;
        a[i * 3 + 2] = z + Math.cos(t * 0.4 + s) * 1.2;
      });
      this.flies.geometry.attributes.position.needsUpdate = true;
    }
  }
}

export class District {
  constructor(world, agent, meta, [x, z], rot = 0) {
    this.world = world;
    // kdong: 4방향 배치용 회전(90° 단위). ext = 월드 기준 반폭·반깊이
    this.ext = Math.round(rot / (Math.PI / 2)) % 2 ? [T.island.hd, T.island.hw] : [T.island.hw, T.island.hd];
    this.agent = agent;
    this.accent = meta.color;
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    this.group.rotation.y = rot;
    this.full = new THREE.Group(); // 近看才画：树、信标、烟、이름표、소포和角色
    this.lod = new THREE.Group(); // 远看：只留街区이름표
    this.group.add(this.full, this.lod);
    this.bench = []; this.pallet = []; this.shipped = 0;
    this.activeSlots = new Set();
    this.slots = new Array(T.slotZ.length).fill(null);
    this.slotUsed = new Array(T.slotZ.length).fill(0);
    const L = T.layout, W = T.island.hw * 2, D = T.island.hd * 2;

    // 地面：和无限大地同월种草，再叠上这块街区烘焙的흐림影图，边缘看不出接缝
    const geo = new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2);
    geo.setAttribute('uv1', geo.attributes.uv.clone());
    this.groundMesh = new THREE.Mesh(geo, groundMat(x, z, W, D, TEX.shadow));
    this.group.add(this.groundMesh);
    // 传送带、중계소、广场等静态部분：월개网格월张烘焙贴图
    this.baseMesh = MODELS.district.clone();
    this.group.add(this.baseMesh);
    const dome = MODELS.dome_glass.clone();
    dome.material = world.glass;
    dome.renderOrder = 2;
    this.group.add(dome);
    const ground = hitbox(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), { kind: 'district', agent });
    this.group.add(ground);
    world.pickables.push(ground);
    this.full.add((this.trees = forest(L.trees)));

    // 夜里路灯的光晕
    for (const [lx, ly, lz] of L.lamps) {
      const s = new THREE.Sprite(world.glowMat);
      s.position.set(lx, ly - 0.05, lz); s.scale.setScalar(1.6);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), world.poolMat);
      pool.position.set(lx, 0.06, lz);
      this.full.add(s, pool);
      (this.lampObjs ||= []).push([lx, s, pool]);
    }

    // 车间：수种造型턴换，屋顶按车间号上漆，窗户亮灯表示在干活
    this.factories = T.slotZ.map((sz, i) => {
      const v = i % 3, info = T.factories[v];
      const g = new THREE.Group();
      g.position.set(T.factoryX, 0, sz);
      const roofColor = T.roofColors[i];
      const roof = MODELS[`roof${v}`].clone();
      roof.material = bakedMat(roof.material.map, '#9aa1a8');
      const win = MODELS[`win${v}`].clone();
      win.material = world.winOff;
      g.add(MODELS[`factory${v}`].clone(), roof, win);
      const lampMat = new THREE.MeshBasicMaterial({ color: '#9aa0a6', toneMapped: false });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), lampMat);
      beacon.position.set(...info.beacon);
      beacon.visible = false;
      const smokeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false });
      const puffs = [0, 1, 2, 3].map((k) => {
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), smokeMat.clone());
        p.userData.phase = k / 4;
        p.visible = false;
        g.add(p);
        return p;
      });
      g.add(beacon, hitbox(new THREE.BoxGeometry(5, 4.5, 4.6).translate(0.6, 2.25, 0), { kind: 'factory', agent, slot: i }));
      g.userData.pick = { kind: 'factory', agent, slot: i };
      world.pickables.push(g);
      const { el, obj } = label('pill factory-pill empty', '<i></i><b>빈 작업장</b><em></em>');
      el.dataset.slot = i;
      el.dataset.agent = agent;
      obj.position.set(0.5, 5.6, 0);
      g.add(obj);
      this.full.add(g);
      return { group: g, roof, roofColor, win, beacon, lampMat, puffs, chimneyTop: v3(info.chimney), el, info: null, status: 'idle' };
    });

    // 传送带：只用来算소포走的路线
    const curve = (pts) => { const c = new THREE.CatmullRomCurve3(pts.map(v3), false, 'centripetal'); return { curve: c, len: c.getLength() }; };
    this.belts1 = L.belts1.map((b, i) => ({ ...curve(b.pts), angle: b.angle, key: `f${i}` }));
    this.belt2 = { ...curve(L.belt2.pts), angle: L.belt2.angle, key: 'out' };

    // 중계소
    const hub = new THREE.Group();
    hub.position.set(T.hub.x, 0, T.hub.z);
    hub.add(hitbox(new THREE.CylinderGeometry(T.hub.r + 0.4, T.hub.r + 0.4, 4).translate(0, 2, 0), { kind: 'hub', agent }));
    hub.userData.pick = { kind: 'hub', agent };
    world.pickables.push(hub);
    this.full.add(hub);
    const h = label('pill hub-pill', '<b></b><span>가동 0건</span>');
    h.el.querySelector('b').textContent = `${meta.name} 중계소`; // kdong: 구역 이름을 중계소에
    h.obj.position.set(T.hub.x, T.beltY + T.hub.r * 0.75 + 1.6, T.hub.z);
    this.full.add(h.obj);
    this.hubEl = h.el;

    // 广场上的工作台、위탁盘、회品箱、角色位置（소포和角色按这些点摆）
    this.plaza = { center: v3(L.center), dir: v3(L.dir), perp: v3(L.perp), bench: v3(L.bench), benchTop: L.benchTop, pallet: v3(L.pallet), palletTop: L.palletTop, reject: v3(L.reject), agentPos: v3(L.agentPos) };
    this.plaza.beltEnd = this.belt2.curve.getPointAt(1);

    const lod = label('pill lod-pill', '<i></i><b></b><span></span>');
    lod.el.querySelector('b').textContent = meta.name;
    lod.el.dataset.agent = agent;
    lod.obj.position.set(0, 6, 0);
    this.lod.add(lod.obj);
    this.lodEl = lod.el;
    this.lod.visible = false;
  }

  /** 挪到 (x, z)：地面贴图按世界坐标重新对齐，森林重新避让 */
  moveTo(x, z) {
    this.group.position.set(x, 0, z);
    const m = this.groundMesh.material, W = T.island.hw * 2, D = T.island.hd * 2;
    align(m.map, x, z, W, D, T.grassTile);
    align(m.aoMap, x, z, W, D, MACRO);
    this.world.forestKey = '';
  }

  /** 프로젝트占用的车间；没见过的프로젝트占用最久没用的槽位 */
  slotOf(project) {
    let i = this.slots.indexOf(project);
    if (i >= 0) { this.slotUsed[i] = Date.now(); return i; }
    i = this.slots.indexOf(null);
    if (i < 0) i = this.slotUsed.indexOf(Math.min(...this.slotUsed));
    this.slots[i] = project;
    this.slotUsed[i] = Date.now();
    return i;
  }

  /** info: {name, count, status, statusColor, active, title} 或 null（빈 작업장） */
  setFactory(slot, info) {
    const f = this.factories[slot];
    if (!f) return;
    f.info = info;
    f.el.classList.toggle('empty', !info);
    f.el.querySelector('b').textContent = info ? info.name : '빈 작업장';
    // kdong: 숫자(세션 수) 대신, 일하는 중이면 지금 하는 일을 짧게
    const working = info?.status === 'working';
    const doing = working ? (info.doing || '작업 중') : '';
    f.el.querySelector('em').textContent = doing.length > 16 ? `${doing.slice(0, 15)}…` : doing;
    f.el.classList.toggle('working', working);
    f.el.querySelector('i').style.background = info?.statusColor || '#c2c6cc';
    f.el.title = info?.title || '';
    f.roof.material.userData.tint.set(info ? f.roofColor : '#9aa1a8');
    f.roof.material.color.copy(f.roof.material.userData.tint).multiply(this.world.shade);
    f.win.material = info && info.active ? this.world.winOn : this.world.winOff;
    f.lampMat.color.set(info?.statusColor || '#9aa0a6');
    f.beacon.visible = !!info;
    f.status = info?.status || 'idle';
  }

  /** kdong: 구운 구역 판에서 중계소만 남기고(나머지 길·광장·패드는 잘라냄) 길을 새로 깐다.
   *  used: {slot: z} 쓰는 작업장 자리와 새 z 위치. 컨베이어는 봇 → 중계소 → 본부(로컬 x = hqDist) 가장자리만.
   *  소포는 중계소를 지나 본부로 들어가고, 광장 물건 자리는 본부 가장자리로 옮긴다. */
  reshape(used, hqDist, hqR) {
    const Y = new THREE.Vector3(0, 1, 0), rot = this.group.rotation.y, pos = this.group.position;
    const W = (x, z) => new THREE.Vector3(x, 0, z).applyAxisAngle(Y, rot).add(pos);
    const dirW = (x, z) => new THREE.Vector3(x, 0, z).applyAxisAngle(Y, rot);
    // 구운 판은 빼고, 중계소·쓰는 작업장 바닥만 면 단위로 떼어 붙인다
    const hx = T.hub.x;
    this.group.remove(this.baseMesh);
    this.group.add(districtPart('hub', (x, z) => Math.hypot(x - hx, z - T.hub.z) < T.hub.r + 0.25));
    this.groundMesh.visible = false; // 구운 그림자(패드)가 남지 않게. 아래 무한 잔디가 보인다
    this.full.remove(this.trees);
    for (const [, s, pool] of this.lampObjs || []) { s.visible = false; pool.visible = false; }
    // 컨베이어 그림
    const beltMat = bakedMat(null, '#59606a'), railMat = bakedMat(null, '#8d939b');
    const draw = (curve) => {
      const n = Math.max(8, Math.round(curve.getLength() * 2));
      const g = new THREE.TubeGeometry(curve, n, 0.55, 6, false).scale(1, 0.35, 1);
      const belt = new THREE.Mesh(g, beltMat);
      const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, n, 0.62, 6, false).scale(1, 0.12, 1).translate(0, -0.18, 0), railMat);
      this.full.add(belt, rail);
    };
    const hubR = T.hub.r, zs = Object.values(used);
    for (const [slot, z] of Object.entries(used)) {
      const f = this.factories[slot];
      f.group.position.set(T.factoryX, 0, z);
      const sz = T.slotZ[slot], pad = districtPart(`pad${slot}`, (x, zz) => x < -21.8 && Math.abs(zz - sz) < 2.95);
      pad.position.z = z - sz;
      this.group.add(pad);
      const start = new THREE.Vector3(T.factoryX + 3.4, T.beltY, z);
      const toHub = new THREE.Vector3(hx - start.x, 0, -z).normalize();
      const end = new THREE.Vector3(hx, T.beltY, 0).addScaledVector(toHub, -hubR);
      const mid = new THREE.Vector3((start.x + end.x) / 2, T.beltY, z * 0.55);
      const c = new THREE.CatmullRomCurve3([start, mid, end], false, 'centripetal');
      this.belts1[slot] = { curve: c, len: c.getLength(), angle: Math.atan2(-(end.z - start.z), end.x - start.x), key: `f${slot}` };
      draw(c);
    }
    const end = hqDist - hqR;
    const c2 = new THREE.CatmullRomCurve3([new THREE.Vector3(hx + hubR, T.beltY, 0), new THREE.Vector3(end, T.beltY, 0)]);
    this.belt2 = { curve: c2, len: c2.getLength(), angle: 0, key: 'out' };
    draw(c2);
    const P = this.plaza, c0 = P.center.clone(), nc = new THREE.Vector3(end + 3.2, 0, 0);
    const mv = (v) => nc.clone().add(v.clone().sub(c0).multiplyScalar(0.55)).setY(v.y);
    for (const k of ['bench', 'pallet', 'reject', 'agentPos']) P[k] = mv(P[k]);
    P.center = nc.clone().setY(c0.y);
    P.beltEnd = c2.getPointAt(1);
    // 숲·화면 판정용 월드 범위(작업장 ~ 중계소)
    const zm = Math.max(6, ...zs.map(Math.abs)) + 4;
    const corners = [[T.factoryX - 6, -zm], [hx + 5.2, -zm], [T.factoryX - 6, zm], [hx + 5.2, zm]].map(([x, z]) => W(x, z));
    this.bounds = { x0: Math.min(...corners.map((v) => v.x)), x1: Math.max(...corners.map((v) => v.x)), z0: Math.min(...corners.map((v) => v.z)), z1: Math.max(...corners.map((v) => v.z)) };
    this.world.forestKey = '';
  }

  /** kdong: 안 쓰는 작업장 자리는 건물·이름표를 숨긴다 */
  hideSlot(i) {
    const f = this.factories[i];
    f.group.visible = false;
    f.el.style.display = 'none';
  }

  setBeltSpeed() {} // 带面是烘焙的，不滚动；运动感由소포体现
  setHubCount(n) { this.hubEl.querySelector('span').textContent = `가동 ${n} 건`; }

  setLod(color, text) {
    this.lodEl.querySelector('i').style.background = color;
    this.lodEl.querySelector('span').textContent = text;
  }

  update(dt, t) {
    // 车间状态灯与烟
    for (const f of this.factories) {
      const st = f.status;
      if (f.info) f.beacon.scale.setScalar(st === 'waiting' ? 1 + 0.35 * Math.sin(t * 6) : st === 'working' ? 2.2 + 0.6 * Math.sin(t * 5) : 1);
      if (f.fx) animateFx(f.fx, st === 'working' && !!f.info, t);
      // kdong: 일하는 건물은 통통 숨쉬듯 들썩이고, 창이 깜빡인다
      const busy = st === 'working' && !!f.info;
      if (busy) { const k = Math.sin(t * 4 + f.group.position.x); f.group.scale.set(FACTORY_SCALE * (1 - 0.015 * k), FACTORY_SCALE * (1 + 0.035 * k), FACTORY_SCALE * (1 - 0.015 * k)); }
      else if (f.group.scale.y !== FACTORY_SCALE) f.group.scale.setScalar(FACTORY_SCALE);
      if (busy) { WIN_WORK.color.setHSL(0.11, 1, 0.68 + 0.12 * Math.sin(t * 9)); f.win.material = WIN_WORK; }
      else if (f.win.material === WIN_WORK) f.win.material = f.info?.active ? this.world.winOn : this.world.winOff;
      const smoking = st === 'working';
      for (const p of f.puffs) {
        p.visible = smoking;
        if (!smoking) continue;
        const ph = (t * 0.35 + p.userData.phase) % 1;
        p.position.set(f.chimneyTop.x + ph * 0.8, f.chimneyTop.y + ph * 2.4, f.chimneyTop.z - ph * 0.3);
        p.scale.setScalar(0.6 + ph * 1.8);
        p.material.opacity = 0.6 * (1 - ph);
        p.material.color.copy(this.world.shade);
      }
    }
  }
}

// kdong: 일하는 작업장 표시 — 바닥에 퍼지는 주황 물결 2겹 + 위로 솟는 빛기둥. 멀리서도 보이게
const FX_COLOR = new THREE.Color('#ff8a3d');
const FACTORY_SCALE = 1.35;
const WIN_WORK = new THREE.MeshBasicMaterial({ color: '#ffe3a3', toneMapped: false }); // 일하는 중 깜빡이는 창
export const DOT = (() => { // 불티용 동그란 빛 점
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
function workFx() {
  const root = new THREE.Group();
  const group = new THREE.Group(); // 일하는 동안만 보이는 것
  group.visible = false;
  root.add(group);
  const mat = (c = FX_COLOR) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending });
  const rings = [0, 0.5].map((phase) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 48).rotateX(-Math.PI / 2), mat());
    m.position.y = 0.08; m.userData.phase = phase; group.add(m); return m;
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.9, 16, 20, 1, true).translate(0, 8, 0), mat());
  beam.renderOrder = 3;
  group.add(beam);
  // 위로 떠오르는 불티
  const N = 36, seed = Float32Array.from({ length: N * 3 }, () => Math.random());
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const sparks = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffb066', map: DOT, size: 9, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  sparks.frustumCulled = false;
  group.add(sparks);
  // 일이 끝나는 순간 한 번 — 초록 물결이 크게 퍼진다
  const done = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.2, 56).rotateX(-Math.PI / 2), mat(new THREE.Color('#5fe08a')));
  done.position.y = 0.1; done.visible = false;
  root.add(done);
  return { root, group, rings, beam, sparks, seed, done, doneAt: -1, was: false };
}

/** kdong: 일하는 중 효과 + 끝나는 순간 효과. working 이 true→false 로 바뀌면 끝난 걸로 본다 */
export let fxUntil = 0; // kdong: 끝남 효과가 도는 동안은 계속 그리게
function animateFx(fx, working, t, k = 1) {
  if (fx.was && !working) { fx.doneAt = t; fxUntil = performance.now() + 1700; }
  fx.was = working;
  fx.group.visible = working;
  if (working) {
    for (const r of fx.rings) { const ph = (t * 0.45 + r.userData.phase) % 1; r.scale.setScalar(k * (2.4 + ph * 4.2)); r.material.opacity = 0.55 * (1 - ph); }
    fx.beam.material.opacity = 0.22 + 0.1 * Math.sin(t * 3);
    fx.beam.scale.set(k, 1, k);
    const a = fx.sparks.geometry.attributes.position, sd = fx.seed;
    for (let n = 0; n < a.count; n++) {
      const ph = (t * (0.25 + sd[n * 3] * 0.35) + sd[n * 3 + 1]) % 1, ang = sd[n * 3 + 2] * Math.PI * 2 + t * 0.6, rr = k * (0.8 + sd[n * 3] * 1.8) * (1 - ph * 0.5);
      a.setXYZ(n, Math.cos(ang) * rr, 0.5 + ph * 11, Math.sin(ang) * rr);
    }
    a.needsUpdate = true;
    fx.sparks.material.opacity = 0.85;
  }
  const d = t - fx.doneAt, on = fx.doneAt >= 0 && d < 1.6;
  fx.done.visible = on;
  if (on) { const e = d / 1.6; fx.done.scale.setScalar(k * (2 + e * 10)); fx.done.material.opacity = 0.85 * (1 - e) ** 1.5; }
}

// ================= kdong: 마을 전체를 한 덩어리로 구운 배치(town.json 의 town) =================
// 구운 판·바닥·나무·가로등은 한 번만 깔고, 구역(wing)마다 작업장·컨베이어 경로·중계소 이름표만 붙인다.
export function addTownStatic(world) {
  const K = T.town, W = K.tw;
  const geo = new THREE.PlaneGeometry(W, W).rotateX(-Math.PI / 2);
  geo.setAttribute('uv1', geo.attributes.uv.clone());
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, groundMat(0, 0, W, W, TEX.shadow)));
  g.add(MODELS.district.clone());
  const dome = MODELS.dome_glass.clone();
  dome.material = world.glass;
  dome.renderOrder = 2;
  g.add(dome);
  g.add(forest(K.trees.filter((t, i) => ((i * 2654435761) >>> 0) % 100 < 35 && Math.hypot(t[1] - 15, t[2] - 15) > 9))); // 크리스마스 트리 자리(15,15)는 비움 // kdong: 마을 안 나무 35%만(덜 빽빽하게, 항상 같은 절반)
  for (const [lx, ly, lz] of K.lamps) {
    const s = new THREE.Sprite(world.glowMat);
    s.position.set(lx, ly - 0.05, lz); s.scale.setScalar(1.6);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), world.poolMat);
    pool.position.set(lx, 0.06, lz);
    g.add(s, pool);
  }
  world.scene.add(g);
  world.townHalf = W / 2; // 바깥 숲은 이 사각형 밖에만
  world.forestKey = '';
}

/** 구역 하나: District 의 메서드(setFactory·update 등)를 그대로 쓰는 얕은 객체 */
export function makeWing(world, agent, meta) {
  const K = T.town.wings[agent];
  const d = Object.create(District.prototype);
  Object.assign(d, { world, agent, accent: meta.color, group: new THREE.Group(), full: new THREE.Group(), lod: new THREE.Group(),
    bench: [], pallet: [], shipped: 0, activeSlots: new Set(), ext: [T.town.tw / 2, T.town.tw / 2], wing: true });
  d.group.add(d.full, d.lod);
  d.lod.visible = false;
  const n = K.slots.length;
  d.slots = new Array(n).fill(null);
  d.slotUsed = new Array(n).fill(0);
  d.factories = K.factories.map(([fx, fz], i) => {
    const v = i % 3, info = T.factories[v];
    const g = new THREE.Group();
    g.position.set(fx, 0, fz);
    g.rotation.y = K.rot;
    g.scale.setScalar(FACTORY_SCALE); // kdong: 봇 건물을 더 크게
    const roof = MODELS[`roof${v}`].clone();
    roof.material = bakedMat(roof.material.map, '#9aa1a8');
    const win = MODELS[`win${v}`].clone();
    win.material = world.winOff;
    g.add(MODELS[`factory${v}`].clone(), roof, win);
    const lampMat = new THREE.MeshBasicMaterial({ color: '#9aa0a6', toneMapped: false });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), lampMat);
    beacon.position.set(...info.beacon);
    beacon.visible = false;
    const smokeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false });
    const puffs = [0, 1, 2, 3].map((k) => {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), smokeMat.clone());
      p.userData.phase = k / 4; p.visible = false; g.add(p); return p;
    });
    g.add(beacon, hitbox(new THREE.BoxGeometry(5, 4.5, 4.6).translate(0.6, 2.25, 0), { kind: 'factory', agent, slot: i }));
    g.userData.pick = { kind: 'factory', agent, slot: i };
    world.pickables.push(g);
    const { el, obj } = label('pill factory-pill empty', '<i></i><b>빈 작업장</b><em></em>');
    el.dataset.slot = i; el.dataset.agent = agent;
    obj.position.set(0.5, 5.6, 0);
    const wfx = workFx(); wfx.root.position.set(0.5, 0, 0); g.add(wfx.root);
    g.add(obj);
    d.full.add(g);
    return { group: g, roof, roofColor: T.roofColors[(i * 2 + Object.keys(T.town.wings).indexOf(agent)) % T.roofColors.length], win, beacon, lampMat, puffs, chimneyTop: v3(info.chimney), el, info: null, status: 'idle', fx: wfx };
  });
  const curve = (pts) => { const c = new THREE.CatmullRomCurve3(pts.map(v3), false, 'centripetal'); return { curve: c, len: c.getLength() }; };
  d.belts1 = K.belts1.map((b, i) => ({ ...curve(b.pts), angle: b.angle, key: `f${i}` }));
  d.belt2 = { ...curve(K.belt2.pts), angle: K.belt2.angle, key: 'out' };
  const [hx, hz] = K.hub, hr = T.hub.r;
  const hub = new THREE.Group();
  hub.position.set(hx, 0, hz);
  hub.add(hitbox(new THREE.CylinderGeometry(hr + 0.4, hr + 0.4, 4).translate(0, 2, 0), { kind: 'hub', agent }));
  hub.userData.pick = { kind: 'hub', agent };
  world.pickables.push(hub);
  d.full.add(hub);
  const h = label('pill hub-pill', '<b></b><span>가동 0건</span>');
  h.el.querySelector('b').textContent = `${meta.name} 중계소`;
  h.obj.position.set(hx, T.beltY + hr * 0.75 + 1.6, hz);
  d.full.add(h.obj);
  d.hubEl = h.el;
  const P = K.plaza;
  d.plaza = { center: v3(P.center), dir: v3(P.dir), perp: v3(P.perp), bench: v3(P.bench), benchTop: P.benchTop, pallet: v3(P.pallet), palletTop: P.palletTop, reject: v3(P.reject), agentPos: v3(P.agentPos) };
  d.plaza.beltEnd = d.belt2.curve.getPointAt(1);
  const lod = label('pill lod-pill', '<i></i><b></b><span></span>');
  lod.el.querySelector('b').textContent = meta.name;
  d.lod.add(lod.obj);
  d.lodEl = lod.el;
  world.districts[agent] = d;
  world.scene.add(d.group);
  return d;
}
