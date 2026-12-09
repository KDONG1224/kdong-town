// 文案只翻译已有观测字段，不推测작업计划、完成度或质量。
export const matchesError = (ev, target) => !!(ev?.isError && target && ev.ts === target.ts &&
  (target.seq == null || ev.seq === target.seq) && (!target.toolId || ev.toolId === target.toolId));

// 仅使用现有状态挑出明确等待和无活动；错误本身不等于人工待办。
export function attentionInfo(s) {
  if (s.status === 'waiting' && !s.guess) return { rank: 0, label: '확인 대기', advice: '원래 도구로 돌아가 안내 확인 후 승인' };
  if (s.status === 'stalled') return { rank: 1, label: '점검 권장', advice: '로그나 프로세스 확인; 반드시 오류라는 뜻은 아님' };
  return null;
}

export function nextStep(s, { demo = false, agentName } = {}) {
  const app = agentName || ({ codex: 'Codex', claude: 'Claude Code' }[s.agent]) || '해당 Agent';
  if (demo) return { title: s.status === 'done' ? '리뷰 확인 가능' : '실제 조작 불필요', text: s.status === 'done' ? '모의 실행 기록임, 펼쳐서 과정 보기 또는 데모 다시 시작 가능.' : '모의 흐름임, 대기 단계는 자동으로 계속되므로 터미널 전환 불필요.', note: '데모는 실제 명령을 실행하지 않음.', resume: false };
  if (s.status === 'waiting') return s.guess
    ? { title: '개입 필요 여부 미확인', text: `전환 가능 ${app} 의 원래 터미널이나 창에서 확인; 아직 실행 중일 수도 있음.`, note: '타운이 명확한 대기 이벤트를 받지 못함.', resume: false }
    : { title: '확인 필요', text: `다시 전환 ${app} 의 원래 터미널이나 창에서 질문 또는 권한 안내를 확인하고 처리.`, note: '타운은 상태만 보여 주며 대신 승인할 수 없음.', resume: false };
  if (s.status === 'stalled') return { title: '실행 상황 점검 권장', text: `다음에서 ${app} 의 원래 창에서 로그를 확인해 프로세스가 아직 실행 중인지 점검.`, note: '새 활동이 없어도 오류는 아님, 바로 작업을 다시 보내지 않기를 권장.', resume: false };
  if (s.status === 'working') return { title: '당분간 조작 불필요', text: 'Agent 실행 중, 현재 동작을 계속 지켜볼 수 있음.', note: s.turnSummary?.toolErrors || s.turnSummary?.runtimeErrors ? '이번 턴에 오류가 기록됐으나 Agent는 계속 처리 중; 오류가 자동으로 수동 할 일이 되지는 않음.' : '', resume: false };
  if (s.status === 'done') return { title: '실행 결과 확인 필요', text: '이번 턴 요약을 보고 결과가 작업 목표에 맞는지 확인.', note: '이번 턴 종료나 도구 성공이 작업 품질 충족을 뜻하지는 않음.', resume: false };
  const resume = s.agent === 'codex' || s.agent === 'claude';
  return { title: '계속하려면 그때 복구', text: `원래 ${app} 창이 열려 있으면 원래 창으로 돌아가 계속하세요.`, note: resume ? '원래 창이 닫혔고 계속해야 한다면 복구 명령을 복사해 터미널에서 사용; 복사만으로는 명령이 실행되지 않음.' : `원래 창이 닫혔다면  ${app}  자체 방식으로 세션을 다시 열거나 복구하세요.`, resume };
}

export function stateInfo(s) {
  switch (s.status) {
    case 'working': return { name: 'Working · 실행 중', text: 'Agent가 이번 턴 작업 실행 중.', advice: '실행 중, 개입 불필요' };
    case 'waiting': return s.guess
      ? { name: 'Waiting · 대기 추정', text: '도구 멈춤 시간으로 추정, 명확한 대기 이벤트는 아직 없음.', advice: '터미널이 확인 대기 중인지 점검; 아직 실행 중일 수도 있음' }
      : { name: 'Waiting · 대기 확인됨', text: '명확한 대기 이벤트나 응답이 필요한 도구 호출 수신.', advice: 'Agent가 조작 확인을 기다릴 수 있음, 터미널 안내 확인' };
    case 'stalled': return { name: 'Stalled · 장시간 활동 없음', text: '오랫동안 새 활동이 없어도 반드시 오류는 아님.', advice: '실행 로그를 확인해 아직 실행 중인지 점검 권장' };
    case 'done': return { name: 'Done · 이번 턴 종료', text: s.lastTurnEndReason === 'interrupted' ? '이번 턴 중단됨.' : s.lastTurnEndReason && s.lastTurnEndReason !== 'done' ? '이번 턴 비정상 종료까지 기록됨.' : '이번 턴 종료까지 기록됨, 작업 품질 충족을 뜻하지는 않음.', advice: '이번 턴 실행 종료, 기록 확인 후 결과 점검 가능' };
    case 'sleep': return { name: 'Sleep · 잠듦', text: '세션이 종료됐거나 오랫동안 활동 없음.', advice: '계속하려면 터미널에서 세션 복구' };
    default: return { name: 'Idle · 대기', text: '실행 중인 턴 없음.', advice: '터미널에서 새 작업 시작 가능' };
  }
}

export function toolAction(current) {
  if (!current) return '도구 활동 기록 없음';
  const tool = current.tool || '';
  const cat = current.cat;
  if (/^(AskUserQuestion|ExitPlanMode|request_user_input)$/.test(tool)) return '사용자 응답 대기 중';
  if (cat === 'read' || /^(read|grep|glob|ls|read_file)$/i.test(tool)) return '프로젝트 파일 읽거나 찾는 중';
  if (cat === 'edit' || /^(edit|write|multiedit|apply_patch)$/i.test(tool)) return '코드/파일 수정 중';
  if (cat === 'bash' || /^(bash|exec_command|shell|local_shell)$/i.test(tool)) {
    // 仅明确的测试명령 / 描述才标为测试；test.txt、echo npm test 等不会命中。
    const label = (current.label || '').trim().replace(/^(?:스크립트 )?실행\s+/, '');
    const tests = /(?:^|(?:&&|\|\||;)\s*)(?:(?:npm|pnpm|yarn)\s+(?:run\s+)?(?:test(?:[:\w-]*)?|exec\s+(?:vitest|jest))|(?:npx\s+)?(?:vitest|jest|playwright\s+test)|(?:python(?:3)?\s+-m\s+)?pytest|node\s+--test|(?:cargo|go|dotnet)\s+test)(?:\s|$)/i;
    return tests.test(label) || /^테스트(?:\s|$|[：:])/.test(label) ? '테스트 실행 중' : '터미널 명령 실행 중';
  }
  if (cat === 'web') return '웹 정보 조회 중';
  if (cat === 'task') return '하위 작업/협업 호출 처리 중';
  return `도구 호출 중: ${tool || '알 수 없는 도구'}`;
}

export function currentAction(s) {
  if (s.status === 'waiting') return s.guess ? '도구가 멈춰 있음, 처리 대기 중일 수 있음' : '처리 대기 중';
  if (s.status === 'done') return s.lastTurnEndReason === 'interrupted' ? '이번 턴 작업 중단됨' : '이번 턴 실행 종료됨';
  if (s.status === 'sleep') return '현재 활동 없음';
  return s.current ? toolAction(s.current) : s.status === 'working' ? '작업 처리 중, 도구 활동 기록 아직 없음' : '도구 활동 기록 없음';
}
