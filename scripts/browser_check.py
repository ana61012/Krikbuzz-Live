"""Optional browser smoke test. Run against a disposable server only."""

import os
import sys
import uuid

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("CHROMIUM_PATH"),
        args=["--no-sandbox", "--no-proxy-server"],
    )
    context = browser.new_context(viewport={"width": 1280, "height": 850})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(7000)
    page.goto(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000")
    expect(page.locator("#live")).to_have_text("Live")
    page.click("#account")
    page.click("#switch")
    page.fill("[name=name]", "Test Fan")
    page.fill("[name=email]", uuid.uuid4().hex + "@example.com")
    page.fill("[name=password]", uuid.uuid4().hex)
    page.click("#login button")
    expect(page.locator("#account")).to_contain_text("Test")
    page.click('[data-bucket="6-10"]')
    page.click("#predict")
    expect(page.locator("#predict")).to_contain_text("locked")
    page.fill("#chatText", "Great shot!")
    page.click("#chatForm button")
    expect(page.locator("#messages")).to_contain_text("Great shot!")
    page.click("nav [data-open=leaders]")
    expect(page.locator("#content")).to_contain_text("Test Fan")
    page.keyboard.press("Escape")
    page.click("nav [data-open=ask]")
    page.click("#suggestions button:first-child")
    expect(page.locator("#answers")).to_contain_text("runs")
    page.click("#close")
    for w in (320, 375, 390, 700, 822, 980, 1280):
        page.set_viewport_size({"width": w, "height": 840})
        for tab in ["feed", "stats", "card"] + (["fans"] if w <= 820 else []):
            page.click("[data-tab=" + tab + "]")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (
                w,
                tab,
            )
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    seq = page.evaluate("JSON.parse(localStorage.lastGame).seq")
    context.set_offline(True)
    page.reload()
    expect(page.locator("#live")).to_have_text("Offline")
    page.click("[data-tab=card]")
    expect(page.locator("#card")).to_contain_text("Bowling")
    page.wait_for_timeout(3100)
    context.set_offline(False)
    expect(page.locator("#live")).to_have_text("Live")
    page.wait_for_function(f"JSON.parse(localStorage.lastGame).seq>{seq}")
    assert not errors, errors
    print(
        "PASS signup, pick, chat, leaders, Q&A, seven viewport widths, offline scorecard and reconnect"
    )
    browser.close()
