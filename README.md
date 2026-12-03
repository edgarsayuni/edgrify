# Fluxiovate website — UI preview

Design preview prepared by Edgrify for Fluxiovate International. Static HTML/CSS.

- `build/content.py` — page content (taken from Fluxiovate's own documents)
- `build/build.py` — generates the pages into `public/`
- `assets/` — stylesheet, logo, favicon

Rebuild: `python3 build/build.py`. Hosted as a Render static site (publish path `public`).
Pages are set to `noindex` and `robots.txt` disallows crawling while in preview.
