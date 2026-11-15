// 文案只翻译已有观测字段，不推测任务计划、完成度或质量。
export const matchesError = (ev, target) => !!(ev?.isError && target && ev.ts === target.ts &&
  (target.seq == null || ev.seq === target.seq) && (!target.toolId || ev.toolId === target.toolId));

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
