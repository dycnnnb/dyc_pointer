import { test, expect } from '@playwright/test';

test.describe('Dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should display welcome message', async ({ page }) => {
    await expect(page.locator('text=Welcome back')).toBeVisible();
  });

  test('should display stat cards', async ({ page }) => {
    await expect(page.locator('text=Total Clicks')).toBeVisible();
    await expect(page.locator('text=AI Interactions')).toBeVisible();
    await expect(page.locator('text=Productivity')).toBeVisible();
    await expect(page.locator('text=Active Days')).toBeVisible();
  });

  test('should navigate to settings', async ({ page }) => {
    await page.click('text=Settings');
    await expect(page).toHaveURL('/settings');
    await expect(page.locator('text=Mouse Settings')).toBeVisible();
  });

  test('should navigate to analytics', async ({ page }) => {
    await page.click('text=Analytics');
    await expect(page).toHaveURL('/analytics');
    await expect(page.locator('text=Monthly Overview')).toBeVisible();
  });

  test('should toggle sidebar', async ({ page }) => {
    const sidebar = page.locator('aside');
    await expect(sidebar).toBeVisible();
    await page.click('aside button');
    // Sidebar should collapse
  });

  test('should display quick actions', async ({ page }) => {
    await expect(page.locator('text=Quick Actions')).toBeVisible();
    await expect(page.locator('text=Voice Command')).toBeVisible();
  });
});

test.describe('Settings', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/settings');
  });

  test('should display all settings sections', async ({ page }) => {
    await expect(page.locator('text=Mouse Settings')).toBeVisible();
    await expect(page.locator('text=AI Settings')).toBeVisible();
    await expect(page.locator('text=Display Settings')).toBeVisible();
    await expect(page.locator('text=Security Settings')).toBeVisible();
  });

  test('should toggle feature', async ({ page }) => {
    const toggle = page.locator('text=AI Assistant').locator('..').locator('button');
    await toggle.click();
    // Toggle state should change
  });

  test('should show keyboard shortcuts', async ({ page }) => {
    await expect(page.locator('text=Keyboard Shortcuts')).toBeVisible();
  });
});

test.describe('Responsive Design', () => {
  test('should work on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.locator('text=Welcome back')).toBeVisible();
  });

  test('should work on tablet viewport', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');
    await expect(page.locator('text=Welcome back')).toBeVisible();
  });
});
