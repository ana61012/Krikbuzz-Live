"""Chromium integration checks against a running disposable demo."""

import os
import sys

from playwright.sync_api import expect, sync_playwright

url = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000").rstrip("/")
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=os.getenv("CHROMIUM_PATH"),
        args=["--no-sandbox", "--no-proxy-server"],
    )
    ctx = b.new_context(
        viewport={"width": 390, "height": 844},
        permissions=["clipboard-read", "clipboard-write"],
    )
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    page.goto(url)
    expect(page.locator("#live")).to_have_text("Live")
    page.click("#rewind")
    expect(page.locator("#frame")).to_contain_text("12 of 12")
    page.click("#language")
    expect(page.locator("#storyLine")).to_contain_text("रन")
    page.click("#language")
    for width in (320, 375, 390, 700, 822, 980, 1280):
        page.set_viewport_size({"width": width, "height": 820})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
        assert page.evaluate(
            "document.querySelector('#replay').scrollWidth<=document.querySelector('#replay').clientWidth"
        ), width
    page.click('[data-window="30"]')
    expect(page.locator("#frame")).to_contain_text("30 of 30")
    page.click("#moments button:first-child")
    assert (
        page.locator("#moments button:first-child").get_attribute("aria-pressed")
        == "true"
    )
    page.focus("#scrub")
    page.keyboard.press("Home")
    expect(page.locator("#frame")).to_contain_text("1 of 30")
    page.click("#play")
    page.wait_for_timeout(1250)
    page.click("#play")
    assert int(page.locator("#scrub").input_value()) > 0
    expect(page.locator("#backLive")).to_contain_text("+", timeout=6000)
    page.click("#shareReplay")
    expect(page.locator("#replayStatus")).to_contain_text("copied")
    replay_url = page.evaluate("navigator.clipboard.readText()")
    assert replay_url.startswith(url + "/#replay="), replay_url
    summary = page.locator("#storyLine").inner_text()
    fresh = b.new_page()
    fresh.goto(replay_url)
    expect(fresh.locator("#storyLine")).to_have_text(summary)
    expect(fresh.locator("#frame")).to_contain_text("30 of 30")
    fresh.close()
    page.click("#backLive")
    page.set_viewport_size({"width": 375, "height": 812})
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    ctx.set_offline(True)
    page.reload()
    expect(page.locator("#live")).to_have_text("Offline")
    page.click("#rewind")
    expect(page.locator(".offlineClip")).to_contain_text("Saved replay")
    page.click("#backLive")
    page.wait_for_timeout(5600)
    ctx.set_offline(False)
    expect(page.locator("#live")).to_have_text("Live", timeout=9000)
    expect(page.locator("#welcomeBack")).to_be_visible()
    n = int(page.locator("#missedCount").inner_text())
    assert n >= 2
    page.click("#openMissed")
    expect(page.locator("#frame")).to_contain_text(f"{n} of {n}")
    page.keyboard.press("Escape")
    expect(page.locator("#welcomeBack")).to_be_hidden()
    # Simulate a browser restoring a long background absence from a known cursor.
    # Read the stored marker in a fresh document without a pagehide overwriting it.
    long_page = b.new_page(viewport={"width": 320, "height": 800})
    long_page.add_init_script("sessionStorage.setItem('krikbuzz:away','90')")
    long_page.goto(url)
    long_page.click("#openMissed")
    expect(long_page.locator("#frame")).to_contain_text("60 of 60")
    long_page.click("#older")
    expect(long_page.locator("#newer")).to_be_enabled()
    long_page.click("#newer")
    expect(long_page.locator("#frame")).to_contain_text("60 of 60")
    long_page.close()
    assert not errors, errors
    print(
        "PASS bilingual recap, responsive dialog, playback, share, offline, missed range and live updates"
    )
    b.close()
