# 30-second demo video

The submission video, `spherex-star-gazing-demo.mp4`, is made from the site itself: real SPHEREx
images, recorded with Playwright and laid out with Pillow, then encoded with ffmpeg. Nothing in it is
mocked up.

| Time | Scene | What it shows |
| --- | --- | --- |
| 0–8.8 s | **It moved.** | 3I/ATLAS crossing the stars on 14 Dec 2025, eight frames played twice |
| 8.8–14.3 s | **Spot the mover.** | "What changed" on Ceres: the usual sky subtracted, Ceres named automatically |
| 14.3–21.1 s | **Spectrum** | All 102 channels of 3I/ATLAS; the carbon dioxide peak at 4.24 µm, with its tooltip |
| 21.1–23.7 s | **Share** | Copy link, and the GIF / video download menu |
| 23.7–26.3 s | **Spanish + tour** | The page switched to Spanish with the guided tour open |
| 26.3–30 s | Title card | Name, address, challenge |

## Make it again

With the site running locally (`PREWARM=0 python -m uvicorn app.main:app --port 8765` in `backend/`,
after `npm run build` in `frontend/`) and the images cached by one earlier visit:

```bash
export WORK=/tmp/spherex-video && mkdir -p $WORK
pip install playwright pillow fonttools brotli && playwright install chromium
# Inter (the site's font) as a TTF for Pillow
python -c "from fontTools.ttLib import TTFont; f=TTFont('../../frontend/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'); f.flavor=None; f.save('$WORK/inter.ttf')"
python record.py
python compose.py
ffmpeg -f concat -safe 0 -i $WORK/list.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 20 \
  -movflags +faststart -t 30 spherex-star-gazing-demo.mp4
```

There's no narration; the captions carry the story, so it works with the sound off. A voice-over
script that fits the same timing:

> 0 s: "December 14th, 2025. These are real images from NASA's SPHEREx telescope. Watch the ring:
> that's 3I/ATLAS, a comet from another star, crossing our sky in under two hours."
> 9 s: "Hit 'What changed' and the site subtracts the usual sky. What's left moved, and it's named
> for you: this is Ceres."
> 14 s: "SPHEREx sees 102 colours of infrared. One click measures them all, and the comet lights up
> with carbon dioxide gas."
> 21 s: "Flag what you find, share the exact view, download it as a GIF, in English or Spanish."
> 26 s: "SPHEREx Star Gazing. Go find something that moves."
