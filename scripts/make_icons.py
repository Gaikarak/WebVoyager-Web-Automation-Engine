"""Render the compass SVGs to PNG icons with Playwright's Chromium.

Outputs: build/icon.png (512, transparent), build/icon-mono.png (512, white), build/logo-preview.png (side by side).
Run: python scripts/make_icons.py
"""
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ASSETS, BUILD = ROOT / "src" / "assets", ROOT / "build"
BUILD.mkdir(exist_ok=True)
color = (ASSETS / "compass-brand.svg").read_text(encoding="utf-8")
mono = (ASSETS / "alt" / "compass-mono.svg").read_text(encoding="utf-8")


def page_html(svg: str, size: int, bg: str) -> str:
    return f"<body style='margin:0;background:{bg}'><div style='width:{size}px;height:{size}px'>{svg.replace('<svg ', '<svg width=%d height=%d ' % (size, size), 1)}</div></body>"


with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 512, "height": 512})
    pg.set_content(page_html(color, 512, "transparent"))
    pg.screenshot(path=str(BUILD / "icon.png"), omit_background=True)
    pg.set_content(page_html(mono, 512, "#ffffff"))
    pg.screenshot(path=str(BUILD / "icon-mono.png"))
    pg2 = b.new_page(viewport={"width": 1100, "height": 560})
    pg2.set_content(
        "<body style='margin:0;display:flex;font-family:Segoe UI,sans-serif'>"
        f"<div style='flex:1;background:#07131a;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:#e3f0f2'>{color.replace('<svg ', '<svg width=380 height=380 ', 1)}<div style='font-size:26px;letter-spacing:.5px'>Web<span style=\"color:#f4d98a\">Voyager</span></div></div>"
        f"<div style='flex:1;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:#0b0b0b'>{mono.replace('<svg ', '<svg width=380 height=380 ', 1)}<div style='font-size:26px;letter-spacing:.5px'>WebVoyager</div></div></body>"
    )
    pg2.screenshot(path=str(BUILD / "logo-preview.png"))
    b.close()
print("wrote", [f.name for f in BUILD.iterdir()])
