// 文案只翻译已有观测字段，不推测任务计划、完成度或质量。
export const matchesError = (ev, target) => !!(ev?.isError && target && ev.ts === target.ts &&
  (target.seq == null || ev.seq === target.seq) && (!target.toolId || ev.toolId === target.toolId));

// 仅使用现有状态挑出明确等待和无活动；错误本身不等于人工待办。
export function attentionInfo(s) {
  if (s.status === 'waiting' && !s.guess) return { rank: 0, label: '待你确认', advice: '回到原工具查看提示并确认' };
  if (s.status === 'stalled') return { rank: 1, label: '建议检查', advice: '检查日志或进程；不代表一定出错' };
  return null;
}

export function nextStep(s, { demo = false, agentName } = {}) {
  const app = agentName || ({ codex: 'Codex', claude: 'Claude Code' }[s.agent]) || '对应 Agent';
  if (demo) return { title: s.status === 'done' ? '可以查看复盘' : '无需实际操作', text: s.status === 'done' ? '这是模拟执行记录，可展开查看过程或重新演示。' : '这是模拟流程，等待步骤会自动继续，不需要切换终端。', note: '演示不会执行真实命令。', resume: false };
  if (s.status === 'waiting') return s.guess
    ? { title: '尚未确认需要介入', text: `可切回 ${app} 的原终端或窗口查看；也可能仍在执行。`, note: '小镇没有收到明确等待事件。', resume: false }
    : { title: '需要你确认', text: `请切回 ${app} 的原终端或窗口，查看提问或授权提示并处理。`, note: '小镇只展示状态，不能代你批准操作。', resume: false };
  if (s.status === 'stalled') return { title: '建议检查执行情况', text: `请在 ${app} 的原窗口检查日志，确认进程是否仍在运行。`, note: '没有新活动不代表已经出错，不建议直接重复派单。', resume: false };
  if (s.status === 'working') return { title: '暂时无需操作', text: 'Agent 正在执行，可继续观察当前动作。', note: s.turnSummary?.toolErrors || s.turnSummary?.runtimeErrors ? '本轮记录过错误，Agent 仍在继续处理；错误不自动成为人工待办。' : '', resume: false };
  if (s.status === 'done') return { title: '请核对执行结果', text: '查看本轮摘要，确认结果是否符合你的任务目标。', note: '本轮结束或工具成功都不代表任务质量达标。', resume: false };
  const resume = s.agent === 'codex' || s.agent === 'claude';
  return { title: '需要继续时再恢复', text: `原 ${app} 窗口仍开着时，直接回到原窗口继续。`, note: resume ? '若原窗口已关闭且需要继续，可复制恢复命令，在终端按需使用；复制不会执行命令。' : `若原窗口已关闭，请使用 ${app} 自身的方式重新打开或恢复会话。`, resume };
}

export function stateInfo(s) {
  switch (s.status) {
    case 'working': return { name: 'Working · 运行中', text: 'Agent 正在执行本轮任务。', advice: '正在执行，无需干预' };
    case 'waiting': return s.guess
      ? { name: 'Waiting · 疑似等待', text: '根据工具挂起时间推断，尚无明确等待事件。', advice: '可检查终端是否在等待确认；也可能仍在执行' }
      : { name: 'Waiting · 已确认等待', text: '收到明确等待事件或需要回应的工具调用。', advice: 'Agent 可能需要你确认操作，请查看终端提示' };
    case 'stalled': return { name: 'Stalled · 长时间无活动', text: '长时间没有新活动，不代表一定出错。', advice: '建议检查执行日志，确认是否仍在运行' };
    case 'done': return { name: 'Done · 本轮已结束', text: s.lastTurnEndReason === 'interrupted' ? '本轮被中断。' : s.lastTurnEndReason && s.lastTurnEndReason !== 'done' ? '记录到本轮异常结束。' : '记录到本轮结束，不代表任务质量达标。', advice: '本轮执行已结束，可查看记录并确认结果' };
    case 'sleep': return { name: 'Sleep · 休眠', text: '会话已退出或长时间未活跃。', advice: '需要继续时，可回到终端恢复会话' };
    default: return { name: 'Idle · 待命', text: '当前没有正在执行的轮次。', advice: '可在终端发起新的任务' };
  }
}

export function toolAction(current) {
  if (!current) return '暂无工具活动记录';
  const tool = current.tool || '';
  const cat = current.cat;
  if (/^(AskUserQuestion|ExitPlanMode|request_user_input)$/.test(tool)) return '正在等待你回应';
  if (cat === 'read' || /^(read|grep|glob|ls|read_file)$/i.test(tool)) return '正在阅读或查找项目文件';
  if (cat === 'edit' || /^(edit|write|multiedit|apply_patch)$/i.test(tool)) return '正在修改代码或文件';
  if (cat === 'bash' || /^(bash|exec_command|shell|local_shell)$/i.test(tool)) {
    // 仅明确的测试命令 / 描述才标为测试；test.txt、echo npm test 等不会命中。
    const label = (current.label || '').trim().replace(/^执行(?:脚本)?\s+/, '');
    const tests = /(?:^|(?:&&|\|\||;)\s*)(?:(?:npm|pnpm|yarn)\s+(?:run\s+)?(?:test(?:[:\w-]*)?|exec\s+(?:vitest|jest))|(?:npx\s+)?(?:vitest|jest|playwright\s+test)|(?:python(?:3)?\s+-m\s+)?pytest|node\s+--test|(?:cargo|go|dotnet)\s+test)(?:\s|$)/i;
    return tests.test(label) || /^(?:正在)?(?:运行|执行)(?:项目)?测试(?:\s|$|[：:])/.test(label) ? '正在运行测试' : '正在执行终端命令';
  }
  if (cat === 'web') return '正在查询网络信息';
  if (cat === 'task') return '正在处理子任务或协作调用';
  return `正在调用工具：${tool || '未知工具'}`;
}

export function currentAction(s) {
  if (s.status === 'waiting') return s.guess ? '工具挂起中，可能正在等待处理' : '正在等待处理';
  if (s.status === 'done') return s.lastTurnEndReason === 'interrupted' ? '本轮任务已中断' : '本轮执行已经结束';
  if (s.status === 'sleep') return '当前没有活动';
  return s.current ? toolAction(s.current) : s.status === 'working' ? '正在处理任务，暂无工具活动记录' : '暂无工具活动记录';
}
