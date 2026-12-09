"""Mock engine: scripted run that exercises the whole pipeline without a browser or an API key."""
from __future__ import annotations

import asyncio
import struct
import zlib
from pathlib import Path
from typing import Any, Dict

from .context import RunContext
from .safety import check_action


def _png(path: Path, rgb: tuple, w: int = 480, h: int = 300) -> None:
    bar = (230, 230, 230)
    rows = bytearray()
    for y in range(h):
        c = bar if y < 28 else rgb
        rows += b"\x00" + bytes(c) * w
    def chunk(t: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) \
        + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b"")
    path.write_bytes(data)


async def run(ctx: RunContext, cfg: Dict[str, Any]) -> Dict[str, Any]:
    goal, url = cfg["goal"], cfg["url"]
    ctx.emit("constraints", items=[f"Goal: {goal}", "Stay on the given site", "Do not purchase unless the goal says so"])
    wants_checkout = any(w in goal.lower() for w in ("buy", "order", "checkout", "purchase"))
    script = [
        ("Search", "Home page loaded; a search box is visible.", "Type the product name into the search box.", [("input", "Search box", "sony bravia tv")], url),
        ("Open result", "Results list shows several matches.", "Open the best match for the filter.", [("click", "First matching result", "")], url.rstrip("/") + "/s?k=sony+bravia+tv"),
        ("Add to cart", "Product page is open with an Add to cart button.", "Click Add to cart.", [("click", "Add to cart", "")], url.rstrip("/") + "/dp/EXAMPLE"),
    ]
    if wants_checkout:
        script.append(("Place order", "Cart shows the item; checkout is next.", "Click Place your order.", [("click", "Place your order", "")], url.rstrip("/") + "/checkout"))
    colors = [(200, 220, 245), (210, 235, 215), (245, 230, 200), (240, 210, 210)]
    for i, (title, summary, reasoning, actions, page_url) in enumerate(script):
        await asyncio.sleep(1.2)
        for kind, label, text in actions:
            gate = check_action(f"{label} {text}", kind, cfg.get("rules", []), cfg.get("ask_before_purchase", True))
            if gate.verdict == "confirm":
                shot = ctx.run_dir / f"step_{i + 1:02d}_confirm.png"
                _png(shot, colors[i % 4])
                decision = await ctx.ask_confirm({
                    "action": f'Click "{label}"', "page": page_url, "reason": gate.reason,
                    "goal": goal, "reasoning": reasoning, "step": i + 1, "screenshot": str(shot),
                })
                if decision == "stop":
                    ctx.cancel_run("Stopped at a confirmation prompt")
                    await asyncio.sleep(0)
                if decision != "allow":
                    ctx.emit("step", index=i + 1, title="Skipped " + title, pageSummary=summary, reasoning="Action skipped by the safety gate.",
                             actions=[{"type": kind, "name": label, "text": text, "status": "skipped"}], alternatives=[], url=page_url, durationS=0.1)
                    return {"status": "success", "verdict": "unverified", "evidence": "Stopped before the consequential action, as the goal required."}
        shot = ctx.run_dir / f"step_{i + 1:02d}.png"
        _png(shot, colors[i % 4])
        ctx.emit("step", index=i + 1, title=title, pageSummary=summary, reasoning=reasoning,
                 actions=[{"type": k, "name": n, "text": t, "status": "done"} for k, n, t in actions],
                 alternatives=[{"name": "Browse a category instead", "goal": "Navigate menus to find TVs"}] if i == 0 else [],
                 url=page_url, screenshot=str(shot), durationS=1.2)
    await asyncio.sleep(0.8)
    return {"status": "success", "verdict": "success", "evidence": "Mock run: cart count went from 0 to 1 and the title matched (simulated)."}
