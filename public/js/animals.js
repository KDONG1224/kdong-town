// kdong: 마을을 돌아다니는 동물들 — 토끼·사슴·여우는 날개(구역) 사이 풀밭을 거닐고, 오리는 연못을 돌고, 새는 하늘을 난다.
// 모양은 기본 도형을 이어 붙인 로우폴리(직접 만든 것). 한 마리 = 메시 한두 개(정점 색)로 그려서 가볍게.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 마을은 조명 없이 구운 색이라 Lambert 는 새까매진다 → 면 방향으로 명암을 정점 색에 직접 굽는다
const MAT = new THREE.MeshBasicMaterial({ vertexColors: true });
const SUN = new THREE.Vector3(0.4, 0.85, 0.35).normalize();
export function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.clone().toNonIndexed();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  g.computeVertexNormals();
  const c = new THREE.Color(color), n = g.attributes.position.count, nor = g.attributes.normal, v = new THREE.Vector3();
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = 0.62 + 0.45 * Math.max(0, v.fromBufferAttribute(nor, i).dot(SUN)); col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
export const S = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h), B = (x, y, z) => new THREE.BoxGeometry(x, y, z);
export const C = (r, h, n = 6) => new THREE.ConeGeometry(r, h, n), Y = (r, h) => new THREE.CylinderGeometry(r, r, h, 5);
export const mesh = (parts) => { const m = new THREE.Mesh(mergeGeometries(parts), MAT); m.castShadow = true; return m; };

// 앞쪽 = +z
const MAKE = {
  rabbit: () => mesh([part(S(0.32), '#f4efe6', 0, 0.32, 0, 0, 0, 0, 1, 0.9, 1.25), part(S(0.22), '#f4efe6', 0, 0.62, 0.3),
    part(B(0.08, 0.36, 0.05), '#f4efe6', -0.08, 0.92, 0.26, -0.2, 0, -0.15), part(B(0.08, 0.36, 0.05), '#f4efe6', 0.08, 0.92, 0.26, -0.2, 0, 0.15),
    part(S(0.1), '#ffffff', 0, 0.38, -0.4), part(S(0.035), '#3a2a24', -0.09, 0.66, 0.48), part(S(0.035), '#3a2a24', 0.09, 0.66, 0.48), part(S(0.04), '#f2a0a8', 0, 0.6, 0.52)]),
  deer: () => mesh([part(B(0.55, 0.5, 1.1), '#a8693a', 0, 1.05, 0), part(B(0.22, 0.6, 0.22), '#a8693a', 0, 1.45, 0.45, 0.4),
    part(B(0.3, 0.3, 0.5), '#a8693a', 0, 1.78, 0.62), part(S(0.07), '#2a1d16', 0, 1.74, 0.89), part(B(0.36, 0.08, 0.5), '#f1e2c8', 0, 0.82, 0),
    ...[[-0.18, 0.38], [0.18, 0.38], [-0.18, -0.38], [0.18, -0.38]].map(([x, z]) => part(Y(0.07, 0.8), '#8a5530', x, 0.4, z)),
    part(Y(0.035, 0.45), '#d9c19a', -0.1, 2.1, 0.55, 0, 0, 0.35), part(Y(0.035, 0.45), '#d9c19a', 0.1, 2.1, 0.55, 0, 0, -0.35),
    part(S(0.1), '#ffffff', 0, 1.15, -0.58)]),
  fox: () => mesh([part(B(0.36, 0.34, 0.8), '#e07a34', 0, 0.42, 0), part(S(0.24), '#e07a34', 0, 0.66, 0.46, 0, 0, 0, 1, 0.9, 1.1),
    part(C(0.1, 0.28, 4), '#e07a34', -0.12, 0.92, 0.42), part(C(0.1, 0.28, 4), '#e07a34', 0.12, 0.92, 0.42), part(C(0.1, 0.22, 5), '#f6ede2', 0, 0.6, 0.72, Math.PI / 2),
    part(C(0.17, 0.7, 6), '#e07a34', 0, 0.5, -0.62, -Math.PI / 2 - 0.4), part(S(0.09), '#f6ede2', 0, 0.68, -0.92),
    ...[[-0.12, 0.28], [0.12, 0.28], [-0.12, -0.28], [0.12, -0.28]].map(([x, z]) => part(Y(0.05, 0.3), '#3a2a24', x, 0.15, z))]),
  duck: () => mesh([part(S(0.3), '#fafaf2', 0, 0.18, 0, 0, 0, 0, 1, 0.75, 1.3), part(S(0.18), '#2f7a4e', 0, 0.48, 0.3), part(C(0.07, 0.2, 4), '#f0a030', 0, 0.45, 0.52, Math.PI / 2),
    part(C(0.12, 0.25, 4), '#fafaf2', 0, 0.3, -0.4, -Math.PI / 2 - 0.6)]),
  bird: () => mesh([part(S(0.16), '#4a6fa8', 0, 0, 0, 0, 0, 0, 1, 0.9, 1.6), part(S(0.11), '#4a6fa8', 0, 0.06, 0.24), part(C(0.04, 0.12, 4), '#f0b040', 0, 0.05, 0.38, Math.PI / 2)]),
};
function wings() { // 새 날개(따로 펄럭임)
  const w = (side) => { const m = new THREE.Mesh(mergeGeometries([part(B(0.5, 0.03, 0.22), '#5f86c2', side * 0.26, 0, 0)]), MAT); return m; };
  return [w(-1), w(1)];
}

const rnd = (a, b) => a + Math.random() * (b - a);
export class AnimalSystem {
  constructor(world, ponds = []) {
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.list = [];
    this.ponds = ponds;
    const quad = (q) => [q & 1 ? 1 : -1, q & 2 ? 1 : -1];
    // 걷는 동물: 날개 사이 대각선 풀밭(사분면)에서만
    const walkers = [['rabbit', 6], ['deer', 3], ['fox', 3]];
    let q = 0;
    for (const [kind, n] of walkers) for (let i = 0; i < n; i++) {
      const [sx, sz] = quad(q++ % 4), m = MAKE[kind]();
      const a = { kind, m, sx, sz, speed: kind === 'rabbit' ? 2.2 : kind === 'deer' ? 1.6 : 2.6, wait: rnd(0, 3), hop: Math.random() * 6 };
      a.pos = this.spot(sx, sz); a.to = a.pos.clone();
      m.position.copy(a.pos); m.scale.setScalar(kind === 'deer' ? 1.7 : kind === 'fox' ? 2 : 2.2); // 멀리서도 보이게 조금 과장
      this.group.add(m); this.list.push(a);
    }
    // 오리: 연못마다 두 마리
    for (const [x, z, r] of ponds) for (let i = 0; i < 2; i++) {
      const m = MAKE.duck(); m.scale.setScalar(2);
      this.group.add(m); this.list.push({ kind: 'duck', m, cx: x, cz: z, r: r * 0.55, ph: i * Math.PI + Math.random(), sp: rnd(0.25, 0.4) });
    }
    // 새: 마을 위를 크게 돈다
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group(), body = MAKE.bird(), [l, r] = wings();
      g.add(body, l, r); g.scale.setScalar(2.4);
      this.group.add(g); this.list.push({ kind: 'bird', m: g, l, r, R: rnd(25, 55), h: rnd(14, 22), ph: Math.random() * 6.3, sp: rnd(0.08, 0.14) * (Math.random() < 0.5 ? -1 : 1) });
    }
  }

  /** 사분면 안 빈 풀밭 한 점(축 근처 건물·컨베이어, 본부, 연못은 피함) */
  spot(sx, sz) {
    for (let k = 0; k < 20; k++) {
      const x = sx * rnd(17, 54), z = sz * rnd(17, 54);
      if (this.ponds.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r + 1.5)) continue;
      return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(sx * 40, 0, sz * 40);
  }

  update(dt, t) {
    dt = Math.min(dt, 0.1);
    for (const a of this.list) {
      if (a.kind === 'duck') {
        a.ph += dt * a.sp;
        const x = a.cx + Math.cos(a.ph) * a.r, z = a.cz + Math.sin(a.ph) * a.r;
        a.m.position.set(x, 0.05 + Math.sin(t * 2 + a.ph) * 0.03, z);
        a.m.rotation.y = -a.ph; // 원을 따라 앞을 본다
        continue;
      }
      if (a.kind === 'bird') {
        a.ph += dt * a.sp;
        a.m.position.set(Math.cos(a.ph) * a.R, a.h + Math.sin(t * 0.7 + a.R) * 1.2, Math.sin(a.ph) * a.R);
        a.m.rotation.y = -a.ph + (a.sp > 0 ? 0 : Math.PI);
        const f = Math.sin(t * 12 + a.R) * 0.7; a.l.rotation.z = f; a.r.rotation.z = -f;
        continue;
      }
      // 걷는 동물: 잠깐 쉬었다가 근처 다른 곳으로
      if (a.wait > 0) { a.wait -= dt; a.m.position.y = 0; continue; }
      const d = a.to.clone().sub(a.pos); const L = d.length();
      if (L < 0.2) { a.wait = rnd(1.5, 6); const n = this.spot(a.sx, a.sz); a.to = a.pos.clone().lerp(n, Math.min(1, 9 / Math.max(1, a.pos.distanceTo(n)))); continue; }
      a.pos.addScaledVector(d.normalize(), Math.min(L, a.speed * dt));
      a.hop += dt * (a.kind === 'rabbit' ? 9 : 7);
      const lift = a.kind === 'rabbit' ? Math.abs(Math.sin(a.hop)) * 0.35 : Math.abs(Math.sin(a.hop)) * 0.06;
      a.m.position.set(a.pos.x, lift, a.pos.z);
      const want = Math.atan2(d.x, d.z); let dr = want - a.m.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      a.m.rotation.y += dr * Math.min(1, dt * 6);
    }
  }
}
