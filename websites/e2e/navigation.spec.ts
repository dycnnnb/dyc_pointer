import { test, expect } from '@playwright/test';

test.describe('Navigation', () => {
  test('should navigate to all pages', async ({ page }) => {
    await page.goto('/');

    // Home
    await expect(page.locator('text=重新定义')).toBeVisible();

    // Features
    await page.click('text=功能');
    await expect(page).toHaveURL('/features');
    await expect(page.locator('text=强大功能')).toBeVisible();

    // About
    await page.click('text=关于');
    await expect(page).toHaveURL('/about');
    await expect(page.locator('text=关于 DYC Pointer')).toBeVisible();

    // Download
    await page.click('text=下载');
    await expect(page).toHaveURL('/download');
    await expect(page.locator('text=下载 DYC Pointer')).toBeVisible();

    // Back to Home
    await page.click('text=DYC Pointer');
    await expect(page).toHaveURL('/');
  });

  test('should highlight active page', async ({ page }) => {
    await page.goto('/features');
    const featuresLink = page.locator('a:has-text("功能")').first();
    await expect(featuresLink).toHaveClass(/text-cyber-cyan/);
  });

  test('should work on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    // Mobile menu should be hidden initially
    await expect(page.locator('nav >> text=功能')).not.toBeVisible();

    // Open mobile menu
    await page.click('button:has(svg)');
    await expect(page.locator('nav >> text=功能')).toBeVisible();

    // Navigate
    await page.click('nav >> text=功能');
    await expect(page).toHaveURL('/features');
  });
});
