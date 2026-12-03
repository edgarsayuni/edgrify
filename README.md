# Fluxiovate website

Built by Edgrify. Static pages on Render + Supabase (content, photos, articles, enquiries).

- `build/content.py` — default page content (from Fluxiovate's documents)
- `build/build.py` — generates `public/` (pulls saved content from Supabase when it can reach it)
- `assets/site.js` — loads live content, sends enquiries, shows articles
- `admin/` — admin panel at `/admin/` (sign in with an approved email)
- Supabase project: `fluxiovate-website` (ojpmvxbmafxaqouwfwgh, ca-central-1)

Rebuild: `python3 build/build.py`, commit `public/`, Render redeploys automatically.
