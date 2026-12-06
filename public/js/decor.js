// kdong: 마을 꾸미기 — 꽃밭, 눈 쌓인 전나무, 크리스마스 트리, 집 처마 전구.
// 전부 기본 도형을 이어 붙인 로우폴리(animals.js 와 같은 방식). 반짝임은 점(Points) 색만 바꿔서 가볍게.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, mesh, S, C, B, Y } from './animals.js';
import { DOT } from './world.js';

const BULB = ['#ff4a4a', '#ffd23f', '#4ad9ff', '#7dff6a', '#ff8ad8', '#ffffff'].map((c) => new THREE.Color(c));
const rnd = (r, a, b) => a + r() * (b - a);
function seeded(s) { return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

/** 반짝이는 전구 묶음: 점 위치 목록 → Points */
function bulbs(pts, size = 7) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts.flat()), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pts.length * 3), 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: DOT, vertexColors: true, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  p.userData.seed = pts.map((_, i) => [i % BULB.length, Math.random() * 6.3]);
  return p;
}

function christmasTree() {
  const g = new THREE.Group();
  const layers = [[2.6, 2.6, 1.6], [2.1, 2.3, 3.0], [1.6, 2.0, 4.3], [1.05, 1.7, 5.5]];
  const parts = [part(Y(0.35, 1.4), '#6b4426', 0, 0.7, 0), part(Y(1.2, 0.5), '#8a5a35', 0, 0.25, 0)];
  for (const [r, h, y] of layers) {
    parts.push(part(C(r, h, 9), '#1f6b3a', 0, y, 0));
  }
  // 선물 상자
  for (const [x, z, c, s] of [[1.7, 0.6, '#d8343a', 0.7], [-1.4, 1.2, '#2f6fd0', 0.6], [0.3, 1.9, '#f0b429', 0.55], [-1.2, -1.5, '#8b3fd0', 0.65], [1.5, -1.1, '#21a36b', 0.5]]) {
    parts.push(part(B(s, s, s), c, x, s / 2, z, 0, x * 0.7), part(B(s * 1.02, s * 1.02, s * 0.18), '#fff3c4', x, s / 2, z, 0, x * 0.7));
  }
  g.add(mesh(parts));
  // 장식 공
  const balls = [];
  const r = seeded(7);
  for (const [rad, h, y] of layers) for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + y, k = rnd(r, 0.15, 0.8), rr = rad * (1 - k) * 0.95 + 0.1;
    balls.push(part(S(0.16, 8, 6), ['#e23b3b', '#f5c542', '#3b8be2', '#e8e8f0'][i % 4], Math.cos(a) * rr, y - h / 2 + h * k, Math.sin(a) * rr));
  }
  g.add(new THREE.Mesh(mergeGeometries(balls), new THREE.MeshBasicMaterial({ vertexColors: true })));
  // 꼭대기 별
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? 0.28 : 0.62; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false }).translate(0, 0, -0.07), new THREE.MeshBasicMaterial({ color: '#ffd84a', toneMapped: false }));
  star.position.y = 7.2;
  g.add(star);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: DOT, color: '#ffe08a', transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.y = 7.2; glow.scale.setScalar(3);
  g.add(glow);
  // 나선으로 감은 전구
  const pts = [];
  for (let i = 0; i < 90; i++) { const u = i / 90, y = 0.9 + u * 5.6, rr = 2.7 * (1 - u) + 0.35, a = u * Math.PI * 2 * 5; pts.push([Math.cos(a) * rr, y, Math.sin(a) * rr]); }
  const lights = bulbs(pts, 8);
  g.add(lights);
  g.userData = { star, glow, lights };
  return g;
}

function pine() {
  return mesh([part(Y(0.18, 0.8), '#6b4426', 0, 0.4, 0),
    part(C(1.3, 2.0, 7), '#2b5e3f', 0, 1.6, 0), part(C(1.0, 1.7, 7), '#2f6a46', 0, 2.5, 0), part(C(0.65, 1.3, 7), '#357650', 0, 3.3, 0),
    part(C(0.32, 0.4, 7), '#f4f7fb', 0, 3.82, 0)]); // 꼭대기에만 눈 조금
}

export class Decor {
  constructor(world, ponds = []) {
    this.world = world;
    const g = (this.group = new THREE.Group());
    world.scene.add(g);
    const r = seeded(20261225);
    const free = (x, z, pad = 0) => !ponds.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < pr + 2 + pad) && Math.hypot(x - 15, z - 15) > 5 + pad;
    // 크리스마스 트리: 처음 보이는 쪽(카메라 앞) 풀밭, 본부 옆
    this.tree = christmasTree();
    this.tree.position.set(15, 0, 15);
    this.tree.scale.setScalar(1.6);
    g.add(this.tree);

    // 꽃밭: 사분면 풀밭에 무리 지어
    const petal = new THREE.InstancedMesh(mergeGeometries([part(S(0.2, 6, 4), '#ffffff', 0, 0.28, 0, 0, 0, 0, 1, 0.55, 1), part(S(0.07, 5, 4), '#ffe08a', 0, 0.36, 0)]), new THREE.MeshBasicMaterial({ vertexColors: true }), 1400);
    const stem = new THREE.InstancedMesh(part(B(0.05, 0.28, 0.05), '#3f8a3a', 0, 0.14, 0), new THREE.MeshBasicMaterial({ vertexColors: true }), 1400);
    const FL = ['#ff6b8a', '#ffd23f', '#ffffff', '#b98cff', '#ff8a3d', '#ff4f5e', '#7fb8ff'].map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    let n = 0;
    for (let c = 0; c < 70 && n < 1380; c++) {
      const sx = c & 1 ? 1 : -1, sz = c & 2 ? 1 : -1, cx = sx * rnd(r, 13, 56), cz = sz * rnd(r, 13, 56);
      if (!free(cx, cz)) continue;
      const col = FL[Math.floor(r() * FL.length)], k = Math.floor(rnd(r, 10, 22));
      for (let i = 0; i < k; i++) {
        const a = r() * 6.3, d = Math.sqrt(r()) * 2.2, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, sc = rnd(r, 1.6, 2.4);
        m.compose(v.set(x, 0, z), q, s.set(sc, sc * rnd(r, 0.8, 1.3), sc));
        petal.setMatrixAt(n, m); stem.setMatrixAt(n, m);
        petal.setColorAt(n, r() < 0.15 ? FL[Math.floor(r() * FL.length)] : col);
        n++;
      }
    }
    petal.count = stem.count = n;
    g.add(petal, stem);

    // 눈 쌓인 전나무: 사분면 바깥쪽 가장자리에
    const pg = pine();
    const pines = new THREE.InstancedMesh(pg.geometry, pg.material, 60);
    let pn = 0;
    for (let i = 0; i < 200 && pn < 60; i++) {
      const sx = i & 1 ? 1 : -1, sz = i & 2 ? 1 : -1, x = sx * rnd(r, 16, 57), z = sz * rnd(r, 16, 57);
      if (Math.max(Math.abs(x), Math.abs(z)) < 38 || !free(x, z, 1)) continue;
      const sc = rnd(r, 0.9, 1.4);
      pines.setMatrixAt(pn++, m.compose(v.set(x, 0, z), q.setFromEuler(new THREE.Euler(0, r() * 6, 0)), s.set(sc, sc * rnd(r, 0.9, 1.25), sc)));
    }
    pines.count = pn;
    g.add(pines);

    this.houses = [];
  }

  /** 집 처마 전구: 지붕 상자의 아래 둘레를 따라(구역이 생길 때 main 이 부른다) */
  addWing(d) {
    for (const f of d.factories || []) {
      f.roof.geometry.computeBoundingBox();
      const b = f.roof.geometry.boundingBox, y = b.min.y + 0.05, pts = [];
      const edge = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0), k = Math.max(2, Math.round(L / 0.55)); for (let i = 0; i < k; i++) pts.push([x0 + (x1 - x0) * i / k, y, z0 + (z1 - z0) * i / k]); };
      edge(b.min.x, b.min.z, b.max.x, b.min.z); edge(b.max.x, b.min.z, b.max.x, b.max.z); edge(b.max.x, b.max.z, b.min.x, b.max.z); edge(b.min.x, b.max.z, b.min.x, b.min.z);
      const l = bulbs(pts, 5);
      f.group.add(l);
      // 밤에 집 앞을 밝히는 따뜻한 빛 웅덩이
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2), this.world.poolMat);
      pool.position.set(0.5, 0.35, 0); // 마당 바닥보다 살짝 위
      const halo = new THREE.Sprite(this.world.glowMat); // 창으로 새어 나오는 불빛
      halo.position.set(0.5, 1.8, 0); halo.scale.setScalar(5.5);
      f.group.add(pool, halo);
      this.houses.push(l);
    }
  }

  /** 전구 반짝임 + 별 숨쉬기. 밤일수록 밝게 */
  update(t) {
    const night = this.world.env?.night ?? 0, base = 0.45 + night * 0.55;
    const tw = (p, speed) => {
      const a = p.geometry.attributes.color, sd = p.userData.seed;
      for (let i = 0; i < sd.length; i++) {
        const [ci, ph] = sd[i], c = BULB[(ci + Math.floor(t * 0.5 + ph)) % BULB.length], k = base * (0.55 + 0.45 * Math.max(0, Math.sin(t * speed + ph * 3)));
        a.setXYZ(i, c.r * k, c.g * k, c.b * k);
      }
      a.needsUpdate = true;
    };
    tw(this.tree.userData.lights, 2.2);
    for (const h of this.houses) tw(h, 1.6);
    const u = this.tree.userData;
    u.star.rotation.y = t * 0.6;
    u.glow.material.opacity = (0.35 + night * 0.5) * (0.8 + 0.2 * Math.sin(t * 2));
    u.glow.scale.setScalar(3 + night * 2);
  }
}
