# KDONG Town

서버에서 도는 Claude Code 봇들이 지금 무엇을 하는지 3D 마을로 보고, 채팅창에서 바로 지시하는 개인용 웹 앱(PWA)입니다.

오픈소스 [agent-town](https://github.com/3679qwerr/agent-town)(MIT)을 포크해 한국어화하고, 봇 지휘·채팅·폰 알림 중심으로 다시 만들었습니다.

**데모**: https://demo.dongniank.com (가짜 봇이 일하는 모습만 보입니다)

> ⚠️ 이 앱은 봇의 tmux 세션에 글을 넣어 명령을 실행시킬 수 있습니다. 반드시 [Tailscale](https://tailscale.com) 같은 사설망 안에서만 여세요. 인터넷에 그대로 열면 서버를 내주는 것과 같습니다.

<p align="center"><img src="docs/kdong-town.png" alt="KDONG Town 마을 화면(공개 데모, 가짜 봇)" width="100%"></p>

## 무엇을 하나

- **봇 상태 한눈에 보기**: 본부(지휘)와 4개 구역(돈·집생활·커리어·콘텐츠)에 봇마다 작업장이 있습니다. 일하는 봇은 빛기둥·물결과 함께 이름표에 지금 하는 일이 뜹니다.
- **채팅으로 지시**: 오른쪽 채팅 패널에서 봇을 골라 말을 걸면 그 봇의 tmux 세션에 `[KDONG Town 지시] …`로 들어갑니다. 봇이 일하는 중이면 대기열에 줄을 섭니다.
- **대화 보기**: Town에서 나눈 대화와 디스코드 대화를 한 화면에 보여 줍니다. 마크다운·표·사진·파일 첨부를 지원합니다.
- **켜짐·꺼짐 표시**: tmux 세션과 디스코드 연결이 살아 있으면 초록 점, 아니면 회색 점.
- **폰 알림**: 홈 화면에 추가한 PWA로 Web Push를 받습니다. 지시한 일이 끝났을 때, 비정상 종료, 오래 멈춤일 때만 옵니다.
- **사용 한도**: Claude 세션·주간 사용량을 보여 주고 90%를 넘으면 알립니다.
- **관리**: 예약 작업 보기, 봇 설정 파일 편집(백업·검사 포함), 봇 재시작, MCP 연결 상태.

<p align="center"><img src="docs/kdong-town-chat.png" alt="채팅 패널(공개 데모에서는 글자 대신 회색 막대)" width="100%"></p>

## 구성

```text
server/            Node.js HTTP + SSE. 봇 기록(~/.claude/projects/*.jsonl) 읽기, 상태 계산, 지시·첨부·푸시·관리 API
  index.js         본 서버(KDONG 전용)
  demo-only.js     공개 데모 서버(가짜 데이터만)
  command.js       지시 → tmux send-keys, 대기열
  conversation.js  채팅용 대화 읽기
  push.js          Web Push
  usage.js         Claude 사용 한도
  mcp.js           봇 켜짐·꺼짐, MCP 연결 상태
public/            화면(바닐라 JS + Three.js), 3D 에셋, PWA
  js/groups.js     구역·봇 이름 표 예시(공개 데모도 이 가짜 봇을 씀)
  js/chat.js       채팅 패널
local/groups.js    내 봇 표 (직접 만듦, 저장소에 안 올라감)
tools/bake_town.py Blender 마을 굽기 스크립트
Dockerfile.demo    공개 데모 이미지
```

의존성은 `three`, `lottie-web`, `web-push` 세 개뿐입니다. DB·빌드 도구·LLM API를 쓰지 않습니다.

## 실행

Node.js 20 이상.

```bash
npm ci
npm start           # 127.0.0.1:4317
npm test
```

### 내 봇 연결하기

이 앱은 이런 구성을 전제로 합니다.

- 봇마다 tmux 세션 하나에서 Claude Code가 돌고, 프로젝트 폴더는 `~/projects/<이름>-agent`, tmux 세션 이름은 `<이름>`.
- Claude Code 대화 기록은 `~/.claude/projects/` 에 쌓임(기본값).

1. `public/js/groups.js` 를 `local/groups.js` 로 복사하고, 구역별 `bots`(프로젝트 폴더 이름)와 `BOT_NAME`(화면 이름)을 내 봇으로 바꿉니다. `hq` 의 첫 봇이 지휘(채팅 기본 방)입니다.
2. 저장소 폴더에 `.env` 를 만듭니다(저장소에 안 올라감).

```bash
TOWN_OWNER=me@example.com              # 지시·첨부·관리를 허용할 Tailscale 로그인
TOWN_HOSTS=my-server.tailnet.ts.net    # tailscale serve 로 들어오는 주소
TOWN_PUSH_SUB=https://my-server.tailnet.ts.net
```

3. `npm start` 후 `sudo tailscale serve --bg http://127.0.0.1:4317`.

`TOWN_OWNER` 가 비어 있으면 지시·첨부·관리는 전부 막힙니다(보기만 됨).

| 환경 변수 | 기본값 | 뜻 |
|---|---|---|
| `PORT` / `HOST` | `4317` / `127.0.0.1` | 듣는 주소 |
| `TOWN_HOSTS` | 없음 | 허용할 접속 호스트 이름(쉼표 구분) |
| `TOWN_OWNER` | 없음 | 지시·첨부·관리를 허용할 Tailscale 로그인 |
| `TOWN_PUSH_SUB` | `mailto:admin@example.com` | Web Push 연락처. 애플은 https 주소를 권장 |
| `AT_CITY` / `AT_LAT` / `AT_LON` | — | 날씨 위치 |

저장소 밖에 두는 파일(gitignore): `.env`, `local/`, `.vapid.json`(푸시 키), `.push.json`(구독), `.queue.json`(지시 대기열), `uploads/`(첨부).

## 배포

| | 주소 | 접근 | 방식 |
|---|---|---|---|
| 본 Town | Tailscale 사설 주소 | 소유자만 | `tailscale serve` → 127.0.0.1:4317 |
| 공개 데모 | https://demo.dongniank.com | 누구나 | Caddy(Let's Encrypt) → Docker `town-demo` 127.0.0.1:4318 |

**본 Town은 인터넷에 직접 열지 않습니다.** 봇 대화 전체가 보이고, 지시 기능으로 서버에서 명령이 실행될 수 있기 때문입니다. 지시·첨부·관리는 Tailscale이 붙여 주는 로그인 헤더가 `TOWN_OWNER`일 때만 허용합니다.

### 공개 데모

실제 데이터는 하나도 내보내지 않습니다.

- 별도 서버 파일(`server/demo-only.js`)이 가짜 봇 9개를 무작위로 일하게 합니다. GET `state`·`stream`·`online` 외 모든 API는 403.
- 컨테이너에는 홈 폴더·봇 기록·설정을 연결하지 않습니다.
- 채팅은 화면 모양만 보이고 말풍선은 회색 막대입니다(글자 없음, 입력 막음).
- 이미지에는 `local/`·`.env` 를 넣지 않고, 메일·사설 주소·홈 경로가 남아 있으면 빌드가 실패합니다.
- 라이선스 고지는 `/LICENSE.txt`.

```bash
docker build -f Dockerfile.demo -t town-demo .
docker rm -f town-demo
docker run -d --name town-demo --restart unless-stopped -p 127.0.0.1:4318:4318 town-demo
```

## 원본에서 바뀐 점

원본 agent-town은 Claude Code·Codex 작업을 3D 마을로 보여 주는 중국어 로컬 대시보드입니다. 여기서는:

- 한국어화, Codex 지원·작업 보내기·협업 실행·미니맵 제거
- 본부 + 4구역에 봇 고정 배치, 마을 전체를 한 판으로 다시 굽기(숲·연못·동물·계절 장식)
- 채팅·지시·대기열, 디스코드 대화 표시, 첨부
- PWA·폰 푸시·사용 한도·켜짐 표시·관리 탭
- 공개 데모 서버와 Docker 이미지


## 라이선스

[MIT](LICENSE) — 원본 저작권 © 2026 3679qwerr. 함께 쓰는 라이브러리 고지는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

**English** — KDONG Town is a Korean fork of [agent-town](https://github.com/3679qwerr/agent-town): a 3D village PWA for watching and commanding a fleet of Claude Code bots running in tmux, with chat, web push and a public demo. Run it only inside a private network such as Tailscale.
