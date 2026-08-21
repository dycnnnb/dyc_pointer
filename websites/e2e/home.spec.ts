import { test, expect } from '@playwright/test';

test.describe('Home Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should display hero section', async ({ page }) => {
    await expect(page.locator('text=重新定义')).toBeVisible();
    await expect(page.locator('text=鼠标交互')).toBeVisible();
    await expect(page.locator('text=的未来')).toBeVisible();
  });

  test('should display navigation', async ({ page }) => {
    await expect(page.locator('text=DYC Pointer').first()).toBeVisible();
    await expect(page.locator('text=首页')).toBeVisible();
    await expect(page.locator('text=功能')).toBeVisible();
    await expect(page.locator('text=关于')).toBeVisible();
    await expect(page.locator('text=下载').first()).toBeVisible();
  });

  test('should display stats', async ({ page }) => {
    await expect(page.locator('text=100K+')).toBeVisible();
    await expect(page.locator('text=99.9%')).toBeVisible();
    await expect(page.locator('text=<10ms')).toBeVisible();
    await expect(page.locator('text=50+')).toBeVisible();
  });

  test('should display features section', async ({ page }) => {
    await expect(page.locator('text=强大功能')).toBeVisible();
    await expect(page.locator('text=AI 智能助手')).toBeVisible();
    await expect(page.locator('text=精准操控')).toBeVisible();
    await expect(page.locator('text=语音控制')).toBeVisible();
  });

  test('should navigate to download page', async ({ page }) => {
    await page.click('text=免费下载');
    await expect(page).toHaveURL('/download');
  });

  test('should navigate to features page', async ({ page }) => {
    await page.click('text=了解更多');
    await expect(page).toHaveURL('/features');
  });
});
