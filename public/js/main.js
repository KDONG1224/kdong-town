// 入口：渲染器、相机与후期，把실시간数据接到 3D 小镇和 HUD 上；매개 agent 월개街区，铺在可平移缩放的无限画布上
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { World, loadTown, releaseTextures, T, addTownStatic, makeWing, fxUntil } from './world.js';
import { AgentActor } from './agents.js';
import { ParcelSystem } from './parcels.js';
import { AnimalSystem } from './animals.js';
import { Decor, XMAS } from './decor.js';
import { startUsage } from './usage.js';
import { Hud } from './hud.js';
import { Inspector } from './inspector.js';
import { CollaborationPanel } from './collaboration.js';
import { PanelControls } from './panels.js';
import { townAudio } from './audio.js';
import { alerts, AlertCooldown, completedTurn } from './alerts.js';
import { stateInfo } from './task.js';
import { connect, getJSON, postJSON, setApiMode } from './api.js';
import { CAMERA_HOME, DISTRICT, SLOT_Z } from './layout.js';
import { GROUPS, BOT_NAME, DEMO_ONLY } from './groups.js';
import { NpcSystem } from './npcs.js';
import { Chat } from './chat.js';
import './tooltip.js'; // kdong: shadcn 모양 공통 툴팁
import { AGENT, CAT, STATUS, clamp, esc, fmtDur, displayTitle, loadPrefs, savePrefs, setAgents, localParts, smooth, workVerb, plainText, setSeenMap } from './util.js';

const prefs = loadPrefs();
let demoMode = false, currentRun = 0, modeBusy = false, modeEpoch = 0, stream = null;
let raf = 0, timer = 0; // 帧调度（见主循环 kick / loop）
const WEATHERS = ['auto', 'clear', 'cloudy', 'rain', 'snow', 'storm', 'fog'];
const WEATHER_NAME = { clear: '맑음', partly: '구름 많음', cloudy: '흐림', fog: '안개', rain: '비', snow: '눈', storm: '뇌우' };
const TIMES = ['auto', 'day', 'night'];
const TIME_NAME = { auto: '낮/밤: 자동', day: '낮/밤: 낮', night: '낮/밤: 밤' };
const RANK = { waiting: 0, stalled: 1, working: 2, done: 3, idle: 4, sleep: 5 };

// ---------- 渲染器与相机 ----------
const host = document.getElementById('scene');
// 省电优先：不强制独显；光照흐림影都烘焙在贴图里，不켜기실시간흐림影
// 高분屏本身像素够密，不켜기多重采样抗锯齿：它要额外분配几块全屏缓冲，占上百 MB 显存
const renderer = new THREE.WebGLRenderer({ antialias: devicePixelRatio < 1.5, powerPreference: 'low-power' });
// 默认按 1 倍清晰度渲染：贴图里的光影本来就柔和，和 1.5 倍几乎看不出差别，画布显存省월半；「화질: 높음」时 2 倍。
// 不做泛光、移轴这类全屏후期：매画월帧都要多跑好几遍全屏，在高분屏上能把 GPU 吃到八成
renderer.setPixelRatio(Math.min(devicePixelRatio, prefs.hq ? 2 : 1));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.localClippingEnabled = true; // kdong: 구역 광장 쪽 잘라내기
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.appendChild(renderer.domElement);

const labels = new CSS2DRenderer();
labels.setSize(innerWidth, innerHeight);
labels.domElement.className = 'labels';
document.body.appendChild(labels.domElement);

const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 1, 1600);
camera.position.set(...CAMERA_HOME.pos);
// 地图式操作：左键平移、右键旋转、滚턴朝光标缩放
const controls = new MapControls(camera, renderer.domElement);
controls.target.set(...CAMERA_HOME.target);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = 1.1; // kdong: 너무 눕혀 보지 않게
controls.minDistance = 30;
// kdong: 확대·이동 범위 제한. 좁은(세로) 화면은 더 멀리까지 허용
const narrow = () => Math.max(1, 1.6 / camera.aspect) ** 0.7;
const fitMax = () => (controls.maxDistance = 190 * narrow()); // kdong: 마을 전체가 겨우 들어오는 정도까지만
fitMax();
const PAN_LIMIT = { x: 38, z: 38 }; // kdong: 마을 안에서만
controls.addEventListener('change', () => {
  const t = controls.target;
  const d = new THREE.Vector3(clamp(t.x, -PAN_LIMIT.x, PAN_LIMIT.x) - t.x, 0, clamp(t.z, -PAN_LIMIT.z, PAN_LIMIT.z) - t.z);
  if (d.lengthSq()) { t.add(d); camera.position.add(d); }
});
controls.zoomToCursor = true;
// kdong: 좌클릭 드래그 = 회전, 우클릭 드래그 = 이동 (클릭 선택은 그대로)
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
controls.update();

// ---------- 场景 ----------
await loadTown(); // 烘焙好的모델和布局（public/assets）
releaseTextures(renderer);
const world = new World();
if (T.town) addTownStatic(world); // kdong: 마을 전체를 한 판으로 구운 배치
const npcs = new NpcSystem(world); // kdong: 상태를 보여 주는 NPC
const animals = T.town ? new AnimalSystem(world, T.town.ponds || []) : null; // kdong: 돌아다니는 동물
const decor = T.town ? new Decor(world, T.town.ponds || []) : null; // kdong: 꽃·전나무·크리스마스 트리·처마 전구
let chat = null; // kdong: 지휘 채팅(아래에서 만든다)
const actors = {};
const parcels = new ParcelSystem(world, actors);

// 街区位置：存在本机탐색器，拖动过的保持원래位；新 agent 从원래点向外검색第월块空地
const LAYOUT_KEY = 'agent-town:districts';
let spots = {};
try { spots = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}'); } catch {}
const saveSpots = () => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(spots)); } catch {} };
// 画布是월整片无限的大地：街区可以放在任何地方，只是不能互相压住；新街区之间隔월片森林
const GAP = 24;
const overlaps = ([x, z], except) => Object.values(world.districts).some((d) => d !== except && Math.abs(d.group.position.x - x) < DISTRICT.w + 6 && Math.abs(d.group.position.z - z) < DISTRICT.d + 6);
const RING = [];
for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) RING.push([i * (DISTRICT.w + GAP), j * (DISTRICT.d + GAP)]);
RING.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
// kdong: 4구역은 본부 기준 고정 자리. 광장(로컬 +x)이 본부를 보게 돌린다
const HQ_GAP = 34, HQ_R = 12; // 본부 중심~구역 중심, 본부 반지름, 구역 광장 자르는 로컬 x
const SLOT_PICK = { 2: [2, 4], 3: [1, 3, 5], 4: [0, 2, 4, 6], 5: [0, 1, 3, 5, 6] }; // 봇 수 → 쓰는 작업장 자리
const SLOT_ZS = { 2: [-6, 6], 3: [-10, 0, 10], 4: [-13.5, -4.5, 4.5, 13.5], 5: [-14, -7, 0, 7, 14] }; // 그 자리의 새 z
const PONDS = [[22, 22, 4.5], [-22, 22, 3.8], [22, -22, 3.8], [-22, -22, 4.5]];
const DIRS = { n: [[0, -HQ_GAP], -Math.PI / 2], s: [[0, HQ_GAP], Math.PI / 2], e: [[HQ_GAP, 0], Math.PI], w: [[-HQ_GAP, 0], 0] };
function placeDistrict(agent) {
  if (GROUPS[agent]?.dir) return DIRS[GROUPS[agent].dir][0];
  if (demoMode && agent === 'demo') return [0, 0];
  const others = Object.entries(spots).filter(([a]) => a !== agent && !world.districts[a]).map(([, p]) => p);
  const free = (c) => !overlaps(c) && !others.some(([x, z]) => Math.abs(x - c[0]) < DISTRICT.w + 6 && Math.abs(z - c[1]) < DISTRICT.d + 6);
  if (!spots[agent] || overlaps(spots[agent])) spots[agent] = RING.find(free) || [0, 0];
  saveSpots();
  return spots[agent];
}
function ensureAgent(id) {
  if (world.districts[id] || actors[id]) return;
  if (!AGENT[id]) setAgents([{ id }]);
  if (T.town && T.town.wings[id]) { // kdong: 통째로 구운 마을의 구역
    decor?.addWing(makeWing(world, id, AGENT[id]));
    actors[id] = new AgentActor(world, id);
    actors[id].root.visible = false;
    return;
  }
  if (id === 'hq') { // kdong: 본부는 구역이 아니라 가운데 단 하나
    const spokes = Object.values(GROUPS).filter((g) => g.dir).map((g) => DIRS[g.dir][0].map((v) => v * (HQ_GAP - 2.8) / HQ_GAP));
    const hq = world.addHQ(AGENT.hq, T.town ? T.town.hqR : HQ_R, T.town ? [] : spokes, T.town ? [] : PONDS, !!T.town);
    actors.hq = new AgentActor(world, 'hq', hq);
    actors.hq.root.scale.setScalar(2);
    actors.hq.onClick = () => openBot(GROUPS.hq.bots[0]);
    return;
  }
  const D = world.addDistrict(id, AGENT[id], placeDistrict(id), GROUPS[id]?.dir ? DIRS[GROUPS[id].dir][1] : 0);
  if (GROUPS[id]?.dir) {
    const n = GROUPS[id].bots.length;
    D.reshape(Object.fromEntries(SLOT_PICK[n].map((slot, k) => [slot, SLOT_ZS[n][k]])), HQ_GAP, HQ_R);
  }
  actors[id] = new AgentActor(world, id);
  if (GROUPS[id]?.dir) actors[id].root.visible = false; // kdong: 구역 반장 없음, 소포는 본부로
  actors[id].onClick = () => openBot(GROUPS[id]?.bots?.[0]);
  actors[id].nameEl.tabIndex = 0;
  actors[id].nameEl.setAttribute('role', 'button');
  actors[id].nameEl.setAttribute('aria-label', `보기 ${AGENT[id].name} 현재 작업과 지시`);
  actors[id].nameEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBot(GROUPS[id]?.bots?.[0]); }
  });
}
const toWorld = (v, D) => { D.group.updateMatrixWorld(true); return D.group.localToWorld(v.clone()); }; // kdong: 회전 반영
const factoryPos = (D, i) => D.factories[i].group.getWorldPosition(new THREE.Vector3());

// 按左右패널留出的空间取景，不수정变相机控制和场景坐标。
// kdong: 패널을 열고 닫을 때 지도가 옆으로 밀리지 않게 — 화면 중심 보정을 하지 않는다
function frame() { camera.clearViewOffset(); }

// ---------- HUD ----------
let snap = null;
let didHome = false;
let replay = null;
let tour = null;
let tween = null;

const hud = new Hud({
  onAction,
  onLayout: () => { frame(); kick(); },
  onSelectSession: () => {},
  onFilter: (f) => {
    document.body.classList.toggle('filtered', !!f);
    const D = world.districts[f?.agent];
    if (D) flyTo(toWorld(D.plaza.agentPos, D), 34);
    else if (f?.project) {
      const P = Object.values(world.districts).find((d) => d.slots.includes(f.project));
      if (P) flyTo(factoryPos(P, P.slots.indexOf(f.project)), 34);
    }
  },
});
function openCenterPanel() {
  document.getElementById('audio-panel').hidden = true;
  onAction('showDetail');
  stopTour();
  hud.closeDrawer();
}
const inspector = new Inspector({
  onOpen: () => { collaboration.close(); openCenterPanel(); },
  onCollaborate: (sid) => collaboration.open(sid, document.querySelector('[data-act="collaborate"]')),
});
const collaboration = new CollaborationPanel({
  onOpen: () => { inspector.close(); openCenterPanel(); },
  onResult: (sid) => {
    const session = snap?.sessions.find((s) => s.id === sid);
    if (session) inspector.openWorkshop(session.agent, session.project, sid);
  },
});
const panels = new PanelControls({ onLayout: () => { frame(); kick(); } });
prefs.showSleep = true; // kdong: 쉬는 봇도 늘 보이게
hud.showSleep = prefs.showSleep;
document.getElementById('show-sleep').checked = prefs.showSleep;

labels.domElement.addEventListener('click', (e) => {
  const lod = world.districts[e.target.closest('.lod-pill')?.dataset.agent];
  if (lod) return flyTo(lod.group.position, 75);
  const pill = e.target.closest('.factory-pill');
  const name = world.districts[pill?.dataset.agent]?.slots[pill.dataset.slot];
  if (pill) openBot(name);
});
labels.domElement.addEventListener('keydown', (e) => {
  const pill = e.target.closest('.factory-pill');
  if (pill && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openBot(world.districts[pill.dataset.agent]?.slots[pill.dataset.slot]);
  }
});

// ---------- 실시간数据 ----------
let prev = new Map();
let first = true;

function notifySession(message) {
  const epoch = modeEpoch, run = currentRun;
  return alerts.send(message, { toast: (m) => hud.toast(m), open: (sid, target) => {
    const proj = snap?.sessions.find((x) => x.id === sid)?.project; // kdong: 알림 누르면 그 봇 채팅
    if (proj && BOT_NAME[proj]) chat.open(proj);
    else if (epoch === modeEpoch && run === currentRun) hud.openDetail(sid, target);
    else hud.toast({ kind: 'info', title: '이 알림은 만료됨', body: '데이터 모드나 데모 턴이 바뀜, 현재 기록 확인.' });
  } });
}

// kdong: 알림은 '어느 봇이 뭐라고 답했는지' 보이게 — 제목은 봇 이름, 본문은 답 첫머리(없으면 내가 시킨 말)
async function notifyCompletion(session, at, reason) {
  const abnormal = reason && reason !== 'done';
  const who = BOT_NAME[session.project] || AGENT[session.agent]?.name || session.agent;
  const ask = String(session.lastPrompt || '').replace(/^\[KDONG Town 지시\]\s*/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  let reply = '';
  if (!abnormal && !DEMO_ONLY) try { const r = await (await fetch(`/api/session/${encodeURIComponent(session.id)}/messages?limit=4`)).json(); reply = [...(r.messages || [])].reverse().find((m) => m.role === 'assistant' && (m.text || '').trim())?.text || ''; } catch {}
  const body = abnormal ? (ask ? `시킨 일: ${ask}` : '확인이 필요해요') : plainText(reply) || (ask ? `시킨 일: ${ask}` : '답이 왔어요');
  const sent = notifySession({ kind: abnormal ? 'error' : 'done', title: `${who}${reason === 'interrupted' ? ' · 중단됨' : abnormal ? ' · 비정상 종료' : ''}`,
    body: body.length > 140 ? `${body.slice(0, 139)}…` : body, sid: session.id, at, dedupeKey: `turnEnd:${at}` });
  if (sent && !abnormal) actors[session.agent]?.celebrate();
}

// kdong: 첫 상태를 그리고 두 프레임 뒤 가림막을 걷는다(늦어도 12초)
let splashDone = false;
function hideSplash() {
  if (splashDone) return; splashDone = true;
  const el = document.getElementById('splash');
  if (!el) return;
  // 원식이 등장·손 인사(약 1.6초)는 보이게 최소 1.8초는 띄운다
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 500); })), Math.max(0, 1800 - performance.now()));
}
setTimeout(hideSplash, 12000);
function onState(s) {
  queueMicrotask(hideSplash);
  const newDemoRun = s.mode === 'demo' && currentRun !== s.demo.run;
  if (newDemoRun) {
    inspector.close();
    collaboration.close();
    currentRun = s.demo.run;
    hud.resetView();
    parcels.clear(); parcels.seeded = false;
    prev = new Map(); first = true;
    alerts.cooldown = new AlertCooldown();
  }
  snap = s;
  inspector.setState(s);
  collaboration.setState(s);
  hud.setDemo(s.demo || null, modeBusy);
  setAgents(s.agents);
  setSeenMap(s.seen); // kdong: 서버 읽음 기록(기기 공용)으로 안 읽음 점 맞춤
  // 被제거的 agent：街区、角色、소포월起收走
  const live = new Set([...(s.agents || []).map((a) => a.id), ...s.sessions.map((x) => x.agent)]);
  for (const id of Object.keys(world.districts)) {
    if (live.has(id)) continue;
    for (const [k, p] of parcels.items) if (p.agent === id) parcels.release(k);
    world.removeDistrict(id);
    delete actors[id];
    if (!demoMode) { delete spots[id]; saveSpots(); }
  }
  for (const a of s.agents || []) ensureAgent(a.id);
  for (const x of s.sessions) ensureAgent(x.agent);
  if (!didHome && Object.keys(world.districts).length) { didHome = true; home(true); } // kdong: 처음 열면 전경
  hud.setState(s);

  parcels.activeAgents.clear();
  for (const [a, D] of Object.entries(world.districts)) {
    // 프로젝트 → 车间：该 agent 최근활성的 7 개프로젝트各占월개车间，已有的保持원래位
    const byProject = new Map();
    for (const x of s.sessions) {
      if (x.agent !== a || (x.status === 'sleep' && !prefs.showSleep)) continue;
      const g = byProject.get(x.project) || byProject.set(x.project, []).get(x.project);
      g.push(x);
    }
    // kdong: 우리 구역은 봇마다 고정 작업장. 세션이 없어도 '잠듦' 건물로 남는다
    const fixed = GROUPS[a]?.dir && GROUPS[a].bots;
    if (fixed) {
      const pick = T.town ? fixed.map((_, i) => i) : SLOT_PICK[fixed.length] || fixed.map((_, i) => i);
      D.activeSlots.clear();
      for (let i = 0; i < D.slots.length; i++) {
        const k = pick.indexOf(i), proj = fixed[k];
        if (k < 0) { D.slots[i] = null; D.hideSlot(i); continue; }
        D.slots[i] = proj;
        const list = byProject.get(proj) || [];
        const st = list.reduce((m, x) => (RANK[x.status] < RANK[m] ? x.status : m), 'sleep');
        const active = list.some((x) => ['working', 'waiting', 'stalled'].includes(x.status));
        if (active) D.activeSlots.add(i);
        const cur = list.find((x) => x.status === 'working')?.current;
        D.setFactory(i, { name: BOT_NAME[proj] || proj, count: list.length, status: st, statusColor: STATUS[st].color, active, doing: cur ? workVerb(cur.tool) : '생각하는 중', title: `${BOT_NAME[proj] || proj} · ${STATUS[st].text}${cur ? ` · ${cur.label || cur.tool}` : ''}` });
        D.factories[i].el.tabIndex = 0;
        D.factories[i].el.setAttribute('role', 'button');
      }
      const list = s.sessions.filter((x) => x.agent === a);
      actors[a].setSessions(list);
      if (list.some((x) => ['working', 'waiting', 'stalled'].includes(x.status))) parcels.activeAgents.add(a);
      D.setLod(STATUS[actors[a].state].color, actors[a].summary);
      continue;
    }
    const top = [...byProject.entries()]
      .map(([p, list]) => [p, list, Math.max(...list.map((x) => x.lastActivity)), Math.min(...list.map((x) => RANK[x.status]))])
      .sort((a, b) => a[3] - b[3] || b[2] - a[2])
      .slice(0, SLOT_Z.length);
    const keep = new Set(top.map((x) => x[0]));
    const slots = D.slots;
    for (let i = 0; i < slots.length; i++) if (slots[i] && !keep.has(slots[i]) && !replay) slots[i] = null;
    for (const [p] of top) D.slotOf(p);
    D.activeSlots.clear();
    for (let i = 0; i < slots.length; i++) {
      const list = byProject.get(slots[i]);
      if (!list) {
        D.setFactory(i, null);
        D.factories[i].el.tabIndex = -1;
        D.factories[i].el.setAttribute('aria-label', '빈 작업장, 프로젝트 대화 없음');
        continue;
      }
      const st = list.reduce((a, x) => (RANK[x.status] < RANK[a] ? x.status : a), 'sleep');
      const active = list.some((x) => ['working', 'waiting', 'stalled'].includes(x.status));
      if (active) D.activeSlots.add(i);
      D.setFactory(i, {
        name: slots[i],
        count: list.length,
        status: st,
        statusColor: STATUS[st].color,
        active,
        title: `${slots[i]} · ${list.length} 개 세션 · ${STATUS[st].text}`,
      });
      D.factories[i].el.tabIndex = 0;
      D.factories[i].el.setAttribute('role', 'button');
      D.factories[i].el.setAttribute('aria-label', `보기 ${slots[i]} 지난 대화`);
    }
    const list = s.sessions.filter((x) => x.agent === a);
    actors[a].setSessions(list);
    if (list.some((x) => ['working', 'waiting', 'stalled'].includes(x.status))) parcels.activeAgents.add(a);
    D.setLod(STATUS[actors[a].state].color, actors[a].summary);
  }
  if (actors.hq) { // kdong: 본부 상태
    const hl = s.sessions.filter((x) => x.agent === 'hq');
    actors.hq.setSessions(hl);
    world.hq.el.querySelector('span').textContent = STATUS[actors.hq.state]?.text || '지휘';
    world.hq.working = actors.hq.state === 'working';
  }
  npcs.sync(s.sessions);
  chat?.setState(s);
  if (!replay) parcels.reconcile(s.sessions);
  alerts.badge(s.sessions.filter((x) => x.status === 'waiting' && !x.guess).length);
  if (newDemoRun && s.demo.sid) {
    hud.openDetail(s.demo.sid);
    const district = world.districts.demo;
    if (district) flyTo(toWorld(district.plaza.agentPos, district), 60);
  }
  kick();

  // 状态变化提醒（首개快照只记基线）
  const next = new Map(s.sessions.map((x) => [x.id, { status: x.status, guess: x.guess, lastTurnEndAt: x.lastTurnEndAt }]));
  if (!first) {
    for (const x of s.sessions) {
      const was = prev.get(x.id);
      if (completedTurn(x, was)) notifyCompletion(x, x.lastTurnEndAt, x.lastTurnEndReason);
      if (was?.status === x.status && (x.status !== 'waiting' || was.guess === x.guess)) continue;
      const name = displayTitle(x);
      const who = BOT_NAME[x.project] || AGENT[x.agent]?.name || x.agent;
      if (x.status === 'waiting') {
        const info = stateInfo(x);
        notifySession({ kind: 'wait', title: `${who} · ${x.guess ? '대기 추정' : '대기 확인됨'}`, body: `${name} · ${x.reason || info.text} · ${info.advice}`, sid: x.id, guess: x.guess });
      } else if (x.status === 'stalled') {
        notifySession({ kind: 'stalled', title: '장시간 활동 없음', body: `${name} · 실행 로그 점검 권장, 반드시 오류는 아님`, sid: x.id });
      }
    }
  }
  prev = next;
  first = false;
}

function onEvent(ev) {
  hud.pushEvent(ev);
  if (!first && ev.kind === 'turnEnd') {
    const session = snap?.sessions.find((s) => s.id === ev.sid) || { id: ev.sid, agent: ev.agent, title: ev.project };
    notifyCompletion(session, ev.ts, ev.reason);
  }
  if (ev.kind === 'toolEnd' && ev.isError) notifySession({ kind: 'error', title: ev.tool === 'error' ? '실행 오류 있음' : '도구 오류 있음', body: `${ev.errorText || ev.label || ev.tool} · 클릭해 해당 기록으로 이동`, sid: ev.sid, target: { seq: ev.seq, ts: ev.ts, toolId: ev.toolId } });
  if (!replay) parcels.onEvent(ev);
  kick();
}

async function switchMode(toDemo, action = 'start') {
  if (modeBusy) return;
  toDemo ||= DEMO_ONLY; // kdong: 공개 데모는 데모에서 못 나간다
  modeBusy = true;
  hud.setDemo(snap?.demo || null, true);
  try {
    const initial = toDemo && !DEMO_ONLY ? await postJSON('/api/demo', { action }) : await getJSON('/api/state', { demo: toDemo });
    stream?.close();
    inspector.close();
    collaboration.close();
    stopReplay(); stopTour();
    parcels.clear(); parcels.seeded = false;
    setApiMode(toDemo);
    demoMode = toDemo; currentRun = 0;
    const epoch = ++modeEpoch;
    prev = new Map(); first = true;
    hud.resetView();
    alerts.cooldown = new AlertCooldown();
    const url = new URL(location.href);
    if (toDemo && !DEMO_ONLY) url.searchParams.set('demo', '1'); else url.searchParams.delete('demo'); // kdong: 공개 데모는 주소를 안 바꾼다(분석에 페이지뷰가 두 번 찍힘)
    history.replaceState(null, '', url);
    onState(initial);
    if (!toDemo) home();
    hud.setSchedule([]);
    loadSchedule();
    stream = connect({
      onState: (s) => { if (epoch === modeEpoch) onState(s); },
      onEvent: (e) => { if (epoch === modeEpoch) { onEvent(e); chat?.onEvent(e); } },
      onCommand: (c) => chat?.onCommand(c),
      onStatus: (ok) => { if (epoch === modeEpoch) hud.setLive(ok); },
      onCollaboration: () => collaboration.refresh(),
    });
  } finally { modeBusy = false; hud.setDemo(snap?.demo || null); }
}
parcels.onShip = (agent) => { alerts.play('pop'); actors[agent]?.hop(); };

// ---------- 날씨与낮/밤 ----------
let weather = null;
async function loadWeather() {
  try { weather = await getJSON('/api/weather'); } catch { weather = null; }
  applyEnv();
}
function applyEnv() {
  const now = Date.now();
  const mins = localParts(now).minutes;
  const toMin = (ts) => localParts(ts).minutes;
  // 날씨城市和本机同월时区时才用它的일出일落，否则按本机时间 6:30 / 18:00 算낮/밤
  const sameZone = weather?.ok && weather.sunrise && weather.utcOffset === -new Date().getTimezoneOffset() * 60;
  const rise = sameZone ? toMin(weather.sunrise) : 390;
  const set = sameZone ? toMin(weather.sunset) : 1080;
  // 일出전후、일落전후各 20 분平滑过渡
  let night = 1 - smooth(rise - 20, rise + 20, mins) * (1 - smooth(set - 20, set + 20, mins));
  let day = clamp((mins - rise) / Math.max(1, set - rise));
  if (prefs.time === 'day') { night = 0; day = 0.45; }
  if (prefs.time === 'night') night = 1;
  const kind = prefs.weather === 'auto' ? weather?.kind || 'partly' : prefs.weather;
  world.setEnv({ night, day, kind });
  if (XMAS && T.town) world.target.snow = Math.max(world.target.snow, 0.7); // kdong: 크리스마스 철엔 늘 눈이 조금씩
  document.body.classList.toggle('night', night > 0.5);
  hud.setWeather(weather, prefs.weather === 'auto' ? null : WEATHER_NAME[prefs.weather]);
  hud.setToggle('weather', prefs.weather !== 'auto', prefs.weather === 'auto' ? '날씨: 실황' : `날씨: ${WEATHER_NAME[prefs.weather]}`);
  hud.setToggle('time', prefs.time !== 'auto', TIME_NAME[prefs.time]);
  kick();
}
loadWeather();
setInterval(loadWeather, 10 * 60e3);
setInterval(applyEnv, 60e3);

async function loadSchedule() {
  try { hud.setSchedule(await getJSON('/api/schedule')); } catch { hud.setSchedule([]); }
}
loadSchedule();
setInterval(loadSchedule, 60e3);

// ---------- 相机动作 ----------
// kdong: 3D 에서 건물·본부를 누르면 옛 중앙 패널 대신 그 봇 지휘 창(채팅)을 연다 — 디자인 하나로
// kdong: 공개 데모에만 분석 태그가 붙는다(Dockerfile.demo GTM_ID). 없으면 아무 일 안 함
const track = (name, params) => { try { window.gtag?.('event', name, params); } catch {} };
function openBot(project) { if (project) { inspector.close(); chat.open(project); track('open_bot', { bot: project }); } }
function flyTo(pos, dist, dur = 1.1) {
  const off = camera.position.clone().sub(controls.target).setLength(dist ?? camera.position.distanceTo(controls.target));
  const to = new THREE.Vector3(pos.x, 0, pos.z);
  tweenTo(to.clone().add(off), to, dur);
}
function tweenTo(pos, tgt, dur = 1) {
  tween = { t: 0, dur, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt };
  kick();
}
function orbit(deg) {
  const off = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
  tweenTo(controls.target.clone().add(off), controls.target.clone(), 0.7);
}
function zoom(f) {
  const off = camera.position.clone().sub(controls.target);
  off.setLength(clamp(off.length() * f, controls.minDistance, controls.maxDistance));
  tweenTo(controls.target.clone().add(off), controls.target.clone(), 0.5);
}
// 全景：把所有街区框进画面
function home(instant = false) {
  const ps = T.town ? [[-1, -1], [1, 1]].map(([a, b]) => new THREE.Vector3(a * T.town.tw * 0.32, 0, b * T.town.tw * 0.32)) : Object.values(world.districts).map((d) => d.group.position);
  if (!ps.length) ps.push(new THREE.Vector3());
  const box = new THREE.Box3().setFromPoints(ps);
  const c = box.getCenter(new THREE.Vector3());
  const span = Math.max(box.max.x - box.min.x + DISTRICT.w, (box.max.z - box.min.z + DISTRICT.d) * 1.4);
  const off = new THREE.Vector3(...CAMERA_HOME.pos).sub(new THREE.Vector3(...CAMERA_HOME.target));
  const tall = camera.aspect < 1; // kdong: 세로 화면은 본부를 가운데로(가로 화면용 왼쪽 치우침 빼기)
  // kdong: 세로·좁은 화면이면 더 멀리서 잡아 마을이 잘리지 않게
  off.setLength(Math.min(controls.maxDistance, Math.max(off.length(), off.length() * span / DISTRICT.w) * narrow() ** 0.85)); // kdong: 폰은 양 끝이 살짝 잘려도 가까이(핀치로 더 멀리 볼 수 있음)
  const tgt = tall ? c : c.add(new THREE.Vector3(...CAMERA_HOME.target));
  if (instant) { camera.position.copy(tgt.clone().add(off)); controls.target.copy(tgt); controls.update(); kick(); return; }
  tweenTo(tgt.clone().add(off), tgt);
}

// 둘러보기：逐개街区看 全景 → 在用的车间 → 중계소 → agent 广场
function tourStops() {
  const stops = [];
  for (const D of Object.values(world.districts)) {
    const o = D.group.position;
    stops.push({ pos: [o.x + CAMERA_HOME.pos[0], CAMERA_HOME.pos[1], o.z + CAMERA_HOME.pos[2]], tgt: [o.x + CAMERA_HOME.target[0], 0, o.z + CAMERA_HOME.target[2]] });
    D.slots.forEach((name, i) => {
      if (!name) return;
      const p = factoryPos(D, i);
      stops.push({ pos: [p.x + 16, 14, p.z + 18], tgt: [p.x + 2, 2, p.z] });
    });
    stops.push({ pos: [o.x - 2 + 14, 16, o.z + 18], tgt: [o.x - 2, 1, o.z] });
    const p = toWorld(D.plaza.agentPos, D);
    stops.push({ pos: [p.x + 12, 11, p.z + 16], tgt: [p.x, 2.4, p.z] });
  }
  return stops;
}
function startTour() {
  const stops = tourStops();
  tour = { i: 0, stops, timer: null };
  const go = () => {
    if (!tour) return;
    const s = tour.stops[tour.i % tour.stops.length];
    tweenTo(new THREE.Vector3(...s.pos), new THREE.Vector3(...s.tgt), 2.2);
    tour.i++;
    tour.timer = setTimeout(go, 6000);
  };
  go();
  hud.setToggle('tour', true);
}
function stopTour() {
  if (!tour) return;
  clearTimeout(tour.timer);
  tour = null;
  hud.setToggle('tour', false);
}
controls.addEventListener('start', () => { stopTour(); tween = null; });

// 어항模式：隐藏所有패널，缓慢自转，适合挂在副屏
function setTank(on) {
  if (on) collaboration.close();
  document.body.classList.toggle('tank', on);
  controls.autoRotate = on;
  controls.autoRotateSpeed = 0.4;
  document.getElementById('tank-hint').classList.toggle('show', on);
  if (on) setTimeout(() => document.getElementById('tank-hint').classList.remove('show'), 3000);
  hud.setToggle('tank', on);
  frame();
  if (on) home();
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (document.body.classList.contains('tank')) setTank(false); else hud.closeDrawer(); }
});
renderer.domElement.addEventListener('dblclick', () => { if (document.body.classList.contains('tank')) setTank(false); });

// ---------- 최근 1시간 다시 보기 ----------
async function startReplay(speed = 30) {
  let events;
  try { events = await getJSON(`/api/events?since=${Date.now() - 3600e3}`); } catch { events = []; }
  events = events.filter((e) => e.kind === 'toolStart' || e.kind === 'toolEnd' || e.kind === 'turnEnd' || e.kind === 'sessionEnd');
  if (!events.length) { hud.toast({ kind: 'info', title: '다시 볼 이벤트 없음', body: '최근 1시간 동안 agent가 도구를 호출하지 않음' }); return; }
  stopTour();
  parcels.clear();
  const t0 = events[0].ts, t1 = events[events.length - 1].ts;
  replay = { events, i: 0, clock: t0, t0, t1: Math.max(t1, t0 + 1), speed };
  parcels.timeScale = Math.min(6, speed / 10);
  panels.set('replay', false);
  hud.setToggle('replay', true);
  kick();
}
function stopReplay() {
  if (!replay) return;
  replay = null;
  parcels.clear();
  parcels.timeScale = 1;
  parcels.seeded = false;
  hud.replayBar(null);
  hud.setToggle('replay', false);
  if (snap) parcels.reconcile(snap.sessions);
}
function stepReplay(dt) {
  if (!replay) return;
  replay.clock += dt * 1000 * replay.speed;
  while (replay.i < replay.events.length && replay.events[replay.i].ts <= replay.clock) parcels.onEvent(replay.events[replay.i++]);
  hud.replayBar({ clock: replay.clock, progress: clamp((replay.clock - replay.t0) / (replay.t1 - replay.t0)), speed: replay.speed });
  if (replay.i >= replay.events.length && replay.clock > replay.t1 + 8000) stopReplay();
}
document.getElementById('replay').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !replay) return;
  if (b.id === 'replay-stop') stopReplay();
  else if (b.dataset.speed) { replay.speed = +b.dataset.speed; parcels.timeScale = Math.min(6, replay.speed / 10); }
});

// ---------- 도구 바 ----------
async function onAction(act, value) {
  if (act === 'demo') {
    try { await switchMode(value !== 'exit'); }
    catch (e) { hud.toast({ kind: 'error', title: '전환 실패', body: `${e.message}, 로컬 서비스 확인 후 재시도하세요.` }); }
    return;
  }
  switch (act) {
    case 'collaborate':
      if (collaboration.root.hidden) collaboration.open(hud.sid);
      else collaboration.close();
      break;
    case 'showDetail': prefs.panel = true; if (document.body.classList.contains('tank')) setTank(false); break;
    case 'command': openCommand(); break;
    case 'home': stopTour(); home(); break;
    case 'rotL': orbit(-45); break;
    case 'rotR': orbit(45); break;
    case 'zoomIn': zoom(0.8); break;
    case 'zoomOut': zoom(1.25); break;
    case 'labels': prefs.labels = !prefs.labels; break;
    case 'tour': tour ? stopTour() : startTour(); break;
    case 'tank': setTank(!document.body.classList.contains('tank')); break;
    case 'weather': prefs.weather = WEATHERS[(WEATHERS.indexOf(prefs.weather) + 1) % WEATHERS.length]; applyEnv(); break;
    case 'time': prefs.time = TIMES[(TIMES.indexOf(prefs.time) + 1) % TIMES.length]; applyEnv(); break;
    case 'sound':
      prefs.sound = !prefs.sound;
      townAudio.configure(prefs);
      if (prefs.sound) { await alerts.unlock(); townAudio.play('done'); }
      break;
    case 'music':
      prefs.music = !prefs.music;
      townAudio.configure(prefs);
      if (prefs.music) await townAudio.unlock();
      break;
    case 'audio': {
      const panel = document.getElementById('audio-panel');
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { inspector.close(); collaboration.close(); panels.set('audio-panel', false); }
      break;
    }
    case 'notify':
      prefs.notify = !prefs.notify && (await alerts.requestNotify());
      if (!prefs.notify && typeof Notification !== 'undefined' && Notification.permission === 'denied') hud.toast({ kind: 'info', title: '브라우저가 알림을 차단함', body: '주소창 왼쪽 사이트 설정에서 알림 허용' });
      break;
    case 'replay': replay ? stopReplay() : startReplay(); break;
    case 'panel': prefs.panel = !(prefs.panel ?? true); break;
    case 'quality': prefs.hq = !prefs.hq; pr = MAX_PR(); renderer.setPixelRatio(pr); break;
    case 'showSleep': prefs.showSleep = value; if (snap) onState(snap); break;
  }
  syncPrefs();
}
function syncPrefs() {
  alerts.sound = prefs.sound;
  alerts.notify = true; // kdong: 브라우저 알림은 늘 켬(도구 바에서 뺌)
  townAudio.configure(prefs);
  document.body.classList.toggle('nolabels', !prefs.labels);
  document.body.classList.toggle('nopanel', prefs.panel === false);
  hud.setToggle('labels', prefs.labels);
  hud.setToggle('notify', prefs.notify);
  hud.setToggle('panel', prefs.panel !== false);
  hud.setToggle('quality', prefs.hq, prefs.hq ? '화질: 높음' : '화질: 절전');
  frame();
  savePrefs(prefs);
  kick();
}
function updateAudioUI() {
  const locked = townAudio.ctx?.state !== 'running';
  hud.setToggle('music', prefs.music, `음악: ${townAudio.musicState}`);
  hud.setToggle('sound', prefs.sound, `알림음: ${!prefs.sound ? '끄기' : townAudio.unavailable ? '사용 불가' : locked ? '클릭 대기' : '켜기'}`);
  hud.setToggle('audio', !document.getElementById('audio-panel').hidden);
  for (const key of ['music', 'sound']) {
    document.getElementById(`${key}-enabled`).checked = !!prefs[key];
    const value = Math.round(townAudio.settings[`${key}Volume`] * 100);
    document.getElementById(`${key}-volume`).value = value;
    document.getElementById(`${key}-volume-value`).textContent = `${value}%`;
  }
  document.getElementById('audio-status').textContent = townAudio.unavailable ? '브라우저가 오디오를 켤 수 없음, 음악이나 미리듣기를 다시 클릭하세요.'
    : (prefs.music || prefs.sound) && locked ? '페이지 아무 곳이나 클릭하면 저장된 사운드 설정 복원.'
    : prefs.sound || prefs.music ? `배경음악: ${townAudio.musicState}; 정상 완료 시 알림음, 중단과 이상은 다른 알림 사용.` : '음악과 알림음은 따로 켤 수 있으며 미리듣기는 스위치를 바꾸지 않음.';
}
townAudio.onChange = updateAudioUI;
townAudio.setHidden(document.hidden);
for (const key of ['music', 'sound']) {
  document.getElementById(`${key}-enabled`).addEventListener('change', () => onAction(key));
  document.getElementById(`${key}-volume`).addEventListener('input', (event) => {
    prefs[`${key}Volume`] = Number(event.target.value) / 100;
    syncPrefs();
  });
}
document.getElementById('audio-close').addEventListener('click', () => { document.getElementById('audio-panel').hidden = true; updateAudioUI(); });
document.getElementById('sound-preview').addEventListener('click', async () => {
  if (await townAudio.unlock()) {
    const played = townAudio.play('done', { preview: true });
    document.getElementById('audio-status').textContent = played ? '완료 알림음 미리듣는 중.' : townAudio.settings.soundVolume === 0 ? '알림음 음량이 0이므로 높인 뒤 미리듣기 하세요.' : '잠시 후 다시 미리듣기 하세요.';
  }
});
document.addEventListener('visibilitychange', () => townAudio.setHidden(document.hidden));
// kdong 12-15: 새 버전 자동 반영 — 홈 화면 앱은 며칠씩 안 닫혀서 옛 화면이 남았다.
// 앱으로 돌아올 때 바뀌었으면 바로 새로고침, 보고 있는 중엔 위에 '새 버전' 버튼(쓰던 글이 날아가지 않게)
{
  let v0 = '';
  const check = async () => {
    try {
      const { v } = await (await fetch('/api/version', { cache: 'no-store' })).json();
      if (!v0) { v0 = v; return; }
      if (v === v0) return;
      const typing = [...document.querySelectorAll('textarea')].some((t) => t.value.trim()); // 쓰던 글이 있으면 자동으로는 안 한다
      if (!typing && (document.hidden || check.back)) return location.reload();
      if (document.getElementById('new-ver')) return;
      const b = document.createElement('button'); b.id = 'new-ver'; b.textContent = '새 버전이 있어요 · 눌러서 새로고침'; b.onclick = () => location.reload();
      document.body.appendChild(b);
    } catch {}
  };
  check();
  setInterval(() => { check.back = false; check(); }, 180e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { check.back = true; check(); } });
}
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { document.getElementById('audio-panel').hidden = true; updateAudioUI(); } });
syncPrefs();
const unlockAudio = () => { if ((prefs.sound || prefs.music) && townAudio.ctx?.state !== 'running') townAudio.unlock(); };
addEventListener('pointerdown', unlockAudio, { passive: true });
// kdong: 알림 허용을 아직 안 물었으면 첫 클릭 때 묻는다(브라우저가 클릭 없이 묻는 걸 막음)
addEventListener('click', () => { if (!DEMO_ONLY && 'Notification' in window && Notification.permission === 'default' && !('PushManager' in window && /iPhone|iPad/.test(navigator.userAgent))) alerts.requestNotify().then(setupPush); }, { once: true });
// kdong: 아이폰은 '버튼을 눌러서' 물어야만 허용 창이 뜬다 → 아직 안 물었으면 위에 '켜기' 버튼을 띄운다
{
  const ask = document.getElementById('push-ask');
  if (!DEMO_ONLY && 'Notification' in window && 'PushManager' in window && Notification.permission === 'default' && sessionStorage.getItem('kdong:pushLater') !== '1') ask.hidden = false;
  document.getElementById('push-on').onclick = async () => { ask.hidden = true; const ok = await alerts.requestNotify(); if (ok) setupPush(); else hud.toast({ kind: 'info', title: '알림이 허용되지 않았어요', body: '설정 → 알림 → Town 에서 켤 수 있어요' }); };
  document.getElementById('push-later').onclick = () => { ask.hidden = true; try { sessionStorage.setItem('kdong:pushLater', '1'); } catch {} };
}
// kdong: 폰 푸시 — 서비스 워커 등록 후, 알림이 허용돼 있으면 구독을 서버에 알린다(Town 을 닫아도 알림이 오게)
// 기기마다 고정 id — 같은 기기가 새 구독을 받으면 옛 구독을 서버가 지워서 알림이 두 번 오지 않게
const deviceId = () => { try { let d = localStorage.getItem('kdong:device'); if (!d) localStorage.setItem('kdong:device', (d = crypto.randomUUID())); return d; } catch { return ''; } };
async function setupPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    reg.update().catch(() => {}); // kdong: 알림 처리 코드가 바뀌면 바로 새 버전으로
    if (Notification.permission !== 'granted') return;
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { key } = await (await fetch('/api/push/key')).json();
      if (!key) return;
      const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (key.length % 4)) % 4));
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
    }
    await fetch('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...sub.toJSON(), device: deviceId() }) });
    try { localStorage.setItem('kdong:pushOn', '1'); } catch {} // 이 기기는 푸시로 받으니 화면 알림은 끈다(겹쳐서 2~3개 왔다)
  } catch (e) { console.warn('push', e); }
}
if (DEMO_ONLY) document.body.classList.add('demo-only'); // kdong: 공개 데모 — 푸시·사용 한도 없음, 관리 버튼 숨김
else { setupPush(); startUsage(); } // kdong: Claude 사용 한도
// 알림을 눌러 이미 열린 창으로 돌아오면 그 봇 채팅을 연다
// addEventListener 만으로는 메시지 수신이 시작되지 않아서(startMessages 필요) onmessage 로 받는다
const openFromPush = (d) => { const b = d?.kind === 'open' && new URL(d.url, location.href).searchParams.get('bot'); if (b) chat.open(b); };
if (navigator.serviceWorker) navigator.serviceWorker.onmessage = (e) => openFromPush(e.data);
try { new BroadcastChannel('town').onmessage = (e) => openFromPush(e.data); } catch {}
addEventListener('keydown', unlockAudio);

// ---------- 悬停与点击 ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;
let hoverAt = 0;
function pick(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects([...world.pickables, ...parcels.pickables()], true);
  for (const h of hits) {
    let o = h.object;
    if (!shown(o)) continue; // 射线不管可见性：跳过被 LOD 或裁剪藏起来的

    while (o && !o.userData.pick) o = o.parent;
    if (o) return o.userData.pick;
  }
  return null;
}
function shown(o) {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}
function describe(p) {
  if (!p || !snap) return null;
  const now = snap.now;
  if (p.kind === 'factory') {
    const name = world.districts[p.agent].slots[p.slot];
    if (!name) return '<b>빈 작업장</b><span>새 프로젝트가 시작되면 여기에 불이 켜짐</span>';
    const list = snap.sessions.filter((s) => s.agent === p.agent && s.project === name && (prefs.showSleep || s.status !== 'sleep'));
    return `<b>${esc(name)}</b>${list.slice(0, 5).map((s) => `<span style="color:${STATUS[s.status].color}">● </span><span>${esc(displayTitle(s))} · ${STATUS[s.status].text}</span>`).join('<br>')}<span>클릭해 지난 대화 보기</span>`;
  }
  if (p.kind === 'agent') {
    const list = snap.sessions.filter((s) => s.agent === p.agent && ['working', 'waiting', 'stalled'].includes(s.status));
    return `<b>${esc(AGENT[p.agent].name)}</b><span>${list.length ? list.map((s) => `${esc(displayTitle(s))}${s.current ? ` → ${esc(s.current.label || s.current.tool)}` : ''}`).join('<br>') : '실행 중인 세션 없음'}</span>`;
  }
  if (p.kind === 'parcel') {
    const s = snap.sessions.find((x) => x.id === p.sid);
    if (!s) return '<b>소포</b><span>종료된 세션에서 옴</span>';
    const c = s.current;
    return `<b>${esc(displayTitle(s))}</b><span>${esc(AGENT[s.agent]?.name || s.agent)} · ${esc(s.project)}${c ? `<br><i style="color:${CAT[c.cat]?.color}">■</i> ${esc(c.label || c.tool)} · ${fmtDur(now - c.since)}` : ''}<br>클릭해 상세 보기</span>`;
  }
  if (p.kind === 'hub') {
    const n = [...parcels.items.values()].filter((x) => x.agent === p.agent && ['belt1', 'hub', 'belt2'].includes(x.state)).length;
    return `<b>${esc(AGENT[p.agent].name)} · 중계소</b><span>컨베이어 위 ${n} 건 · 발송 완료 ${world.districts[p.agent].shipped} 위탁<br>클릭해 실시간 이벤트 보기</span>`;
  }
  if (p.kind === 'district' && world.districts[p.agent].lod.visible) return `<b>${esc(AGENT[p.agent].name)}</b><span>${esc(actors[p.agent]?.summary || '')}<br>클릭해 이동 · Shift+드래그로 위치 이동</span>`;
  return null;
}
// Shift+拖动街区：捕获阶段先拦下，不让地图控건켜기始平移
const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let drag = null;
function groundAt(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(floor, new THREE.Vector3());
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  return; // kdong: 구역 위치 고정(끌어 옮기기 끔)
  if (!e.shiftKey || e.button !== 0) return;
  const D = world.districts[pick(e.clientX, e.clientY)?.agent];
  const hit = D && groundAt(e.clientX, e.clientY);
  if (!hit) return;
  e.stopImmediatePropagation();
  renderer.domElement.setPointerCapture(e.pointerId);
  drag = { D, off: D.group.position.clone().sub(hit) };
  stopTour();
}, true);
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (drag) {
    const p = drag.D.group.position;
    spots[drag.D.agent] = [Math.round(p.x * 2) / 2, Math.round(p.z * 2) / 2];
    saveSpots();
    drag = null;
    return;
  }
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  down = null;
  const p = pick(e.clientX, e.clientY);
  if (!p) return;
  const name = p.kind === 'factory' && world.districts[p.agent].slots[p.slot];
  if (p.kind === 'factory') openBot(name);
  else if (p.kind === 'agent') openBot(p.agent === 'hq' ? GROUPS.hq.bots[0] : GROUPS[p.agent]?.bots?.[0]);
  else if (p.kind === 'parcel') hud.openDetail(p.sid);
  else if (p.kind === 'hub') hud.openTab('events');
  else if (p.kind === 'district' && world.districts[p.agent].lod.visible) flyTo(world.districts[p.agent].group.position, 75);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (drag) {
    const h = groundAt(e.clientX, e.clientY);
    // 跟着鼠标连续移动；会压到别的街区时停在원래地
    const to = h && [h.x + drag.off.x, h.z + drag.off.z];
    if (to && !overlaps(to, drag.D)) drag.D.moveTo(...to);
    return;
  }
  if (e.buttons || performance.now() - hoverAt < 60) return;
  hoverAt = performance.now();
  const html = describe(pick(e.clientX, e.clientY));
  renderer.domElement.style.cursor = html ? 'pointer' : '';
  hud.tip(html ? e.clientX : null, e.clientY, html);
});
renderer.domElement.addEventListener('pointerleave', () => hud.tip(null));

// ---------- 主循环 ----------
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  fitMax();
  frame();
  renderer.setSize(innerWidth, innerHeight);
  labels.setSize(innerWidth, innerHeight);
  kick();
  // kdong: 창 크기가 바뀌면 멈춘 뒤 전경을 다시 맞춘다
  clearTimeout(resizeRefit); resizeRefit = setTimeout(() => { if (!tour) home(); }, 300);
});
let resizeRefit;

// ---------- 미니맵 ----------
const map = document.getElementById('minimap');
const mctx = map.getContext('2d');
let mapView = null; // 世界坐标 → 미니맵像素的换算
function drawMinimap() {
  const ds = Object.values(world.districts);
  const W = map.clientWidth, H = map.clientHeight;
  if (!ds.length || !W) return;
  const dpr = Math.min(devicePixelRatio, 2);
  if (map.width !== W * dpr) { map.width = W * dpr; map.height = H * dpr; }
  // 镜头看到的地面范围：屏幕목角投到地面
  const view = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => groundAt(x, y) || null);
  const box = new THREE.Box3();
  for (const d of ds) box.expandByPoint(d.group.position);
  box.min.x -= DISTRICT.w / 2; box.max.x += DISTRICT.w / 2; box.min.z -= DISTRICT.d / 2; box.max.z += DISTRICT.d / 2;
  box.expandByPoint(controls.target);
  const k = Math.min((W - 12) / (box.max.x - box.min.x), (H - 12) / (box.max.z - box.min.z));
  const ox = W / 2 - ((box.min.x + box.max.x) / 2) * k, oz = H / 2 - ((box.min.z + box.max.z) / 2) * k;
  mapView = { k, ox, oz };
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mctx.clearRect(0, 0, W, H);
  const w = DISTRICT.w * k, h = DISTRICT.d * k;
  mctx.fillStyle = '#a9d08a'; // 大地是无限的，底色铺满
  mctx.fillRect(0, 0, W, H);
  for (const d of ds) {
    const p = d.group.position;
    const x = p.x * k + ox - w / 2, y = p.z * k + oz - h / 2;
    mctx.fillStyle = '#93c46e';
    mctx.fillRect(x, y, w, h);
    mctx.strokeStyle = 'rgba(255,255,255,0.7)'; mctx.lineWidth = 1;
    mctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    mctx.fillStyle = d.accent;
    mctx.beginPath(); mctx.arc(x + w * 0.72, y + h / 2, Math.max(3, h * 0.13), 0, Math.PI * 2); mctx.fill();
    mctx.fillStyle = STATUS[actors[d.agent]?.state]?.color || '#9aa0a6';
    mctx.beginPath(); mctx.arc(x + 7, y + 7, 3.5, 0, Math.PI * 2); mctx.fill();
    mctx.fillStyle = 'rgba(31,38,51,0.85)';
    mctx.font = '600 10px system-ui, sans-serif';
    mctx.fillText(AGENT[d.agent]?.name || d.agent, x + 13, y + 11, w - 16);
  }
  if (view.every(Boolean)) {
    mctx.save();
    mctx.beginPath(); mctx.rect(0, 0, W, H); mctx.clip();
    mctx.strokeStyle = 'rgba(31,38,51,0.75)'; mctx.lineWidth = 1.5;
    mctx.beginPath();
    view.forEach((v, i) => mctx[i ? 'lineTo' : 'moveTo'](v.x * k + ox, v.z * k + oz));
    mctx.closePath(); mctx.stroke();
    mctx.restore();
  }
  mctx.fillStyle = '#1f2633';
  mctx.beginPath(); mctx.arc(controls.target.x * k + ox, controls.target.z * k + oz, 2.5, 0, Math.PI * 2); mctx.fill();
}
map.addEventListener('click', (e) => {
  if (!mapView) return;
  const r = map.getBoundingClientRect();
  stopTour();
  flyTo({ x: (e.clientX - r.left - mapView.ox) / mapView.k, z: (e.clientY - r.top - mapView.oz) / mapView.k });
});

// 按需渲染：操作镜头时跟着屏幕刷新；有소포在路上、下비눈、角色在跳、둘러보기어항时 30 帧；
// 只剩烟、信标、角色干活的小动作、萤火虫时 12 帧；什么都不动就完全停下，等新数据、鼠标、날씨变化再唤醒
// 掉帧时先降像素比、富余时再升回来
const MAX_PR = () => Math.min(devicePixelRatio, prefs.hq ? 2 : 1);
let pr = MAX_PR(), lastInput = -1e9, lastDraw = 0, lastDrop = -1e9;
const perf = { n: 0, ms: 0 };
const lastCam = new THREE.Vector3(), lastTgt = new THREE.Vector3();
for (const type of ['pointerdown', 'pointermove', 'wheel']) renderer.domElement.addEventListener(type, () => { lastInput = performance.now(); kick(); }, { passive: true });
controls.addEventListener('change', kick);
function adapt(now) {
  if (now - lastDraw > 200) return; // 刚从후台切回来，不算
  perf.n++; perf.ms += now - lastDraw;
  if (perf.ms < 2000) return;
  const fps = (perf.n * 1000) / perf.ms;
  perf.n = perf.ms = 0;
  let next = pr;
  if (fps < 45 && pr > 1) { next = Math.max(1, pr - 0.25); lastDrop = now; }
  else if (fps > 58 && pr < MAX_PR() && now - lastDrop > 30e3) next = Math.min(MAX_PR(), pr + 0.25);
  if (next !== pr) { pr = next; renderer.setPixelRatio(pr); }
}

const clock = new THREE.Clock();
let lastMap = 0;
function kick() {
  if (raf) return;
  clearTimeout(timer); timer = 0;
  raf = requestAnimationFrame(loop);
}
function loop(now) {
  raf = 0;
  const hot = now - lastInput < 300 || tween || drag || !camera.position.equals(lastCam) || !controls.target.equals(lastTgt);
  if (hot) adapt(now);
  lastDraw = now;
  const dt = Math.min(0.1, clock.getDelta());
  const t = clock.elapsedTime;
  if (tween) {
    tween.t = Math.min(1, tween.t + dt / tween.dur);
    const k = smooth(0, 1, tween.t);
    camera.position.lerpVectors(tween.p0, tween.p1, k);
    controls.target.lerpVectors(tween.t0, tween.t1, k);
    if (tween.t >= 1) tween = null;
  }
  lastCam.copy(camera.position);
  lastTgt.copy(controls.target);
  controls.update(); // 阻尼还在滑动时会수정相机，下월帧 hot 仍为真
  stepReplay(dt);
  world.update(dt, t, camera, controls.target);
  for (const a of Object.values(actors)) if (shown(a.root)) a.update(dt, t, camera);
  parcels.update(dt, t);
  npcs.update(dt, t);
  animals?.update(dt, t);
  decor?.update(t);
  renderer.render(world.scene, camera);
  labels.render(world.scene, camera);
  if (now - lastMap > 250) { lastMap = now; drawMinimap(); }

  const tank = document.body.classList.contains('tank');
  const fast = tour || replay || tank || world.rain.visible || world.snow.visible || world.flash > 0 || parcels.moving() || npcs.moving() || Object.values(actors).some((a) => a.busy())
    || performance.now() < fxUntil || world.hq?.working || Object.values(world.districts).some((d) => d.factories.some((f) => f.status === 'working')); // kdong: 작업 효과는 부드럽게
  // 萤火虫只在别的东西需要重画时顺带动，夜里没动静也能完全停帧
  const ambient = !!animals || world.envMoving || Object.values(actors).some((a) => !a.calm())
    || Object.values(world.districts).some((d) => d.factories.some((f) => f.status === 'working' || f.status === 'waiting'));
  if (hot) kick();
  else if (fast) timer = setTimeout(kick, 33);
  else if (ambient) timer = setTimeout(kick, 50); // kdong: 동물이 늘 움직여서 초당 20번
  else timer = setTimeout(drawMinimap, 300); // 停下전把미니맵补成最终位置
}
setInterval(() => hud.setClock(Date.now()), 1000); // kdong: 초가 흐르게 매초
kick();
switchMode(new URL(location.href).searchParams.get('demo') === '1', 'ensure').then(() => { try { const t = localStorage.getItem('kdong:drawer'); if (t) hud.openTab(t); } catch {} }) /* kdong: 오른쪽 패널 복원 */.catch((e) => hud.toast({ kind: 'error', title: '연결 실패', body: e.message }));

// kdong: 폰처럼 좁은 화면은 처음 열 때도 전경을 다시 맞춘다

// ---------- kdong: 지휘 — 오른쪽 채팅 패널 ----------
chat = new Chat({ onSent: (project) => {
  const g = Object.keys(GROUPS).find((k) => GROUPS[k].bots.includes(project)), D = world.districts[g];
  if (D) npcs.dispatch(D, D.slots.indexOf(project));
} });
function openCommand(project) { project ? chat.open(project) : chat.toggle(); }
hud.onOpenBot = (bot) => chat.open(bot);
// 새로고침해도 채팅이 열려 있던 그대로(보던 봇 방까지)
try { const c = JSON.parse(localStorage.getItem('kdong:chat') || '{}'); if (c.open) chat.open(c.project, true); } catch {} // 새로고침 복원은 접힘 상태 유지
{ const b = new URL(location.href).searchParams.get('bot'); if (b) { chat.open(b); history.replaceState(null, '', '/'); } } // kdong: 푸시 알림으로 열면 그 봇

// kdong: 말줄임 툴팁은 tooltip.js 가 맡는다
