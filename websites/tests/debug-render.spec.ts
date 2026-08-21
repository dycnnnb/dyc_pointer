import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3001';

test.describe('渲染诊断', () => {
  test('首页渲染检查 + console 错误捕获', async ({ page }) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
      if (msg.type() === 'warning') warnings.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));

    await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: 15000 });

    // 检查 body 是否有内容
    const bodyText = await page.evaluate(() => document.body.innerText);
    console.log('=== BODY TEXT (前 500 字符) ===');
    console.log(bodyText.slice(0, 500));
    console.log('=== BODY TEXT 长度 ===', bodyText.length);

    // 检查 AuroraBackground 是否渲染
    const auroraCount = await page.locator('[class*="bg-\\[\\#f5f5f7\\]"]').count();
    console.log('=== AuroraBackground 容器数量 ===', auroraCount);

    // 检查关键元素
    const h1Count = await page.locator('h1').count();
    const h2Count = await page.locator('h2').count();
    const buttonCount = await page.locator('button').count();
    console.log('=== h1 / h2 / button 数量 ===', h1Count, h2Count, buttonCount);

    // 检查关键文本
    await expect(page.getByText('看懂你的屏幕')).toHaveCount(1);
    await expect(page.getByText('核心能力')).toHaveCount(1);

    console.log('=== Console Errors ===');
    console.log(JSON.stringify(errors, null, 2));
    console.log('=== Console Warnings ===');
    console.log(JSON.stringify(warnings, null, 2));

    // 截图保存
    await page.screenshot({ path: 'tests/screenshots/debug-home.png', fullPage: true });

    expect(errors).toEqual([]);
  });

  test('页面 DOM 结构检查', async ({ page }) => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    
    const domInfo = await page.evaluate(() => {
      return {
        bodyChildren: document.body.children.length,
        rootChildren: document.getElementById('root')?.children.length || 0,
        rootInnerHTML: (document.getElementById('root')?.innerHTML.length || 0),
        hasContent: document.body.innerText.trim().length > 0,
      };
    });
    console.log('=== DOM 结构 ===', JSON.stringify(domInfo, null, 2));
    expect(domInfo.hasContent).toBe(true);
  });
});
