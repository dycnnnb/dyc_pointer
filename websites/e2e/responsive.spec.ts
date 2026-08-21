import { test, expect } from '@playwright/test';

test.describe('Responsive Design', () => {
  test('should work on mobile (375px)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    // Hero should be visible
    await expect(page.locator('text=重新定义')).toBeVisible();

    // Stats should stack vertically
    const stats = page.locator('text=100K+');
    await expect(stats).toBeVisible();
  });

  test('should work on tablet (768px)', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');

    await expect(page.locator('text=重新定义')).toBeVisible();
    await expect(page.locator('text=AI 智能助手')).toBeVisible();
  });

  test('should work on desktop (1920px)', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');

    await expect(page.locator('text=重新定义')).toBeVisible();
    await expect(page.locator('text=AI 智能助手')).toBeVisible();
  });
});

test.describe('Download Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/download');
  });

  test('should display platform options', async ({ page }) => {
    await expect(page.locator('text=Windows')).toBeVisible();
    await expect(page.locator('text=macOS')).toBeVisible();
    await expect(page.locator('text=Linux')).toBeVisible();
  });

  test('should display FAQ section', async ({ page }) => {
    await expect(page.locator('text=常见问题')).toBeVisible();
    await expect(page.locator('text=DYC Pointer 是免费的吗？')).toBeVisible();
  });

  test('should display system requirements', async ({ page }) => {
    await expect(page.locator('text=系统要求')).toBeVisible();
    await expect(page.locator('text=最低配置')).toBeVisible();
  });
});

test.describe('About Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/about');
  });

  test('should display mission statement', async ({ page }) => {
    await expect(page.locator('text=我们的使命')).toBeVisible();
  });

  test('should display core values', async ({ page }) => {
    await expect(page.locator('text=核心价值观')).toBeVisible();
    await expect(page.locator('text=使命驱动')).toBeVisible();
    await expect(page.locator('text=用户至上')).toBeVisible();
    await expect(page.locator('text=开放包容')).toBeVisible();
  });

  test('should display contact info', async ({ page }) => {
    await expect(page.locator('text=联系我们')).toBeVisible();
    await expect(page.locator('text=contact@dyc.dev')).toBeVisible();
  });
});
