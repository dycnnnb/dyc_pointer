import { test, expect } from '@playwright/test';

const BASE = 'http://localhost:3000';

test('验证配图加载与渲染性能', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  // 监听图片请求
  const imgRequests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('text_to_image')) imgRequests.push(req.url());
  });

  const start = Date.now();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });

  // 滚动到核心能力区，触发图片懒加载
  await page.getByRole('heading', { name: '核心能力' }).scrollIntoViewIfNeeded();
  // 等待图片开始加载
  await page.waitForTimeout(2000);

  const loadTime = Date.now() - start;
  console.log('=== DOM 加载耗时 ===', loadTime, 'ms');

  // 检查 img 数量
  const imgCount = await page.locator('img').count();
  console.log('=== img 标签数量 ===', imgCount);

  // 检查 text_to_image 请求数
  console.log('=== text_to_image 请求数 ===', imgRequests.length);

  // 检查首张大图（截屏识别，colSpan=2）的 naturalWidth
  const firstImgInfo = await page.locator('img').first().evaluate((el) => {
    return {
      src: el.src.slice(0, 100),
      naturalWidth: el.naturalWidth,
      naturalHeight: el.naturalHeight,
      complete: el.complete,
    };
  }).catch(() => null);
  console.log('=== 首张图状态 ===', JSON.stringify(firstImgInfo, null, 2));

  // 性能基线：DOMContentLoaded 到 5 张图都加载完成
  const perfMetrics = await page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return {
      domContentLoaded: nav?.domContentLoadedEventEnd,
      loadEventEnd: nav?.loadEventEnd,
      transferSize: nav?.transferSize,
    };
  });
  console.log('=== Navigation Timing ===', JSON.stringify(perfMetrics, null, 2));

  // 截图
  await page.screenshot({ path: 'tests/screenshots/with-images.png', fullPage: true });

  expect(imgCount).toBeGreaterThanOrEqual(5);
  expect(errors).toEqual([]);
});
