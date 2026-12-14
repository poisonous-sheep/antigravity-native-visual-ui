"""Optional offline smoke test. Install Python Playwright and its Chromium build,
or set NVU_BROWSER=chrome or msedge. Set NVU_SCREENSHOTS to capture initial views.
"""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"


def layout(page):
    width, height = page.evaluate("""() => [
        document.documentElement.scrollWidth,
        Math.max(document.body.scrollHeight, document.body.getBoundingClientRect().height)
    ]""")
    assert width <= page.viewport_size["width"] and height <= 450, (width, height)
    return height


def migration(page):
    for mode in ["before", "after", "diff"]:
        page.click(f"[data-view={mode}]")
        assert page.is_visible("#direct") == (mode != "after")
        assert page.is_visible("#queue") == (mode != "before")
        layout(page)
    for phase, filename in [("contract", "events/order.schema.json"),
                            ("publish", "orders/outbox.ts"),
                            ("consume", "notify/consumer.ts"), ("gate", "tests/canary.ts")]:
        page.click(f"[data-phase={phase}]")
        assert page.inner_text("#file") == filename
        if phase == "consume":
            assert "重复" in page.inner_text("#check")
            assert page.locator("#toConsume.active, #fromConsume.active").count() == 2
        layout(page)


def token_bucket(page):
    def state(verdict, balance):
        assert page.inner_text("#verdict") == verdict
        assert page.inner_text("#remaining") == str(balance)
        assert page.locator("#trace [aria-pressed=true] .left").count() == balance
        layout(page)

    state("拒绝", 2)
    assert page.inner_text("#passed") == "5" and page.inner_text("#denied") == "2"
    page.click("#next")
    state("放行", 0)
    page.click("#prev")
    page.select_option("#rate", "2")
    state("放行", 0)
    page.click('[data-step="6"]')
    state("放行", 4)
    assert "封顶" in page.inner_text("#account")
    page.select_option("#capacity", "1")
    state("放行", 0)
    page.click("#next")
    state("拒绝", 0)
    assert page.is_disabled("#next")
    page.click("#reset")
    state("放行", 3)
    assert page.is_disabled("#prev") and page.input_value("#rate") == "1"


def check(browser, name, exercise, width, theme, js):
    page = browser.new_page(viewport={"width": width, "height": 450},
                            color_scheme=theme, java_script_enabled=js, offline=True)
    page.set_default_timeout(3000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("request", lambda req: errors.append(req.url) if not req.url.startswith("file:") else None)
    page.goto((EXAMPLES / f"{name}.html").as_uri())
    height = layout(page)
    if js:
        assert not page.is_visible("#fallback")
        if output := os.environ.get("NVU_SCREENSHOTS"):
            page.screenshot(path=Path(output) / f"{name}-{width}-{theme}.png")
        exercise(page)
    else:
        assert page.is_visible("#fallback") and "浏览器" in page.inner_text("#fallback")
        assert not page.locator("button:visible, select:visible").count()
    assert not errors, errors
    print(f"PASS {name} {width}x{height} {theme} js={js}")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=os.environ.get("NVU_BROWSER"), headless=True)
        for name, exercise in [("migration", migration), ("token-bucket", token_bucket)]:
            for width in (360, 860):
                for theme in ("light", "dark"):
                    check(browser, name, exercise, width, theme, True)
            check(browser, name, exercise, 360, "light", False)
        browser.close()
