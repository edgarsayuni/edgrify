# Fluxiovate website (PHP + MySQL edition)

Built by Edgrify. Server-rendered PHP pages, MySQL database, admin panel at `/admin/`.

- `build/content.py`: default page content (from Fluxiovate's documents)
- `build/build.py`: generates the deployable site into `dist/` (pages, defaults.json, admin/schema.json)
- `php/`: hand-written PHP: `app/` (bootstrap, renderers, Parsedown), `admin/` (panel + JSON API), `install.php`, `enquiry.php`, sitemap, robots, .htaccess
- `assets/`: CSS, JS, logos, vendored libraries (marked, DOMPurify, qrcode-generator)
- `admin/admin.css`: admin styles

Build: `python3 build/build.py` → upload the contents of `dist/` (or the release zip) to the hosting.
