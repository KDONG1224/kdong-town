// 命令行也使用隔离演示；服务器负责定时播放，不向真实 Store 注入事件。
const port = Number(process.env.PORT || 4317);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 无效');
const base = `http://127.0.0.1:${port}`;
try {
  const response = await fetch(`${base}/api/demo`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'start' }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  console.log(`演示已启动：${base}/?demo=1`);
  console.log('约 24 秒自动播放；页面可重新演示或退出。仅模拟数据，不执行真实命令。');
} catch (e) { console.error(`${e.message}。请先运行 npm start，修改服务端后需重启。`); process.exitCode = 1; }
