# websites
## SantosBot · video introduction (Dec 2026)
When the chat opens for the first time on a page (home and `mre-ai/`), `santosbot-intro.js` adds an 11-second video of the
AI avatar ("Ronaldo Santos AI avatar", Runway Characters) above the welcome text.
- Files: `media/santosbot-intro-{en,pt,es}.mp4` (480×480, English speech; captions burned in: English on `en`, the
  translation on `pt` and `es`) and `media/santosbot-intro-poster.jpg`.
- First visit: plays at once, with sound (the click that opens the chat allows audio). Later visits (`localStorage`
  `sb_intro_seen`) and "reduce motion": poster with play. "Pular" removes it; closing the chat pauses it.
- `mre-ai/index.html` CSP: `media-src` now includes `'self'`.
- To replace the video, keep the file names and bump `?v=` on the `santosbot-intro.js` script tags.
