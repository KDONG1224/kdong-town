// kdong: 봇 프로젝트 → 구역. 내 봇 표가 local/groups.js(저장소 밖)에 있으면 그걸, 없으면 예시 표(public/js/groups.js)를 쓴다
import fs from 'node:fs';
const local = new URL('../local/groups.js', import.meta.url);
export const { GROUPS, BOT_NAME, groupOfProject } = await import(fs.existsSync(local) ? local.href : '../public/js/groups.js');
