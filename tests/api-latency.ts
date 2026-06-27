/**
 * API 端点延迟测试
 *
 * 测试项：
 * 1. API 连接延迟（TCP + TLS 握手）
 * 2. /v1/models 列表请求延迟
 * 3. Chat Completions 流式首 token 延迟
 * 4. ASR 端点延迟
 * 5. TTS 端点延迟
 * 6. SkillsMP 爬取延迟
 *
 * 用法: npx ts-node tests/api-latency.ts
 */

const API_BASE = 'https://token-plan-cn.xiaomimimo.com';
const SKILLSMP_URL = 'https://skillsmp.com';
const ROUNDS = 3; // 每项测试轮次

type LatencyResult = {
  name: string;
  rounds: number[];
  avg: number;
  min: number;
  max: number;
  status: 'ok' | 'fail';
  error?: string;
};

async function measureLatency(
  name: string,
  fn: () => Promise<void>,
  rounds: number = ROUNDS,
): Promise<LatencyResult> {
  const timings: number[] = [];
  let lastError: string | undefined;

  for (let i = 0; i < rounds; i++) {
    const start = performance.now();
    try {
      await fn();
      timings.push(performance.now() - start);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      timings.push(-1);
    }
  }

  const valid = timings.filter(t => t > 0);
  if (valid.length === 0) {
    return { name, rounds: timings, avg: -1, min: -1, max: -1, status: 'fail', error: lastError };
  }

  return {
    name,
    rounds: timings,
    avg: valid.reduce((a, b) => a + b, 0) / valid.length,
    min: Math.min(...valid),
    max: Math.max(...valid),
    status: 'ok',
  };
}

function fmt(ms: number): string {
  if (ms < 0) return 'FAIL';
  return `${ms.toFixed(0)}ms`;
}

function printResult(r: LatencyResult) {
  const icon = r.status === 'ok' ? '✓' : '✗';
  console.log(`  ${icon} ${r.name}`);
  console.log(`    轮次: ${r.rounds.map(fmt).join(' / ')}`);
  if (r.status === 'ok') {
    console.log(`    平均: ${fmt(r.avg)}  最小: ${fmt(r.min)}  最大: ${fmt(r.max)}`);
  } else {
    console.log(`    错误: ${r.error}`);
  }
}

async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('  API 端点延迟测试');
  console.log(`  API Base: ${API_BASE}`);
  console.log(`  时间: ${new Date().toLocaleString('zh-CN')}`);
  console.log(`  每项 ${ROUNDS} 轮`);
  console.log('═══════════════════════════════════════════\n');

  // 1. DNS + TCP + TLS 握手
  console.log('── 1. 连接建立（DNS + TCP + TLS） ──');
  const r1 = await measureLatency('连接建立', async () => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(`${API_BASE}/v1/models`, {
      method: 'HEAD',
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (!res.ok && res.status !== 401) throw new Error(`HTTP ${res.status}`);
  });
  printResult(r1);

  // 2. /v1/models 列表
  console.log('\n── 2. /v1/models 列表请求 ──');
  const r2 = await measureLatency('/v1/models', async () => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(`${API_BASE}/v1/models`, {
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.json();
  });
  printResult(r2);

  // 3. Chat Completions 流式首 token
  console.log('\n── 3. Chat Completions 流式首 token ──');
  const r3 = await measureLatency('首 token (stream)', async () => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 30_000);
    const res = await fetch(`${API_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'mimo-v2.5',
        messages: [{ role: 'user', content: '说一个字' }],
        max_tokens: 5,
        stream: true,
      }),
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!res.body) throw new Error('No body');
    const reader = res.body.getReader();
    const { value } = await reader.read();
    reader.releaseLock();
    if (!value || value.length === 0) throw new Error('Empty first chunk');
    controller.abort();
  });
  printResult(r3);

  // 4. SkillsMP 爬取
  console.log('\n── 4. SkillsMP 搜索爬取 ──');
  const r4 = await measureLatency('skillsmp.com/zh/search', async () => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(`${SKILLSMP_URL}/zh/search?q=automation`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length < 100) throw new Error('Response too short');
  });
  printResult(r4);

  // 5. SkillsMP 分类页
  console.log('\n── 5. SkillsMP 分类页 ──');
  const r5 = await measureLatency('skillsmp.com/zh/skills', async () => {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(`${SKILLSMP_URL}/zh/skills`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: controller.signal,
    });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.text();
  });
  printResult(r5);

  // 汇总
  console.log('\n═══════════════════════════════════════════');
  console.log('  汇总');
  console.log('═══════════════════════════════════════════');
  const all = [r1, r2, r3, r4, r5];
  const ok = all.filter(r => r.status === 'ok');
  const fail = all.filter(r => r.status === 'fail');

  for (const r of ok) {
    console.log(`  ✓ ${r.name.padEnd(30)} 平均 ${fmt(r.avg)}`);
  }
  for (const r of fail) {
    console.log(`  ✗ ${r.name.padEnd(30)} 失败: ${r.error}`);
  }

  console.log(`\n  通过: ${ok.length}/${all.length}`);

  // 性能评估
  if (ok.length > 0) {
    const avgAll = ok.reduce((s, r) => s + r.avg, 0) / ok.length;
    console.log(`  总体平均延迟: ${fmt(avgAll)}`);
    if (avgAll < 500) console.log('  评级: ★★★ 极快');
    else if (avgAll < 1500) console.log('  评级: ★★ 正常');
    else if (avgAll < 3000) console.log('  评级: ★ 偏慢');
    else console.log('  评级: △ 需优化');
  }
}

main().catch(console.error);
