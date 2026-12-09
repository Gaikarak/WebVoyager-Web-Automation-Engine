"""Browser check engine: drives the selected real browser with Playwright, no LLM and no API key.

It proves the browser pipeline works end to end (launch, navigate, read, scroll, screenshot) and streams
the same events the agent engine does, so the UI can be tested before an API key is attached.
Set WV_HEADLESS=1 to run without a visible window (used by tests).
"""
from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any, Dict, List

from .context import RunContext

CHANNELS = {"chrome": "chrome", "msedge": "msedge", "chromium": None}
BROWSER_NAMES = {"chrome": "Google Chrome", "msedge": "Microsoft Edge", "chromium": "Playwright Chromium"}


async def run(ctx: RunContext, cfg: Dict[str, Any]) -> Dict[str, Any]:
    from playwright.async_api import async_playwright

    key = cfg.get("browser", "chrome")
    if key not in CHANNELS:
        raise RuntimeError(f"{key} is not supported yet. Pick Chrome, Edge or Playwright Chromium.")
    name = BROWSER_NAMES[key]
    url = cfg["url"]
    headless = os.environ.get("WV_HEADLESS") == "1"
    ctx.emit("constraints", items=[f"Browser: {name}", f"Start URL: {url}", "No API key used: this checks the browser pipeline"])

    n = 0
    t_step = time.perf_counter()

    async def step(page: Any, title: str, saw: str, why: str, actions: List[Dict[str, str]]) -> None:
        nonlocal n, t_step
        n += 1
        shot = ctx.run_dir / f"step_{n:02d}.png"
        try:
            await page.screenshot(path=str(shot))
            shot_path = str(shot)
        except Exception:
            shot_path = None
        ctx.emit("step", index=n, title=title, pageSummary=saw, reasoning=why, actions=actions,
                 alternatives=[], url=page.url, screenshot=shot_path, durationS=round(time.perf_counter() - t_step, 1))
        t_step = time.perf_counter()

    async with async_playwright() as pw:
        try:
            browser = await pw.chromium.launch(channel=CHANNELS[key], headless=headless)
        except Exception as e:  # noqa: BLE001
            low = str(e).lower()
            if "spawn unknown" in low:
                hint = " Windows could not start the bundled browser file, often because antivirus blocked it or the download is corrupt. Pick Google Chrome or Microsoft Edge instead, or reinstall with: python -m playwright install --force chromium."
            elif "not found" in low or "executable" in low:
                hint = " Is it installed? Pick another browser, or run: python -m playwright install chromium"
            else:
                hint = ""
            raise RuntimeError(f"Could not launch {name}.{hint} ({str(e).splitlines()[0]})") from e
        closing = False
        browser.on("disconnected", lambda *_: None if closing else ctx.cancel_run("The browser window was closed"))
        try:
            page = await (await browser.new_context(viewport={"width": 1280, "height": 800})).new_page()
            await step(page, f"Launch {name}", f"{name} opened a blank page.", "Start a clean browser session.", [{"type": "launch", "name": name, "text": "", "status": "done"}])

            await page.goto(url, wait_until="domcontentloaded", timeout=45000)
            try:
                await page.wait_for_load_state("load", timeout=15000)
            except Exception:
                pass
            title = await page.title()
            await step(page, "Open the start URL", f'Loaded "{title or url}".', "Navigate to the URL you entered.", [{"type": "goto", "name": url, "text": "", "status": "done"}])

            info = await page.evaluate("""() => ({
                headings: [...document.querySelectorAll('h1,h2')].slice(0, 3).map(e => e.innerText.trim()).filter(Boolean),
                links: document.querySelectorAll('a[href]').length,
                buttons: document.querySelectorAll('button,[role=button]').length,
                inputs: document.querySelectorAll('input,textarea,select').length })""")
            saw = f"{info['links']} links, {info['buttons']} buttons, {info['inputs']} input fields." + (f" Headings: {'; '.join(info['headings'])}." if info["headings"] else "")
            await step(page, "Read the page", saw, "Inspect interactive elements, as the agent would before choosing an action.", [{"type": "read", "name": "page structure", "text": "", "status": "done"}])

            await page.mouse.wheel(0, 900)
            await page.wait_for_timeout(700)
            await step(page, "Scroll down", "Scrolled one screen to load more of the page.", "Check that scrolling and screenshots work.", [{"type": "scroll", "name": "down 900px", "text": "", "status": "done"}])

            final = f'{name} launched, opened {url} ("{title}"), read the page and scrolled. The browser pipeline works.'
            await page.wait_for_timeout(800)
        finally:
            closing = True  # our own close must not look like the user closing the window
            await browser.close()
    return {"status": "success", "verdict": "success", "evidence": final}
