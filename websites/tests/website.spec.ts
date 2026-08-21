import { test, expect } from '@playwright/test';

// 测试所有页面的基本渲染和组件加载
test.describe('DYC Pointer 网站测试', () => {

  test('首页 — 渲染 Hero 和核心组件', async ({ page }) => {
    await page.goto('/');

    // 1. 标题渲染
    await expect(page.locator('h1').first()).toContainText('看懂你的屏幕');

    // 2. FlipWords 组件 — 应显示初始词
    await expect(page.locator('h1').nth(1)).toContainText('替你');

    // 3. ShimmerButton — 下载按钮存在
    await expect(page.getByText('下载体验')).toBeVisible();

    // 4. NumberTicker — 统计数字渲染
    await expect(page.getByText('IPC 通道')).toBeVisible();
    await expect(page.getByText('截图网格')).toBeVisible();

    // 5. BentoGrid — 核心能力卡片
    await expect(page.getByRole('heading', { name: '截屏识别' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ghost 自动操作' })).toBeVisible();

    // 6. 工作流程图
    await expect(page.getByRole('heading', { name: '工作流程' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '触发' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '截屏', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '理解' })).toBeVisible();
  });

  test('首页 — 导航链接跳转', async ({ page }) => {
    await page.goto('/');

    // 点击导航栏 "功能"
    await page.getByRole('link', { name: '功能' }).click();
    await expect(page).toHaveURL('/features');

    // 返回首页
    await page.getByRole('link', { name: '首页' }).click();
    await expect(page).toHaveURL('/');
  });

  test('功能页 — 所有功能组渲染', async ({ page }) => {
    await page.goto('/features');

    // 4 个功能组标题
    await expect(page.getByText('AI 智能核心')).toBeVisible();
    await expect(page.getByText('Ghost 自动操作')).toBeVisible();
    await expect(page.getByText('语音交互')).toBeVisible();
    await expect(page.getByText('辅助功能')).toBeVisible();

    // 具体功能卡片
    await expect(page.getByText('截屏识别')).toBeVisible();
    await expect(page.getByText('多轮对话')).toBeVisible();
    await expect(page.getByText('ASR 语音识别')).toBeVisible();
    await expect(page.getByText('AI 记忆系统')).toBeVisible();
  });

  test('架构页 — 分层架构和数据流', async ({ page }) => {
    await page.goto('/architecture');

    // 三层架构
    await expect(page.getByText('渲染层 (Renderer)')).toBeVisible();
    await expect(page.getByText('IPC 桥接 (Preload)')).toBeVisible();
    await expect(page.getByText('主进程 (Main Process)')).toBeVisible();

    // 数据流
    await expect(page.getByText('数据流')).toBeVisible();
    await expect(page.getByText('用户触发')).toBeVisible();
    await expect(page.getByText('MiMo API').first()).toBeVisible();
    await expect(page.getByText('user32.dll')).toBeVisible();

    // IPC 通道表
    await expect(page.getByRole('heading', { name: 'IPC 通道' })).toBeVisible();
    await expect(page.getByText('llm:query')).toBeVisible();
    await expect(page.getByText('ghost:command')).toBeVisible();

    // 关键参数
    await expect(page.getByText('关键参数')).toBeVisible();
    await expect(page.getByText('1280px')).toBeVisible();
    await expect(page.getByText('32 × 24')).toBeVisible();
  });

  test('下载页 — 下载卡片和 FAQ', async ({ page }) => {
    await page.goto('/download');

    // 下载卡片
    await expect(page.getByText('Windows x64')).toBeVisible();
    await expect(page.getByText('下载安装包')).toBeVisible();

    // 系统要求
    await expect(page.getByText('最低配置')).toBeVisible();
    await expect(page.getByText('推荐配置')).toBeVisible();

    // 快速开始
    await expect(page.getByText('快速开始')).toBeVisible();
    await expect(page.getByRole('heading', { name: '下载安装' })).toBeVisible();
    await expect(page.getByText('配置 API')).toBeVisible();

    // FAQ
    await expect(page.getByText('常见问题')).toBeVisible();
    await expect(page.getByText('如何获取 MiMo API Key？')).toBeVisible();
  });

  test('AuroraBackground — CSS 动画存在', async ({ page }) => {
    await page.goto('/');

    // 检查 aurora 动画 keyframes 是否注入
    const hasAnimation = await page.evaluate(() => {
      const styles = Array.from(document.styleSheets);
      for (const sheet of styles) {
        try {
          const rules = Array.from(sheet.cssRules);
          for (const rule of rules) {
            if (rule.cssText && rule.cssText.includes('aurora')) return true;
          }
        } catch { /* cross-origin */ }
      }
      return false;
    });
    expect(hasAnimation).toBeTruthy();
  });

  test('CardSpotlight — 鼠标跟随聚光灯', async ({ page }) => {
    await page.goto('/');

    // 悬停统计卡片，检查 spotlight overlay 出现
    const statCard = page.getByText('IPC 通道').locator('..');
    await statCard.hover();

    // spotlight-overlay 元素应该存在
    const overlay = page.locator('.spotlight-overlay').first();
    await expect(overlay).toHaveAttribute('class', /spotlight-overlay/);
  });

  test('BlurReveal — 滚动触发动画', async ({ page }) => {
    await page.goto('/');

    // 页面加载后 Hero 区域应该可见
    const hero = page.locator('h1').first();
    await expect(hero).toBeVisible();

    // 滚动到 BentoGrid 区域
    await page.getByText('核心能力').scrollIntoViewIfNeeded();
    await expect(page.getByText('核心能力')).toBeVisible();

    // 滚动到工作流程
    await page.getByText('工作流程').scrollIntoViewIfNeeded();
    await expect(page.getByText('工作流程')).toBeVisible();
  });

  test('响应式 — 移动端布局', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    // 导航栏汉堡菜单
    const menuButton = page.locator('button.md\\:hidden');
    await expect(menuButton).toBeVisible();

    // Hero 标题仍然可见
    await expect(page.locator('h1').first()).toBeVisible();

    // 点击汉堡菜单
    await menuButton.click();
    await expect(page.getByRole('link', { name: '架构' }).first()).toBeVisible();
  });
});
