import { test } from '@playwright/test';

test('截图诊断', async ({ page }) => {
  await page.goto('http://localhost:3001/');
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'tests/screenshots/home.png', fullPage: true });

  await page.goto('http://localhost:3001/features');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'tests/screenshots/features.png', fullPage: true });

  await page.goto('http://localhost:3001/architecture');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'tests/screenshots/architecture.png', fullPage: true });

  await page.goto('http://localhost:3001/download');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'tests/screenshots/download.png', fullPage: true });
});
