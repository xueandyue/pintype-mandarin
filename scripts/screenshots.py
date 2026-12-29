"""Capture the production UI in an isolated Chrome profile with sample practice only."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

base = Path(__file__).resolve().parents[1]
dist = base / "dist"
images = base / "docs" / "screenshots"
images.mkdir(exist_ok=True, parents=True)


def serve(route):
    url = urlsplit(route.request.url)
    file = (dist / (url.path.lstrip("/") or "index.html")).resolve()
    if url.hostname == "pintype.test" and file.is_relative_to(dist) and file.is_file():
        route.fulfill(path=file)
    else:
        route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1360, "height": 940}, locale="zh-CN")
    page.route("**/*", serve)
    page.set_default_timeout(10000)
    page.goto("https://pintype.test/")

    def nav(label):
        page.get_by_label(label, exact=True).first.click()

    def capture(name):
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(300)
        page.screenshot(path=images / (name + ".png"), caret="hide")
        print(name)

    nav("连续打字")
    page.locator(".flow-demo button").click()
    field = page.locator(".flow-input input")
    for answer in "shen1 zhen4 shi4 yi1 zuo4 nian2 qing1 er2 wen1 nuan3 de5 cheng2 shi4 zao3".split():
        field.press_sequentially(answer, delay=85)
    field.press_sequentially("shang4", delay=85)
    expect(page.locator(".flow-feedback b")).to_have_text("shang5")
    capture("typing")
    field.press_sequentially("shang5", delay=85)
    expect(page.locator(".flow-input strong")).to_have_text("我")
    page.get_by_text("暂停 / 返回", exact=False).first.click()
    page.get_by_text("保存并返回", exact=True).click()
    nav("首页")
    page.wait_for_timeout(5700)  # Allow the temporary reward notification to clear.
    expect(page.locator(".hero-card")).to_contain_text("今天已完成")
    capture("home")
    nav("错音库")
    page.get_by_role("button", name="未到期").first.click()
    expect(page.locator(".review-row").first).to_be_visible()
    capture("review")
    nav("学习统计")
    capture("stats")
    for name, title, delay in [("rain", "拼音雨", 8800), ("boss", "弱点 Boss", 2450)]:
        page.reload()
        nav(title)
        page.locator(".arcade-launch button").click()
        page.locator(".arena-field").wait_for()
        page.wait_for_timeout(delay)
        capture(name)
    browser.close()
