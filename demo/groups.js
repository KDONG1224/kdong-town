// kdong: 공개 데모 이미지용 구역표(Dockerfile.demo 가 public/js/groups.js 를 이걸로 바꿔 넣는다). 가짜 봇만
// 구역 키(money·home·career·content)는 구워 둔 마을 모델(town.json wings)에 맞춘 이름이라 그대로 둔다
export const DEMO_ONLY = true;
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
