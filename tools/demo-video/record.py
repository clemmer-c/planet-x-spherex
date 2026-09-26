"""Record the pictures for the 30-second demo video (see README.md in this folder).

Scenes 1-2 are element screenshots of the flipbook (3I/ATLAS moving; Ceres in \"What changed\"); scenes
3-4 are whole-page screenshots with a caption drawn on the page (Spectrum, sharing, Spanish tour).
"""
import asyncio, json
from playwright.async_api import async_playwright

import os

BASE = os.environ.get("SITE", "http://localhost:8765/")
WORK = os.environ.get("WORK", "/tmp/spherex-video")
OUT = f"{WORK}/frames"
os.makedirs(OUT, exist_ok=True)
shots = []  # (path, seconds)

CAPTION_JS = """
(text) => {
  let el = document.getElementById('vid-cap');
  if (!el) {
    el = document.createElement('div'); el.id = 'vid-cap';
    Object.assign(el.style, {position:'fixed', left:'0', right:'0', bottom:'0', zIndex: 9999, padding:'18px 40px 22px',
      background:'linear-gradient(180deg, rgba(0,20,15,0) 0%, rgba(0,20,15,0.92) 28%, rgba(0,20,15,0.97) 100%)',
      color:'#e9f2e4', font:'600 25px "Inter Variable", Inter, sans-serif', lineHeight:'1.3', textAlign:'center',
      textShadow:'0 2px 8px #000'});
    document.body.appendChild(el);
  }
  el.innerHTML = text;
}
"""

elements = []  # (path, seconds, scene, frame_text, date_text)

async def esnap(pg, seconds, scene):
    path = f"{OUT}/e{len(elements):03d}.png"
    await pg.locator(".object-explorer .frame-image").screenshot(path=path)
    frame = await pg.locator(".object-explorer .frame-count").inner_text()
    date = await pg.locator(".object-explorer .frame-date").inner_text()
    elements.append((path, seconds, scene, frame, date))

async def snap(pg, seconds, name=None):
    path = f"{OUT}/{len(shots):03d}.png"
    await pg.screenshot(path=path)
    shots.append((path, seconds))

async def caption(pg, text):
    await pg.evaluate(CAPTION_JS, text)

async def settle(pg, sel, ms=300):
    await pg.wait_for_function(f"() => {{ const i = document.querySelector('{sel}'); return i && i.complete && i.classList.contains('is-loaded'); }}", timeout=60000)
    await pg.wait_for_timeout(ms)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ectx = await b.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=2)
        await ectx.add_init_script("try { localStorage.setItem('spherex-visited','1') } catch(e) {}")
        ep = await ectx.new_page()
        sel = ".object-explorer .frame-image img.is-loaded"
        await ep.goto(BASE + "?mode=object&band=3&obj=3I&featured=3i-atlas&oview=fixed&frame=2025W50_2A_0797_1&at=2025-12-14T17%3A26%3A06Z", wait_until="networkidle")
        await ep.wait_for_selector(sel, timeout=120000)
        await ep.uncheck(".object-explorer .view-options input[type=checkbox]")
        n = int((await ep.locator(".object-explorer .frame-count").inner_text()).split("of")[-1])
        for _ in range(12):
            if (await ep.locator(".object-explorer .frame-count").inner_text()).startswith("Frame 1 "): break
            await ep.keyboard.press("ArrowLeft"); await ep.wait_for_timeout(150)
        for k in range(n):
            await settle(ep, sel, 300)
            await esnap(ep, 0.55, 1)
            await ep.keyboard.press("ArrowRight")
        await ep.goto(BASE + "?mode=object&band=2&obj=Ceres&featured=ceres&oview=fixed&view=changes", wait_until="networkidle")
        await ep.wait_for_selector(sel, timeout=180000)
        await ep.wait_for_timeout(2500)
        for k in range(5):
            await settle(ep, sel, 1200)
            await esnap(ep, 1.1, 2)
            await ep.keyboard.press("ArrowRight")
        await ectx.close()

        ctx = await b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1.5)
        # Returning visitor: no landing demo banner in the recording.
        await ctx.add_init_script("try { localStorage.setItem('spherex-visited','1') } catch(e) {}")
        pg = await ctx.new_page()

        sel = ".object-explorer .frame-image img.is-loaded"
        # 3. Spectrum of 3I/ATLAS, all channels
        await pg.goto(BASE + "?mode=object&band=3&obj=3I&featured=3i-atlas&oview=fixed&at=2025-12-14T17%3A26%3A06Z", wait_until="networkidle")
        await pg.wait_for_selector(sel, timeout=120000)
        await pg.click(".object-explorer .spectrum summary")
        async def wait_measured():
            for _ in range(150):
                await pg.wait_for_timeout(1000)
                t = await pg.locator(".object-explorer .spectrum").inner_text()
                if "Measuring" not in t and "Finding" not in t: return
        await wait_measured()
        await pg.click('.object-explorer .spectrum button:has-text("measure all")')
        await pg.wait_for_timeout(1500)
        await wait_measured()
        await pg.evaluate("() => document.querySelector('.object-explorer .spectrum .lightcurve-chart').scrollIntoView({block:'center'})")
        await pg.evaluate("() => window.scrollBy(0, 60)")
        await caption(pg, "SPHEREx sees 102 colours of infrared. Measure them all in one click:<br>carbon dioxide gas glowing around the comet towers over everything at 4.3&nbsp;µm.")
        await pg.mouse.move(0, 0); await pg.wait_for_timeout(400)
        await snap(pg, 3.4)
        # hover the CO2 peak
        box = await pg.locator(".object-explorer .spectrum .lightcurve-chart svg").bounding_box()
        pts = await pg.evaluate("""() => [...document.querySelectorAll('.object-explorer .spectrum .lc-point circle')].map(c => [+c.getAttribute('cx'), +c.getAttribute('cy')])""")
        top = min(pts, key=lambda q: q[1])
        await pg.mouse.move(box["x"] + top[0], box["y"] + top[1]); await pg.wait_for_timeout(500)
        await snap(pg, 3.4)
        # 4. Share + Spanish
        await pg.evaluate("() => document.querySelector('.object-explorer .share-bar').scrollIntoView({block:'center'})")
        await pg.click('.object-explorer button:has-text("Download animation")'); await pg.wait_for_timeout(400)
        await caption(pg, "Flag anything that moves for the public Discovery log,<br>copy a link to this exact view, or download it as a GIF or video.")
        await snap(pg, 2.6)
        await pg.keyboard.press("Escape")
        await pg.click('.object-explorer button:has-text("Download animation")')
        await pg.select_option(".lang-select select", "es"); await pg.wait_for_timeout(700)
        await pg.evaluate("() => window.scrollTo(0, 0)")
        await caption(pg, "Guided tour, keyboard and screen-reader support, and every word in <b style='color:#a1cd3f'>English and Spanish</b>.")
        await pg.click('button:has-text("Recorrido")'); await pg.wait_for_timeout(1200)
        await snap(pg, 2.6)
        await b.close()
    json.dump({"shots": shots, "elements": elements}, open(f"{WORK}/shots.json", "w"))
    print(len(shots), sum(s for _, s in shots))

asyncio.run(main())
