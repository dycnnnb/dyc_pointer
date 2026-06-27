/**
 * 软件渲染速度测试
 *
 * 测试项：
 * 1. electron-store 读写延迟（Settings / History）
 * 2. SQLite 数据库查询延迟（Memory / Photos）
 * 3. Skills Market 缓存命中 vs 未命中
 * 4. Skill Registry 查询延迟
 * 5. JSON 序列化基准
 *
 * 用法: npx ts-node -P tests/tsconfig.json tests/render-perf.ts
 */

type PerfResult = {
  name: string;
  rounds: number[];
  avg: number;
  min: number;
  max: number;
  status: 'ok' | 'fail';
  error?: string;
};

const ROUNDS = 10;

async function measurePerf(
  name: string,
  fn: () => Promise<void> | void,
  rounds: number = ROUNDS,
): Promise<PerfResult> {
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
  if (ms < 1) return `${ms.toFixed(2)}ms`;
  return `${ms.toFixed(1)}ms`;
}

function printResult(r: PerfResult) {
  const icon = r.status === 'ok' ? '✓' : '✗';
  console.log(`  ${icon} ${r.name}`);
  if (r.status === 'ok') {
    console.log(`    平均: ${fmt(r.avg)}  最小: ${fmt(r.min)}  最大: ${fmt(r.max)}  (${r.rounds.filter(t => t > 0).length}/${r.rounds.length} 成功)`);
  } else {
    console.log(`    错误: ${r.error}`);
  }
}

// 动态加载 electron 模块
function tryRequire(mod: string): any {
  try {
    return require(mod);
  } catch {
    return null;
  }
}

async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('  软件渲染速度测试');
  console.log(`  时间: ${new Date().toLocaleString('zh-CN')}`);
  console.log(`  每项 ${ROUNDS} 轮`);
  console.log('═══════════════════════════════════════════\n');

  // ── 1. electron-store Settings 读写 ──
  console.log('── 1. electron-store Settings 读写 ──');
  const settings = tryRequire('../electron/store/settings');
  if (settings) {
    const r1 = await measurePerf('Settings 读取 (getSettings)', () => {
      settings.getSettings();
    });
    printResult(r1);

    const r2 = await measurePerf('Settings 写入 (setSettings)', () => {
      settings.setSettings({ volume: 80 });
    });
    printResult(r2);
  } else {
    console.log('  ⊘ Settings 模块不可用（需要 Electron 环境）');
  }

  // ── 2. electron-store History 读写 ──
  console.log('\n── 2. electron-store History 读写 ──');
  const history = tryRequire('../electron/store/history');
  if (history) {
    const r3 = await measurePerf('History 读取 (getRecentConversations)', () => {
      history.getRecentConversations(50);
    });
    printResult(r3);

    const r4 = await measurePerf('History 写入 (startSession + endSession)', () => {
      const sid = history.startSession(0, 0);
      history.endSession(sid);
    });
    printResult(r4);
  } else {
    console.log('  ⊘ History 模块不可用（需要 Electron 环境）');
  }

  // ── 3. SQLite 数据库查询 ──
  console.log('\n── 3. SQLite 数据库查询 ──');
  const memory = tryRequire('../electron/database/memory');
  if (memory) {
    // 初始化数据库
    try { memory.initDatabase(); } catch {}

    const r5 = await measurePerf('Memory DB 查找 (findSoftwareKnowledgeDB)', () => {
      memory.findSoftwareKnowledgeDB('Chrome');
    });
    printResult(r5);

    const r6 = await measurePerf('Memory DB 统计 (getDatabaseStats)', () => {
      memory.getDatabaseStats();
    });
    printResult(r6);

    try { memory.closeDatabase(); } catch {}
  } else {
    console.log('  ⊘ Memory DB 模块不可用（需要 better-sqlite3）');
  }

  const photoAlbum = tryRequire('../electron/database/photo-album');
  if (photoAlbum) {
    try { photoAlbum.initPhotoDatabase(); } catch {}

    const r7 = await measurePerf('Photo DB 统计 (getPhotoStats)', () => {
      photoAlbum.getPhotoStats();
    });
    printResult(r7);

    try { photoAlbum.closePhotoDatabase(); } catch {}
  } else {
    console.log('  ⊘ Photo DB 模块不可用（需要 better-sqlite3）');
  }

  // ── 4. Skills Market 缓存 ──
  console.log('\n── 4. Skills Market 缓存测试 ──');
  const skillsMarket = tryRequire('../electron/skills/skills-market');
  if (skillsMarket) {
    const r8 = await measurePerf('Market 精选列表 (本地)', () => {
      skillsMarket.getFeaturedSkills();
    });
    printResult(r8);

    // 在线搜索（第一次 = 未命中，第二次 = 缓存命中）
    console.log('\n  在线搜索（首次 = 缓存未命中）:');
    const r9 = await measurePerf('Market 在线搜索 (第1次)', async () => {
      await skillsMarket.searchMarketSkills('automation');
    }, 1);
    printResult(r9);

    console.log('  在线搜索（缓存命中）:');
    const r10 = await measurePerf('Market 在线搜索 (缓存)', async () => {
      await skillsMarket.searchMarketSkills('automation');
    }, 3);
    printResult(r10);

    if (r9.status === 'ok' && r10.status === 'ok') {
      const speedup = r9.avg / r10.avg;
      console.log(`  缓存加速比: ${speedup.toFixed(1)}x`);
    }
  } else {
    console.log('  ⊘ Skills Market 模块不可用');
  }

  // ── 5. Skill Registry 查询 ──
  console.log('\n── 5. Skill Registry 查询 ──');
  const skillRegistry = tryRequire('../electron/skills/skill-registry');
  if (skillRegistry?.skillRegistry) {
    const reg = skillRegistry.skillRegistry;
    const r11 = await measurePerf('Registry 列表 (listAll)', () => {
      reg.listAll();
    });
    printResult(r11);

    const r12 = await measurePerf('Registry 查找 (findByProcess)', () => {
      reg.findByProcess('chrome');
    });
    printResult(r12);
  } else {
    console.log('  ⊘ Skill Registry 模块不可用');
  }

  // ── 6. JSON 序列化/反序列化基准 ──
  console.log('\n── 6. JSON 序列化基准 ──');
  const testData = Array.from({ length: 100 }, (_, i) => ({
    id: `skill-${i}`,
    name: `Skill ${i}`,
    description: `Description for skill ${i} with some text content`,
    category: 'tools',
    repo: `owner/repo-${i}`,
    stars: `${(Math.random() * 100).toFixed(1)}k`,
    updatedAt: '2026-01-01',
    detailUrl: `https://example.com/skill/${i}`,
    installed: i % 3 === 0,
  }));

  const r13 = await measurePerf('JSON.stringify (100 items)', () => {
    JSON.stringify(testData);
  });
  printResult(r13);

  const jsonStr = JSON.stringify(testData);
  const r14 = await measurePerf('JSON.parse (100 items)', () => {
    JSON.parse(jsonStr);
  });
  printResult(r14);

  // ── 7. IPC 模拟延迟 ──
  console.log('\n── 7. IPC 模拟往返延迟 ──');
  const r15 = await measurePerf('ipcRenderer.invoke 模拟 (Promise roundtrip)', async () => {
    await new Promise(resolve => setImmediate(resolve));
  });
  printResult(r15);

  console.log('\n═══════════════════════════════════════════');
  console.log('  测试完成');
  console.log('═══════════════════════════════════════════');
}

main().catch(console.error);
