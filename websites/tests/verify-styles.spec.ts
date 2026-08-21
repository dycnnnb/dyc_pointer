import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';

test('验证 Tailwind CSS 是否生效', async ({ page }) => {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });

  // 检查 h1 "看懂你的屏幕" 的 computed style
  const h1Style = await page.locator('h1').first().evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return {
      fontSize: cs.fontSize,
      color: cs.color,
      display: cs.display,
      fontWeight: cs.fontWeight,
    };
  });
  console.log('=== h1 computed style ===', JSON.stringify(h1Style, null, 2));

  // 检查 body 背景色
  const bodyBg = await page.evaluate(() => window.getComputedStyle(document.body).backgroundColor);
  console.log('=== body background ===', bodyBg);

  // 检查 Tailwind 是否加载：找带 tailwind 特征的样式
  const tailwindLoaded = await page.evaluate(() => {
    // Tailwind 会注入 *,::before,::after 的 box-sizing 规则
    const sheets = Array.from(document.styleSheets);
    let found = false;
    for (const sheet of sheets) {
      try {
        const rules = sheet.cssRules;
        for (const rule of rules) {
          if (rule.cssText && rule.cssText.includes('--tw-')) {
            found = true;
            break;
          }
        }
      } catch (e) {}
      if (found) break;
    }
    return found;
  });
  console.log('=== Tailwind CSS 变量注入 ===', tailwindLoaded);

  // 检查 BentoGrid 布局
  const bentoGrid = await page.locator('.grid').first().evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return { display: cs.display, gridTemplateColumns: cs.gridTemplateColumns };
  }).catch(() => null);
  console.log('=== BentoGrid ===', JSON.stringify(bentoGrid, null, 2));

  // 检查 glass 类是否生效（Layout 导航栏）
  const glassStyle = await page.locator('.glass').first().evaluate((el) => {
    const cs = window.getComputedStyle(el);
    return { backdropFilter: cs.backdropFilter, background: cs.background };
  }).catch(() => null);
  console.log('=== glass 导航栏 ===', JSON.stringify(glassStyle, null, 2));

  expect(tailwindLoaded).toBe(true);
});
