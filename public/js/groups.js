// kdong: KDONG Town 구역 배치. 가운데 원식이 본부(hq), 상하좌우 4구역에 봇 13개
// dir: 본부 기준 방향(n=화면 위, e=오른쪽, s=아래, w=왼쪽)
export const DEMO_ONLY = false; // kdong: 공개 데모 이미지는 demo/groups.js(가짜 봇, true)로 바뀐다
export const GROUPS = {
  hq: { name: '원식이 본부', color: '#e07a5f', dir: null, bots: ['control-agent'] },
  money: { name: '돈', color: '#d9a531', dir: 'n', bots: ['stock-agent', 'trading-agent', 'crypto-agent', 'lotto-agent'] },
  home: { name: '집·생활', color: '#4f8a6a', dir: 'e', bots: ['housing-agent', 'auction-agent', 'asset-agent', 'wedding-agent'] },
  career: { name: '커리어', color: '#5b7fa6', dir: 's', bots: ['recruit-agent', 'school-agent', 'blog-agent'] },
  content: { name: '콘텐츠·기타', color: '#b56a7a', dir: 'w', bots: ['video-agent', 'misc-agent'] },
};
export const BOT_NAME = {
  'control-agent': '지휘', 'stock-agent': '주식', 'trading-agent': '매매', 'crypto-agent': '코인', 'lotto-agent': '로또',
  'housing-agent': '행복주택', 'auction-agent': '경매', 'asset-agent': '자산', 'wedding-agent': '결혼',
  'recruit-agent': '채용', 'school-agent': '학교', 'blog-agent': '블로그', 'video-agent': '영상', 'misc-agent': '잡담',
};
const OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([g, v]) => v.bots.map((b) => [b, g])));
// ponytail: 표에 없는 프로젝트(서버 셸 등)는 콘텐츠·기타 구역 세션 목록에만 뜬다(건물 없음)
export const groupOfProject = (p) => OF[p] || 'content';
