// kdong: 마을 꾸미기 — 꽃밭, 눈 쌓인 전나무, 크리스마스 트리, 집 처마 전구.
// 전부 기본 도형을 이어 붙인 로우폴리(animals.js 와 같은 방식). 반짝임은 점(Points) 색만 바꿔서 가볍게.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, mesh, S, C, B, Y } from './animals.js';
import { DOT, T } from './world.js';

const BULB = ['#ff4a4a', '#ffd23f', '#4ad9ff', '#7dff6a', '#ff8ad8', '#ffffff'].map((c) => new THREE.Color(c));
const now = new Date();
export const XMAS = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 10);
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
  // 층층이 풍성하게: 층마다 짙은 초록 + 살짝 밝은 초록 겹
  const layers = [[3.0, 2.4, 1.5], [2.6, 2.2, 2.7], [2.15, 2.0, 3.8], [1.7, 1.8, 4.85], [1.2, 1.6, 5.8], [0.7, 1.3, 6.65]];
  const parts = [part(Y(0.38, 1.4), '#6b4426', 0, 0.7, 0), part(Y(0.9, 0.6), '#b8322f', 0, 0.3, 0), part(Y(0.95, 0.12), '#f2c84b', 0, 0.62, 0)];
  for (const [r, h, y] of layers) parts.push(part(C(r, h, 12), '#1d6a3a', 0, y, 0), part(C(r * 0.82, h * 0.8, 12), '#2b8a4c', 0, y + h * 0.22, 0, 0, 0.26));
  // 선물 상자 더미(리본 십자)
  const gifts = [[2.1, 0.7, '#d8343a', 0.8], [-1.8, 1.3, '#2f6fd0', 0.7], [0.4, 2.3, '#f0b429', 0.6], [-1.5, -1.9, '#8b3fd0', 0.75], [1.9, -1.3, '#21a36b', 0.6], [-2.4, -0.2, '#ff7aa8', 0.55], [0.6, -2.4, '#e8e8f0', 0.65], [2.6, 1.9, '#3fc1c9', 0.45], [-0.6, 2.7, '#d8343a', 0.45]];
  for (const [x, z, c, sz] of gifts) {
    const ry = x * 0.7, rib = c === '#f0b429' ? '#d8343a' : '#ffe27a';
    parts.push(part(B(sz, sz, sz), c, x, sz / 2, z, 0, ry), part(B(sz * 1.03, sz * 1.03, sz * 0.16), rib, x, sz / 2, z, 0, ry), part(B(sz * 0.16, sz * 1.03, sz * 1.03), rib, x, sz / 2, z, 0, ry), part(S(sz * 0.18, 6, 4), rib, x, sz + 0.05, z));
  }
  // 지팡이 사탕 네 개(빨강·하양 줄무늬)
  for (const [x, z] of [[3.6, 0], [-3.6, 0], [0, 3.6], [0, -3.6]]) {
    for (let i = 0; i < 6; i++) parts.push(part(Y(0.12, 0.28), i % 2 ? '#ffffff' : '#e02f2f', x, 0.14 + i * 0.28, z));
    for (let i = 0; i < 5; i++) { const a = (i / 4) * Math.PI; parts.push(part(S(0.13, 6, 4), i % 2 ? '#ffffff' : '#e02f2f', x + (1 - Math.cos(a)) * 0.22 * Math.sign(x || 1), 1.75 + Math.sin(a) * 0.25, z)); }
  }
  g.add(mesh(parts));
  // 눈 쌓인 바닥
  const snow = new THREE.Mesh(new THREE.CircleGeometry(4.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#f3f6fa' }));
  snow.position.y = 0.04;
  g.add(snow);
  // 금빛 반짝이 줄(나선)과 빨간 리본 줄
  const helix = (turns, r0, ph) => new THREE.CatmullRomCurve3(Array.from({ length: 80 }, (_, i) => { const u = i / 79, a = u * Math.PI * 2 * turns + ph, rr = (r0 * (1 - u) + 0.3) * 1.02; return new THREE.Vector3(Math.cos(a) * rr, 0.9 + u * 6.2, Math.sin(a) * rr); }));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(helix(4, 3.0, 0), 240, 0.09, 5), new THREE.MeshBasicMaterial({ color: '#ffd24a', toneMapped: false })));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(helix(4, 3.0, Math.PI), 240, 0.07, 5), new THREE.MeshBasicMaterial({ color: '#e0283a', toneMapped: false })));
  // 장식 공: 크고 많이
  const balls = [], r = seeded(7), BALL = ['#e23b3b', '#f5c542', '#3b8be2', '#e8e8f0', '#c040e0', '#ff8a2a'];
  for (const [rad, h, y] of layers) for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + y * 1.7, k = rnd(r, 0.1, 0.85), rr = rad * (1 - k) + 0.12;
    balls.push(part(S(0.2, 8, 6), BALL[i % BALL.length], Math.cos(a) * rr, y - h / 2 + h * k, Math.sin(a) * rr));
  }
  g.add(new THREE.Mesh(mergeGeometries(balls), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
  // 꼭대기 별 + 빛살
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? 0.36 : 0.85; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1), new THREE.MeshBasicMaterial({ color: '#ffe066', toneMapped: false }));
  star.position.y = 7.75;
  g.add(star);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: DOT, color: '#ffe08a', transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.y = 7.75; glow.scale.setScalar(4);
  g.add(glow);
  // 전구 세 줄(나선) + 바닥 둘레 한 줄
  const pts = [];
  for (const [ph, n] of [[0.5, 120], [2.6, 120], [4.7, 120]]) for (let i = 0; i < n; i++) { const u = i / n, a = u * Math.PI * 2 * 5 + ph, rr = 3.0 * (1 - u) + 0.35; pts.push([Math.cos(a) * rr, 0.85 + u * 6.2, Math.sin(a) * rr]); }
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; pts.push([Math.cos(a) * 4.3, 0.12, Math.sin(a) * 4.3]); }
  const lights = bulbs(pts, 9);
  g.add(lights);
  // 트리 둘레에 떠도는 반짝이
  const N = 50, sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const sparkle = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#fff4c2', map: DOT, size: 6, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  sparkle.frustumCulled = false;
  sparkle.userData.seed = Float32Array.from({ length: N * 3 }, () => Math.random());
  g.add(sparkle);
  g.userData = { star, glow, lights, sparkle };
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
    const free = (x, z, pad = 0) => !ponds.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < pr + 2 + pad) && Math.hypot(x - 15, z - 15) > 8.5 + pad;
    // 크리스마스 트리: 처음 보이는 쪽(카메라 앞) 풀밭, 본부 옆
    this.tree = christmasTree();
    this.tree.position.set(15, 0, 15);
    this.tree.scale.setScalar(1.75);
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
    this.winGlow = new THREE.SpriteMaterial({ map: DOT, color: '#ffb84d', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.yard = new THREE.MeshBasicMaterial({ map: DOT, color: '#ff9a3c', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });

    // 크리스마스 철(12월~1월 10일)에만: 트리, 쌓인 눈 자국, 처마 전구(눈 내림은 main 이 켠다)
    const drift = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: DOT, color: '#f6f9fc', transparent: true, opacity: 0.9, depthWrite: false }), 90);
    let dn = 0;
    for (let i = 0; i < 400 && dn < 90; i++) {
      const sx = i & 1 ? 1 : -1, sz = i & 2 ? 1 : -1, x = sx * rnd(r, 12, 58), z = sz * rnd(r, 12, 58);
      if (!free(x, z, -3)) continue;
      const k = rnd(r, 2.5, 6.5);
      drift.setMatrixAt(dn++, m.compose(v.set(x, 0.03, z), q.setFromEuler(new THREE.Euler(0, r() * 3, 0)), s.set(k, 1, k * rnd(r, 0.5, 1))));
    }
    drift.count = dn;
    drift.renderOrder = 1;
    g.add(drift);
    this.tree.visible = drift.visible = XMAS;
  }

  /** 집 처마 전구: 지붕 상자의 아래 둘레를 따라(구역이 생길 때 main 이 부른다) */
  addWing(d) {
    this.addHub(d);
    for (const f of d.factories || []) {
      f.roof.geometry.computeBoundingBox();
      const b = f.roof.geometry.boundingBox, y = b.min.y + 0.05, pts = [];
      const edge = (x0, z0, x1, z1) => { const L = Math.hypot(x1 - x0, z1 - z0), k = Math.max(2, Math.round(L / 0.55)); for (let i = 0; i < k; i++) pts.push([x0 + (x1 - x0) * i / k, y, z0 + (z1 - z0) * i / k]); };
      edge(b.min.x, b.min.z, b.max.x, b.min.z); edge(b.max.x, b.min.z, b.max.x, b.max.z); edge(b.max.x, b.max.z, b.min.x, b.max.z); edge(b.min.x, b.max.z, b.min.x, b.min.z);
      const l = bulbs(pts, 5);
      f.group.add(l);
      l.visible = XMAS;
      // 밤: 앞면(+x) 창으로 새어 나오는 불빛 + 집 앞 마당을 비추는 빛
      for (const z of [-0.8, 0.8]) { const h = new THREE.Sprite(this.winGlow); h.position.set(2.4, 1.5, z); h.scale.setScalar(2.2); f.group.add(h); }
      const yard = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 6).rotateX(-Math.PI / 2), this.yard);
      yard.position.set(4.3, 0.36, 0);
      f.group.add(yard);
      this.houses.push(l);
    }
  }

  /** 중계소 효과: 바닥 테두리 빛 점 띠(늘 천천히 돎) + 돔 꼭대기 빛 왕관 + 일할 땐 퍼지는 물결·도는 빛 구슬 */
  addHub(d) {
    const [hx, hz] = T.town.wings[d.agent].hub, R = T.hub.r, acc = new THREE.Color(d.accent || '#ffb066'), white = new THREE.Color('#fff6e0');
    const root = new THREE.Group();
    root.position.set(hx, 0, hz);
    const ring = (n, r, y, size) => {
      const g = new THREE.BufferGeometry(), pos = [], col = [];
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, c = i % 4 ? acc : white; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); col.push(c.r, c.g, c.b); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return new THREE.Points(g, new THREE.PointsMaterial({ size, map: DOT, vertexColors: true, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    };
    const rim = ring(64, R + 0.55, T.beltY + 0.35, 8), crown = ring(20, 1.3, T.beltY + R * 0.74, 8); // 테두리 띠는 받침대 위로
    const add = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending });
    const pulses = [0, 0.5].map((ph) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64).rotateX(-Math.PI / 2), add(acc)); m.position.y = 0.15; m.userData.ph = ph; return m; });
    const orbs = [0, 1, 2].map((i) => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: DOT, color: i ? acc : white, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); o.scale.setScalar(1.4); o.userData.ph = (i / 3) * Math.PI * 2; return o; });
    root.add(rim, crown, ...pulses, ...orbs);
    this.group.add(root);
    (this.hubs ||= []).push({ d, rim, crown, pulses, orbs, R, a: 0 });
  }

  hubFx(t, night) {
    const dt = Math.min(0.1, t - (this.hubT ?? t)); this.hubT = t;
    for (const h of this.hubs || []) {
      const spin = h.d.hubSpin ?? 0.05, busy = (h.d.lastTransit || 0) > 0, on = spin >= 0.2; // 0.05 쉼 · 0.2 봇 활동 · 0.6 물건 오가는 중
      h.a += dt * (0.3 + spin * 3);
      h.rim.rotation.y = h.a; h.crown.rotation.y = -h.a * 1.6;
      h.rim.material.opacity = (0.6 + night * 0.4) * (on ? 1 : 0.75) * (0.85 + 0.15 * Math.sin(t * 3));
      h.crown.material.opacity = on ? 0.7 + night * 0.3 : 0.45 + night * 0.3;
      for (const p of h.pulses) {
        const ph = (t * (busy ? 0.6 : 0.35) + p.userData.ph) % 1;
        p.scale.setScalar(h.R * (0.9 + ph * 0.9)); p.material.opacity = (busy ? 0.65 : on ? 0.35 : 0.14) * (1 - ph);
      }
      for (const o of h.orbs) {
        const a = h.a * 1.4 + o.userData.ph;
        o.position.set(Math.cos(a) * h.R * 0.85, 2.2 + Math.sin(t * 2 + o.userData.ph) * 0.6, Math.sin(a) * h.R * 0.85);
        o.material.opacity = busy ? 0.95 : on ? 0.45 : 0;
      }
    }
  }

  /** 전구 반짝임 + 별 숨쉬기. 밤일수록 밝게 */
  update(t) {
    const night = this.world.env?.night ?? 0, base = 0.45 + night * 0.55;
    this.winGlow.opacity = night * 0.9;
    this.yard.opacity = night * 0.32;
    this.hubFx(t, night);
    if (!XMAS) return;
    const u = this.tree.userData;
    u.star.rotation.y = t * 0.6;
    u.glow.material.opacity = (0.45 + night * 0.45) * (0.8 + 0.2 * Math.sin(t * 2));
    u.glow.scale.setScalar(4 + night * 2.5 + Math.sin(t * 3) * 0.4);
    const sp = u.sparkle.geometry.attributes.position, sd = u.sparkle.userData.seed;
    for (let n = 0; n < sp.count; n++) {
      const ph = (t * (0.08 + sd[n * 3] * 0.1) + sd[n * 3 + 1]) % 1, a = sd[n * 3 + 2] * 6.3 + t * 0.3, rr = 1 + (1 - ph) * 3.2;
      sp.setXYZ(n, Math.cos(a) * rr, 0.5 + ph * 8, Math.sin(a) * rr);
    }
    sp.needsUpdate = true;
    u.sparkle.material.opacity = 0.5 + night * 0.5;
    if (t - (this.lastTw || 0) < 0.07) return; // 전구 색은 초당 15번이면 충분
    this.lastTw = t;
    const tw = (p, speed) => {
      const a = p.geometry.attributes.color, sd = p.userData.seed;
      for (let i = 0; i < sd.length; i++) {
        const [ci, ph] = sd[i], c = BULB[(ci + Math.floor(t * 0.5 + ph)) % BULB.length], k = base * (0.55 + 0.45 * Math.max(0, Math.sin(t * speed + ph * 3)));
        a.setXYZ(i, c.r * k, c.g * k, c.b * k);
      }
      a.needsUpdate = true;
    };
    tw(u.lights, 2.2);
    for (const h of this.houses) tw(h, 1.6);
  }
}
