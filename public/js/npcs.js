// kdong: 마을 NPC. 장식이 아니라 상태를 보여 준다.
//  - 봇이 일하면(working) 그 작업장 마당에 일꾼 2명, 답 기다리면(waiting) 1명. 쉬면 들어간다
//  - 서브에이전트가 뜬 구역은 중계소 ↔ 본부를 오가는 심부름꾼(최대 2명)
//  - 늘 본부 광장에 2명이 어슬렁(본부가 일하면 1명 더)
// ponytail: 길찾기 없이 정해진 마당·광장 안에서만 걷는다. 동시 최대 20명
import * as THREE from 'three';
import { figure } from './agents.js';
import { T, MODELS } from './world.js';

const MAX = 20, SPEED = 1.6, SCALE = 0.42;
const rand = (a, b) => a + Math.random() * (b - a);

export class NpcSystem {
  constructor(world) {
    this.world = world;
    this.items = new Map(); // key -> npc
    this.flights = []; // 지시 소포: 본부 → 중계소 → 작업장
    this.group = new THREE.Group();
    world.scene.add(this.group);
  }

  /** 구역 마당: 작업장 앞(중계소 쪽) 반지름 2.6 원 */
  yard(wing, slot) {
    const W = T.town.wings[wing], [fx, fz] = W.factories[slot], [hx, hz] = W.hub;
    const d = new THREE.Vector2(hx - fx, hz - fz).normalize();
    return { kind: 'area', c: new THREE.Vector3(fx + d.x * 5.2, 0.1, fz + d.y * 5.2), r: 2.4 };
  }

  /** 스냅숏마다 있어야 할 NPC 목록을 맞춘다 */
  sync(sessions) {
    if (!T.town) return;
    const want = [];
    const byProject = new Map();
    for (const s of sessions) (byProject.get(s.project) || byProject.set(s.project, []).get(s.project)).push(s);
    for (const [wing, W] of Object.entries(T.town.wings)) {
      const D = this.world.districts[wing];
      if (!D) continue;
      let subs = 0;
      D.slots.forEach((proj, slot) => {
        const list = byProject.get(proj) || [];
        const n = list.some((x) => x.status === 'working') ? 2 : list.some((x) => x.status === 'waiting') ? 1 : 0;
        for (let k = 0; k < n; k++) want.push({ key: `${wing}:${slot}:${k}`, color: D.accent, zone: this.yard(wing, slot), kind: 'bot' });
        subs += list.reduce((a, x) => a + (x.subagents?.length || 0), 0);
      });
      const [hx, hz] = W.hub, len = Math.hypot(hx, hz), ux = hx / len, uz = hz / len, px = -uz * 1.6, pz = ux * 1.6;
      for (let k = 0; k < Math.min(2, subs); k++) {
        const a = new THREE.Vector3(ux * (T.town.hqR + 1) + px, 0.1, uz * (T.town.hqR + 1) + pz);
        const b = new THREE.Vector3(hx - ux * 6 + px, 0.1, hz - uz * 6 + pz);
        want.push({ key: `${wing}:run:${k}`, color: D.accent, zone: { kind: 'line', a, b }, kind: 'bot' });
      }
    }
    const hqBusy = sessions.some((x) => x.agent === 'hq' && x.status === 'working');
    for (let k = 0; k < (hqBusy ? 3 : 2); k++) want.push({ key: `hq:${k}`, color: '#e07a5f', zone: { kind: 'ring', c: new THREE.Vector3(0, 0.5, 0), r0: 4.2, r1: T.town.hqR - 1.2 }, kind: 'claude' });
    const keep = new Set(want.slice(0, MAX).map((w) => w.key));
    for (const [k, n] of this.items) if (!keep.has(k)) n.leaving = true;
    for (const w of want.slice(0, MAX)) {
      const n = this.items.get(w.key);
      if (n) { n.leaving = false; n.zone = w.zone; continue; }
      this.spawn(w);
    }
  }

  spawn(w) {
    const { g } = figure(w.kind === 'claude' ? 'claude' : 'npc', w.color);
    g.scale.setScalar(0.001);
    const n = { g, zone: w.zone, target: null, wait: rand(0, 1.5), leaving: false, s: 0, phase: Math.random() * 10, dir: 1 };
    g.position.copy(this.pick(n));
    this.group.add(g);
    this.items.set(w.key, n);
  }

  pick(n) {
    const z = n.zone;
    if (z.kind === 'line') { n.dir = -n.dir; return (n.dir > 0 ? z.b : z.a).clone(); }
    const a = Math.random() * Math.PI * 2;
    const r = z.kind === 'ring' ? rand(z.r0, z.r1) : Math.sqrt(Math.random()) * z.r;
    return new THREE.Vector3(z.c.x + Math.cos(a) * r, z.c.y, z.c.z + Math.sin(a) * r);
  }

  moving() { return this.items.size > 0 || this.flights.length > 0; }

  /** 지시 소포 하나를 본부에서 그 작업장까지 컨베이어를 거꾸로 타고 보낸다 */
  dispatch(D, slot) {
    if (slot < 0 || !D.belts1[slot]) return;
    const m = new THREE.Group();
    m.add(MODELS.parcel.clone());
    if (MODELS.tape) { const t = MODELS.tape.clone(); t.material = t.material.clone(); t.material.color.set('#e07a5f'); m.add(t); }
    m.scale.setScalar(1.3);
    this.group.add(m);
    const legs = [D.belt2, D.belts1[slot]].map((b) => ({ curve: b.curve, len: b.len }));
    this.flights.push({ m, legs, leg: 0, u: 1, factory: D.factories[slot] });
  }

  update(dt, t) {
    this.flights = this.flights.filter((f) => {
      const L = f.legs[f.leg];
      f.u -= (6 * dt) / L.len; // 거꾸로(끝 → 처음)
      if (f.u <= 0) {
        if (++f.leg >= f.legs.length) { f.m.removeFromParent(); f.factory?.group && (f.factory.group.scale.y = 1.08, setTimeout(() => { f.factory.group.scale.y = 1; }, 250)); return false; }
        f.u = 1;
      }
      const C = f.legs[f.leg].curve, p = C.getPointAt(Math.max(0, f.u));
      f.m.position.set(p.x, p.y + 0.35 + Math.abs(Math.sin(t * 8)) * 0.12, p.z);
      const tan = C.getTangentAt(Math.max(0, f.u));
      f.m.rotation.y = Math.atan2(-tan.x, -tan.z);
      return true;
    });
    for (const [k, n] of this.items) {
      n.s = Math.min(1, Math.max(0, n.s + (n.leaving ? -dt : dt) * 2.5));
      if (n.leaving && n.s === 0) { n.g.removeFromParent(); this.items.delete(k); continue; }
      n.g.scale.setScalar(SCALE * n.s);
      if (n.wait > 0) { n.wait -= dt; n.g.position.y = n.base ?? n.g.position.y; continue; }
      if (!n.target) n.target = this.pick(n);
      const p = n.g.position, d = new THREE.Vector3(n.target.x - p.x, 0, n.target.z - p.z), dist = d.length();
      if (dist < 0.1) { n.target = null; n.wait = n.zone.kind === 'line' ? 0.6 : rand(0.4, 2.2); continue; }
      d.multiplyScalar(Math.min(dist, SPEED * dt) / dist);
      p.x += d.x; p.z += d.z;
      n.base = n.target.y;
      p.y = n.target.y + Math.abs(Math.sin(t * 9 + n.phase)) * 0.08;
      n.g.rotation.y = Math.atan2(d.x, d.z);
    }
  }
}
