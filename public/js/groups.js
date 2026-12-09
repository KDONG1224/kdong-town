// kdong: 구역·봇 표 예시. 내 봇 구성은 이 파일을 local/groups.js 로 복사해 고친다(local/ 은 저장소에 안 올라감)
// 구역 키(hq·money·home·career·content)는 구워 둔 마을 모델(town.json wings)에 맞춘 이름이라 그대로 두고 name·bots 만 바꾼다. hq 첫 봇이 지휘(채팅 기본 방)
export const DEMO_ONLY = false;
export const GROUPS = {
  hq: { name: '본부', color: '#e07a5f', dir: null, bots: ['chief-bot'] },
  money: { name: '리서치', color: '#d9a531', dir: 'n', bots: ['research-bot', 'news-bot'] },
  home: { name: '개발', color: '#4f8a6a', dir: 'e', bots: ['review-bot', 'data-bot'] },
  career: { name: '운영', color: '#5b7fa6', dir: 's', bots: ['schedule-bot', 'doc-bot'] },
  content: { name: '크리에이티브', color: '#b56a7a', dir: 'w', bots: ['design-bot', 'translate-bot'] },
};
export const BOT_NAME = {
  'chief-bot': '지휘', 'research-bot': '리서치', 'news-bot': '뉴스요약', 'review-bot': '코드리뷰', 'data-bot': '데이터정리',
  'schedule-bot': '일정', 'doc-bot': '문서', 'design-bot': '디자인', 'translate-bot': '번역',
};
const OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([g, v]) => v.bots.map((b) => [b, g])));
export const groupOfProject = (p) => OF[p] || 'content';
