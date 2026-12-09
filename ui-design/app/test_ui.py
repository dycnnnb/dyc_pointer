"""Optional Chromium smoke tests. The runtime app itself needs no browser SDK."""

import os
import threading
import unittest
from pathlib import Path

from server import APP, LocalServer


class WorkspaceSmoke(unittest.TestCase):
    def test_desktop_and_phone_workflows(self):
        from playwright.sync_api import expect, sync_playwright

        backend = Path(os.environ.get("ANYWHERE_TEST_BACKEND", APP.parent.parent / "backend"))
        screenshots = os.environ.get("ANYWHERE_UI_SCREENSHOTS")
        with LocalServer(0, backend) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch(channel="msedge", args=["--disable-gpu"])
                    try:
                        desktop = browser.new_page(viewport={"width": 1440, "height": 900})
                        errors = []
                        desktop.on("pageerror", lambda error: errors.append(str(error)))
                        desktop.goto(server.origin)
                        expect(desktop.locator("#connection-label")).to_have_text("本机后端已连接")
                        expect(desktop.get_by_role("heading", name="你想完成什么？")).to_be_visible()
                        self._check_width(desktop)
                        expect(desktop.locator("#app")).to_have_attribute("data-v-app", "")
                        press_motion = desktop.locator(".realism-button").first.evaluate(
                            "button => getComputedStyle(button).transitionDuration"
                        )
                        self.assertIn("0.16s", press_motion)
                        if screenshots:
                            desktop.screenshot(path=str(Path(screenshots) / "anywhere-desktop.png"))

                        desktop.get_by_role("button", name="整理文档").click()
                        expect(desktop.locator("#prompt")).to_have_value(
                            "整理当前文档，提取关键信息，并将待办事项归纳为三条。"
                        )
                        desktop.get_by_role("button", name="保存草稿").click()
                        desktop.get_by_role("link", name="任务草稿").click()
                        desktop.get_by_role("button", name="整理当前文档", exact=False).click()
                        desktop.locator("#prompt").fill("核对会议纪要")
                        desktop.get_by_role("button", name="更新草稿").click()
                        desktop.get_by_role("link", name="任务草稿").click()
                        expect(desktop.get_by_role("button", name="核对会议纪要", exact=False)).to_be_visible()
                        desktop.reload()
                        expect(desktop.get_by_role("button", name="核对会议纪要", exact=False)).to_be_visible()
                        desktop.once("dialog", lambda dialog: dialog.accept())
                        desktop.get_by_role("button", name="删除草稿").click()
                        expect(desktop.get_by_role("heading", name="还没有草稿")).to_be_visible()

                        desktop.get_by_role("link", name="工作区", exact=True).click()
                        entered = "  联调 Anywhere 🧪\n核对文本。"
                        desktop.locator("#prompt").fill(entered)
                        desktop.get_by_text("代操作", exact=True).click()
                        with desktop.expect_request(lambda req: "/api/v1/tasks" in req.url) as request:
                            desktop.get_by_role("button", name="运行联调").click()
                        self.assertEqual(request.value.post_data_json, {
                            "instruction": entered, "mode": "assist", "execution": "simulation",
                        })
                        expect(desktop.locator("#task-result")).to_contain_text("联调通过")
                        desktop.locator("#task-log").get_by_text("节点日志").click()
                        expect(desktop.locator("#task-log").get_by_text("最终验证", exact=False)).to_be_visible()

                        desktop.get_by_role("link", name="工作区", exact=True).click()
                        def incorrect_proof(route):
                            route.fulfill(json={
                                "simulation_only": True, "execution": "simulation", "mode": "assist",
                                "status": "pass", "verified_text_sha256": "0" * 64, "nodes": [],
                            })

                        desktop.route("**/api/v1/tasks", incorrect_proof)
                        desktop.get_by_role("button", name="运行联调").click()
                        expect(desktop.locator("#task-result")).to_contain_text("本轮未通过")
                        desktop.unroute("**/api/v1/tasks", incorrect_proof)

                        desktop.get_by_role("link", name="运行状态").click()
                        desktop.get_by_role("button", name="检查文件").click()
                        expect(desktop.locator("#asset-note")).to_have_text("文件结构检查通过，未验证推理。")
                        expect(desktop.locator("#asset-list li")).to_have_count(4)
                        if not desktop.locator("#diagnostics").evaluate("element => element.open"):
                            desktop.locator("#diagnostics > summary").click()
                        expect(desktop.locator("#repeat")).to_have_attribute("max", "5")
                        desktop.locator("#repeat").fill("6")
                        desktop.get_by_role("button", name="运行诊断").click()
                        self.assertFalse(desktop.locator("#repeat").evaluate("el => el.validity.valid"))
                        desktop.locator("#repeat").fill("2")
                        desktop.get_by_role("button", name="运行诊断").click()
                        expect(desktop.locator("#diagnostic-result")).to_contain_text("模拟通过 2/2")
                        desktop.get_by_text("节点日志", exact=True).first.click()
                        expect(desktop.get_by_text("(320, 440)", exact=False).first).to_be_visible()
                        desktop.get_by_role("button", name="全部联调").click()
                        suite = desktop.locator("#suite-results")
                        expect(suite.locator("li")).to_have_count(5)
                        expect(suite.get_by_text("未配置本地 HF 基座")).to_be_visible()
                        expect(suite.get_by_text("通过", exact=True)).to_have_count(3)
                        expect(suite.get_by_text("跳过", exact=True)).to_have_count(2)
                        self._check_width(desktop)
                        self.assertEqual(errors, [])

                        phone = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True)
                        phone.goto(server.origin)
                        expect(phone.locator("#connection-label")).to_have_text("本机后端已连接")
                        self._check_width(phone)
                        if screenshots:
                            phone.screenshot(path=str(Path(screenshots) / "anywhere-mobile.png"))
                        phone.get_by_role("button", name="打开导航").click()
                        phone.get_by_role("link", name="运行状态").click()
                        expect(phone.get_by_role("heading", name="运行状态")).to_be_visible()
                        phone.set_viewport_size({"width": 320, "height": 700})
                        self._check_width(phone)
                        phone.emulate_media(reduced_motion="reduce")
                        self.assertEqual(phone.locator("#check-all").evaluate(
                            "button => getComputedStyle(button).transitionDuration"
                        ), "0s")
                    finally:
                        browser.close()
            finally:
                server.shutdown()
                thread.join(timeout=2)

    def _check_width(self, page):
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
