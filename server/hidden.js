// kdong 12-19: 채팅 메시지 숨기기. 봇 대화 원본(jsonl)은 봇의 기억이라 건드리지 않고, 타운 화면에서만 뺀다.
// 숨긴 목록은 .hidden.json 에 — 폰·PC 어디서 봐도 같게.
import fs from 'node:fs';

const FILE = new URL('../.hidden.json', import.meta.url);
let keys = new Set();
try { keys = new Set(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch {}

export const hiddenList = () => [...keys];
export function setHidden(body) {
  const list = (Array.isArray(body.keys) ? body.keys : [body.key]).map(String).filter((k) => k && k.length < 200);
  if (!list.length) return { status: 400, error: 'key 필요' };
  for (const k of list) body.hide === false ? keys.delete(k) : keys.add(k);
  while (keys.size > 5000) keys.delete(keys.values().next().value); // ponytail: 오래된 것부터 버림, 원본 로그도 결국 밀려 나간다
  fs.writeFileSync(FILE, JSON.stringify([...keys]));
  return { status: 200, ok: true };
}
