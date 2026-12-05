#!/usr/bin/env python3
"""Builds the Fluxiovate website (PHP + MySQL edition) into ../dist.

Editable elements are printed with PHP helpers (t, r_list, r_pairs, ...). Their launch
text comes from content.py and this file; anything published in the admin panel is stored
in the MySQL `content` table and overrides it on the live website.
Run: python3 build/build.py   (needs Python 3.9+ and Pillow)
"""
from pathlib import Path
import shutil, html, json, os, re, datetime
from content import SECTORS, SECTOR_ORDER, CORE_SERVICES, AUDIENCE, LIFECYCLE, SOCIAL

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "dist"
PHP_SRC = ROOT / "php"
LINE_COLORS = [SECTORS[k]["color"] for k in SECTOR_ORDER]
ASSET_V = "1"
e = html.escape

# ---------------------------------------------------------------- content registry
SCHEMA, _seen = [], set()
CTX = {"page": "Site-wide", "section": ""}


def ctx(page, section=""):
    CTX["page"], CTX["section"] = page, section


def reg(key, label, typ, default):
    if key not in _seen:
        _seen.add(key)
        SCHEMA.append({"key": key, "label": label, "type": typ, "default": default,
                       "page": CTX["page"], "section": CTX["section"]})
    return default


def T(key, default, label, tag="span", cls="", long=False, attrs=""):
    reg(key, label, "textarea" if long else "text", default)
    c = f' class="{cls}"' if cls else ""
    return f"<{tag}{c}{attrs}><?= t('{key}') ?></{tag}>"


def L(key, default, label, cls="", tag="ul"):
    reg(key, label, "list", default)
    c = f' class="{cls}"' if cls else ""
    return f"<{tag}{c}><?= r_list('{key}') ?></{tag}>"


def P(key, default, label, cls, h="h4"):
    reg(key, label, "pairs", [{"title": a, "text": b} for a, b in default])
    return f"<div class=\"{cls}\"><?= r_pairs('{key}', '{h}') ?></div>"


def STEPS(key, default, label):
    reg(key, label, "pairs", [{"title": a, "text": b} for a, b in default])
    return f"<ol class=\"lifecycle\"><?= r_steps('{key}') ?></ol>"


def S(key, default, label):
    reg(key, label, "services", [{"name": n, "summary": sm, "groups": [{"heading": h, "items": xs} for h, xs in g.items()]} for n, sm, g in default])
    return f"<div class=\"services\"><?= r_services('{key}') ?></div>"


STOCK = {  # free photos (Unsplash licence) downloaded to uploads/stock on the server; replace any time in the admin panel
    "home-band": ("1782422353170-27062d782f40", "Aerial view of a multi-level highway interchange"),
    "about-band": ("1573167507387-6b4b98cb7c13", "Team meeting around a boardroom table"),
    "services-band": ("1721595279388-085728677a50", "Aerial view of a highway curving through green parkland"),
    "water-band": ("1533077162801-86490c593afb", "Aerial view of the settling tanks at a water treatment plant"),
    "water-side": ("1783393208952-5cf06f930c42", "Water treatment facility surrounded by green hills"),
    "energy-band": ("1762381157076-4872b31961e0", "Wind turbines and solar panels across a rural landscape"),
    "energy-side": ("1723640103357-cd8e8f0cd10c", "Wind turbine standing beside a solar farm"),
    "data-centres-band": ("1584169417032-d34e8d805e8b", "Rows of server racks in a data centre hall"),
    "data-centres-side": ("1558494949-ef010cbdcc31", "Network cabling in data centre server racks"),
    "logistics-band": ("1769776297263-27b09268b126", "Container ships and cranes at a busy port"),
    "logistics-side": ("1784914186780-ffe36c79aa29", "Shipping containers stacked on a cargo ship under port cranes"),
}


def stock_json():
    return {n: {"remote": f"https://images.unsplash.com/photo-{pid}?w=1800&q=72&fm=jpg", "preview": f"https://images.unsplash.com/photo-{pid}?w=600&q=60&fm=jpg",
                "alt": alt, "name": f"{n}.jpg", "credit": f"Unsplash photo {pid}"} for n, (pid, alt) in STOCK.items()}


def IMG(key, label, cls="", stock=None):
    reg(key, label, "image", {"url": f"stock:{stock}", "alt": STOCK[stock][1]} if stock else {"url": "", "alt": ""})
    return f"<?= r_image('{key}', '{cls}') ?>"


def TOGGLE(key, label="Show this section on the website"):
    reg(f"show.{key}", label, "toggle", True)


def SEC(key, html):
    """A page section the admin can hide. Register it inside the section's ctx."""
    TOGGLE(key)
    return f"<?php if (section_on('{key}')): ?>{html}<?php endif; ?>"


def B(key, label, text, url, cls="btn"):
    reg(key, label, "button", {"label": text, "url": url})
    return f"<?= r_button('{key}', '{cls}') ?>"


def EMAIL(cls=""):
    reg("global.email", "Public email address", "text", "info@fluxiovate.com")
    return f"<?= r_email('{cls}') ?>"


# ---------------------------------------------------------------- graphics
def flux_svg(featured=None):
    starts = [60, 260, 480, 700]
    paths = []
    for k, y0 in enumerate(starts):
        yb, xb = 372 + k * 16, 456 + k * 16
        d = f"M1020,{y0} C820,{y0} 760,{yb} 600,{yb} C500,{yb} {xb},{yb + 80} {xb},{yb + 200} L{xb},900"
        key = SECTOR_ORDER[k]
        if featured is None:
            stroke, width = LINE_COLORS[k], 9
        elif key == featured:
            stroke, width = LINE_COLORS[k], 12
        else:
            stroke, width = "#D5DAE1", 4
        paths.append(f'<path class="draw" d="{d}" stroke="{stroke}" stroke-width="{width}"/>')
    if featured:
        paths.append(paths.pop(SECTOR_ORDER.index(featured)))
    return f'<div class="flux" aria-hidden="true"><svg viewBox="0 0 1000 900" preserveAspectRatio="xMaxYMid meet">{"".join(paths)}</svg></div>'


def bridge_svg():
    arcs = "".join(f'<path d="M30,{150 - k * 9} C140,{20 - k * 9} 340,{20 - k * 9} 450,{150 - k * 9}" fill="none" stroke="{c}" stroke-width="5" stroke-linecap="round"/>'
                   for k, c in enumerate(LINE_COLORS))
    return f'<svg viewBox="0 0 480 170" aria-hidden="true">{arcs}<circle cx="30" cy="140" r="12" fill="#111827"/><circle cx="450" cy="140" r="12" fill="#111827"/></svg>'


# ---------------------------------------------------------------- shared chrome
def social_links():
    prev = dict(CTX)
    ctx("Site-wide", "Social media")
    reg("global.socials", "Social media links (shown as icons in the footer and on the Contact page)", "socials", [])
    CTX.update(prev)
    return "<?= r_social() ?>"


DEFAULT_DESC = "Fluxiovate is a global infrastructure advisory firm supporting governments, utilities, developers and investors across Water, Energy, Data Centres and Logistics."


SEO_PAGES = []  # filled by layout(): pages with their own SEO settings


def head_meta(pid, title_php, desc_php, path_php):
    return (f"<title><?= h({title_php}) ?></title>\n"
            f"<meta name=\"description\" content=\"<?= h({desc_php}) ?>\">\n"
            f"<?php if (search_hidden() || is_preview()): ?><meta name=\"robots\" content=\"noindex\"><?php endif; ?>\n"
            f"<link rel=\"canonical\" href=\"<?= h(site_url({path_php})) ?>\">\n"
            f"<meta property=\"og:type\" content=\"website\"><meta property=\"og:site_name\" content=\"<?= t('biz.name') ?>\">\n"
            f"<meta property=\"og:title\" content=\"<?= h({title_php}) ?>\"><meta property=\"og:description\" content=\"<?= h({desc_php}) ?>\">\n"
            f"<meta property=\"og:image\" content=\"<?= h(seo_image('{pid}')) ?>\"><meta property=\"og:url\" content=\"<?= h(site_url({path_php})) ?>\">\n"
            f"<meta name=\"twitter:card\" content=\"summary_large_image\"><meta name=\"theme-color\" content=\"#111827\">")


def php_str(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


NAV_ITEMS = [("about", "About"), ("services", "Services"), ("sectors", "Sectors"), ("projects", "Projects"), ("articles", "Articles"), ("contact", "Contact")]


def layout(pid, title_auto, body, current="", sector_color="#111827", desc_auto=None, pre="", seo=None, path_php=None):
    """pid: page id used for SEO, visitor statistics and its web address.
    title_auto / desc_auto: PHP expressions used when no SEO title/description is set.
    seo: (display name, title template, description template) for the SEO settings screen."""
    ctx("Site-wide", "Header & footer")
    sub = "".join(f'<a href="{s}.html" style="--c:{SECTORS[s]["color"]}"{" aria-current=page" if current == s else ""}>'
                  f'{T(f"{s}.name", SECTORS[s]["name"], f"{SECTORS[s]['name']}: sector name")}</a>' for s in SECTOR_ORDER)

    def nav(key):
        cur = ' aria-current="page"' if current == key else ""
        cond = {"projects": "projects_on() && section_on('nav.projects')", "articles": "articles_on() && section_on('nav.articles')"}.get(key, f"section_on('nav.{key}')")
        return f"<?php if ({cond}): ?><a href=\"{key}.html\"{cur}><?= t('nav.{key}.label') ?></a><?php endif; ?>"

    foot_sectors = "".join(f"<li><a href=\"{s}.html\"><?= t('{s}.name') ?></a></li>" for s in SECTOR_ORDER)
    socials = social_links()
    desc_auto = desc_auto or php_str(DEFAULT_DESC)
    if seo:
        SEO_PAGES.append({"id": pid, "name": seo[0], "title_auto": seo[1], "desc_auto": seo[2], "path": "" if pid == "home" else pid})
        title_php, desc_php = f"seo_title('{pid}', {title_auto})", f"seo_desc('{pid}', {desc_auto})"
    else:
        title_php, desc_php = title_auto, desc_auto
    path_php = path_php or (f"slug('{pid}')" if pid in PAGE_IDS else "''")
    sectors_btn = (f"<?php if (section_on('nav.sectors')): ?><div class=\"has-sub\"><button aria-expanded=\"false\"{' class=\"is-current\"' if current in SECTOR_ORDER else ''}>"
                   f"<?= t('nav.sectors.label') ?></button><div class=\"sub\">{sub}</div></div><?php endif; ?>")
    return f"""<?php
declare(strict_types=1);
require_once __DIR__ . '/app/bootstrap.php';
require_once __DIR__ . '/app/render.php';
{pre}
page_start('{pid}');
?><!DOCTYPE html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{head_meta(pid, title_php, desc_php, path_php)}
<link rel="icon" href="<?= h(favicon_url()) ?>">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/site.css?v={ASSET_V}">
</head>
<body style="--sector:{sector_color}">
<?php if (is_preview()): ?><div class="preview-bar">Preview of unpublished changes. Visitors don't see these yet. <a href="<?= h(u('admin/')) ?>">Back to admin</a></div><?php endif; ?>
<a class="skip" href="#main">Skip to content</a>
<header class="site-head">
  <div class="wrap">
    <a class="brand" href="index.html"><img src="<?= h(logo_url()) ?>" alt="<?= t('biz.name') ?>" width="180"></a>
    <button class="menu-toggle" aria-expanded="false" aria-controls="nav">Menu</button>
    <nav class="nav" id="nav" aria-label="Main">
      {nav("about")}{nav("services")}{sectors_btn}{nav("projects")}{nav("articles")}{nav("contact")}
      <?= r_button('nav.cta', 'btn') ?>
    </nav>
  </div>
</header>
<main id="main">
{body}
</main>
<footer class="site-foot">
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <img src="<?= h(logo_url()) ?>" alt="<?= t('biz.name') ?>" width="180">
        <p class="promise-line"><?= t('global.promise') ?></p>
        <p><?= t('global.descriptor') ?></p>
        <div class="socials">{socials}</div>
      </div>
      <div><h4><?= t('nav.sectors.label') ?></h4><ul>{foot_sectors}</ul></div>
      <div><h4>Company</h4><ul><li><a href="about.html"><?= t('nav.about.label') ?></a></li><li><a href="services.html"><?= t('nav.services.label') ?></a></li><?php if (projects_on()): ?><li><a href="projects.html"><?= t('nav.projects.label') ?></a></li><?php endif; ?><?php if (articles_on()): ?><li><a href="articles.html"><?= t('nav.articles.label') ?></a></li><?php endif; ?><li><a href="contact.html"><?= t('nav.contact.label') ?></a></li></ul></div>
      <div><h4>Offices</h4><ul>
        <li><strong>Canada Headquarters</strong><br><span class="muted"><?= t('global.hq_entity') ?><br><?= t('global.hq_location') ?></span></li>
        <li style="margin-top:12px"><strong>Africa Regional Office</strong><br><span class="muted"><?= t('global.ke_entity') ?><br><?= t('global.ke_location') ?></span></li>
        <li style="margin-top:12px">{EMAIL()}</li><?php if (trim((string)c('biz.phone')) !== ''): ?><li><a href="<?= h(tel_href((string)c('biz.phone'))) ?>"><?= t('biz.phone') ?></a></li><?php endif; ?></ul></div>
    </div>
    <div class="foot-base">
      <span>© <?= gmdate('Y') ?> <?= t('global.hq_entity') ?> All rights reserved.</span>
      <a class="made-by" href="https://edgrify.com" target="_blank" rel="noopener">Website by <img src="assets/edgrify-logo.png" alt="Edgrify"></a>
    </div>
  </div>
</footer>
<script src="assets/site.js?v={ASSET_V}" defer></script>
</body>
</html>"""


PAGE_IDS = {"home", "about", "services", "water", "energy", "data-centres", "logistics", "contact", "articles", "projects"}


def register_site_settings():
    """Business information, navigation/footer and SEO fields. Registered first so they get their own admin screens."""
    ctx("Business information", "Business details")
    reg("biz.name", "Business name (used for the logo description and when pages are shared)", "text", "Fluxiovate")
    reg("biz.logo", "Logo (leave empty to use the standard Fluxiovate logo)", "image", {"url": "", "alt": "Fluxiovate"})
    ctx("Business information", "Contact details")
    reg("global.email", "Public email address", "text", "info@fluxiovate.com")
    reg("biz.phone", "Main phone number (optional)", "text", "")
    reg("biz.whatsapp", "WhatsApp number, with country code (optional)", "text", "")
    reg("biz.hours", "Business hours (optional, one line per day or range)", "textarea", "")
    ctx("Business information", "Offices")
    reg("global.hq_entity", "Canada: company name", "text", "Fluxiovate International Inc.")
    reg("global.hq_location", "Canada: city and province", "text", "Burlington, Ontario, Canada")
    reg("contact.hq.phone", "Canada: phone (optional)", "text", "")
    reg("global.ke_entity", "Kenya: company name", "text", "Fluxiovate International Ltd.")
    reg("global.ke_location", "Kenya: city and country", "text", "Nairobi, Kenya")
    reg("contact.ke.phone", "Kenya: phone (optional)", "text", "")
    ctx("Business information", "Google Maps location")
    reg("biz.map", "Address or place to show on a map on the Contact page (leave empty for no map)", "text", "")
    ctx("Business information", "Social media")
    reg("global.socials", "Social media links (shown as icons in the footer and on the Contact page)", "socials", [])
    ctx("Navigation & footer", "Main menu")
    for key, label in NAV_ITEMS:
        reg(f"nav.{key}.label", f"{label}: menu label", "text", label)
        if key not in ("projects", "articles"):
            TOGGLE(f"nav.{key}", f"Show {label} in the menu")
    reg("nav.cta", "Menu button", "button", {"label": "Start a conversation", "url": "contact#enquiry"})
    ctx("Navigation & footer", "Footer")
    reg("global.promise", "Footer promise line", "text", "Connecting Capital. Enabling Infrastructure. Delivering Impact.")
    reg("global.descriptor", "Footer descriptor", "text", "Global Infrastructure Advisory | Water | Energy | Data Centres | Logistics")
    ctx("SEO", "Whole website")
    reg("seo.share_image", "Default image when a page is shared on social media (1200 × 630 recommended)", "image", {"url": "", "alt": ""})
    reg("seo.favicon", "Browser tab icon (favicon): square PNG, at least 64 × 64", "image", {"url": "", "alt": ""})
    for pid, name in [("home", "Home"), ("about", "About"), ("services", "Services"), ("water", "Water"), ("energy", "Energy"), ("data-centres", "Data Centres"),
                      ("logistics", "Logistics"), ("contact", "Contact"), ("projects", "Projects"), ("articles", "Articles")]:
        ctx("SEO", name)
        reg(f"seo.{pid}.title", "Search title (about 50–60 characters; leave empty for the automatic title)", "text", "")
        reg(f"seo.{pid}.desc", "Search description (about 120–160 characters; leave empty for the automatic one)", "textarea", "")
        if pid != "home":
            reg(f"seo.{pid}.slug", "Page web address (lowercase letters, numbers and dashes; leave empty for the standard one)", "text", "")
        reg(f"seo.{pid}.image", "Social sharing image for this page (optional)", "image", {"url": "", "alt": ""})


def cta_band(key_prefix="global.cta", heading="Let's build the future together",
             text="Whether you are a government agency, utility, investor, developer or infrastructure operator, Fluxiovate is ready to help you plan, finance and deliver transformative projects."):
    lines = "".join(f'<i style="--c:{c}"></i>' for c in LINE_COLORS)
    h = T(f"{key_prefix}.heading", heading, "Call-to-action heading", "h2")
    p = T(f"{key_prefix}.text", text, "Call-to-action text", "p", long=True)
    btn = B(f"{key_prefix}.btn", "Call-to-action button", "Start a conversation", "contact#enquiry")
    return f"""<section class="cta-band"><div class="wrap">
  <div>{h}</div>
  <div>{p}<div class="cta-actions">{btn}{EMAIL("btn ghost")}</div></div>
</div><div class="lines">{lines}</div></section>"""


def section_head(key, h2, p, plabel="Section intro"):
    return f'<div class="section-head">{T(key + ".heading", h2, "Section heading", "h2")}{T(key + ".intro", p, plabel, "p", long=True)}</div>'


# ---------------------------------------------------------------- pages
def home():
    ctx("Home", "Hero")
    legend = "".join(f"<span style=\"--c:{SECTORS[s]['color']}\"><?= t('{s}.name') ?></span>" for s in SECTOR_ORDER)
    h1 = T("home.hero.heading", "Mastering the flow of tomorrow", "Main heading", "h1")
    lede = T("home.hero.text", "Fluxiovate is a global infrastructure advisory and project development firm. We help governments, utilities, investors and developers plan, finance, develop and optimize critical infrastructure across water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    b1 = B("home.hero.btn1", "First button", "Start a conversation", "contact#enquiry")
    b2 = B("home.hero.btn2", "Second button", "See our sectors", "#sectors", "btn ghost")
    photo = IMG("home.hero.photo", "Wide photo under the hero", "band", "home-band")
    ctx("Home", "Sectors")
    sh1 = section_head("home.sectors", "Four systems that shape modern economies", "Water, energy, digital infrastructure and supply chains depend on each other. We advise across all four, so solutions are practical, integrated and investment-ready.")
    rows = sector_rows()
    sec1 = SEC("home.sectors", f'<section class="section alt" id="sectors"><div class="wrap">{sh1}<div class="sectors">{rows}</div></div></section>')
    ctx("Home", "Promise")
    sh2 = section_head("home.promise", "Connecting capital with infrastructure", "Organizations need more than technical advice. They need a partner who understands investment, policy, engineering, operations, sustainability, risk and implementation.")
    promise = P("home.promise.items", [
        ("Connecting capital", "Structuring projects that attract investors, lenders and development partners, from PPP design to financial close."),
        ("Enabling infrastructure", "Turning ambitious ideas into bankable projects through feasibility, preparation and transaction advisory."),
        ("Delivering impact", "Independent oversight and ESG advisory so projects deliver lasting economic, social and environmental value.")],
        "Three promise columns", "promise", "h3")
    sec2 = SEC("home.promise", f'<section class="section"><div class="wrap">{sh2}{promise}</div></section>')
    ctx("Home", "Lifecycle")
    sh3 = section_head("home.lifecycle", "With you at every stage of the investment lifecycle", "From the first strategy session to an operating asset, Fluxiovate supports projects through to financial close and beyond.")
    steps = STEPS("home.lifecycle.steps", LIFECYCLE, "Lifecycle stages (in order)")
    lbtn = B("home.lifecycle.btn", "Button", "View all services", "services", "btn ghost")
    sec3 = SEC("home.lifecycle", f'<section class="section alt"><div class="wrap">{sh3}{steps}<p class="more">{lbtn}</p></div></section>')
    ctx("Home", "Who we serve")
    sh4 = section_head("home.serve", "Who we serve", "Public and private organizations investing in the infrastructure their economies depend on.")
    aud = P("home.serve.items", AUDIENCE, "Client types", "audience")
    sec4 = SEC("home.serve", f'<section class="section"><div class="wrap">{sh4}{aud}</div></section>')
    ctx("Home", "Offices")
    sh5 = section_head("home.offices", "A bridge between global capital and emerging opportunity", "Headquartered in Canada with a regional office in Kenya, Fluxiovate brings international standards and local understanding to every engagement.")
    hq = office_block("home.hq", "Burlington, Canada", "Global headquarters and hub for North American operations.",
                      ["Infrastructure financing advisory", "Renewable energy transactions", "Data centre development support", "Institutional investor engagement"], "global.hq_entity")
    ke = office_block("home.ke", "Nairobi, Kenya", "Regional office and gateway to Africa.",
                      ["PPP transactions", "Water utility modernization", "Renewable energy projects", "Development finance initiatives"], "global.ke_entity")
    sec5 = SEC("home.offices", f'<section class="section alt"><div class="wrap">{sh5}<div class="offices">{hq}<div class="bridge">{bridge_svg()}</div>{ke}</div></div></section>')
    ctx("Home", "Call to action")
    TOGGLE("home.cta")
    cta = cta_band()
    body = f"""
<section class="hero">
  {flux_svg()}
  <div class="wrap">
    {h1}{lede}
    <div class="actions">{b1}{b2}</div>
    <div class="hero-legend" aria-label="Our four sectors">{legend}</div>
  </div>
</section>
<div class="wrap">{photo}</div>
{sec1}{sec2}{sec3}{sec4}{sec5}
<?php if (section_on('home.cta')): ?>{cta}<?php endif; ?>"""
    return layout("home", "'Fluxiovate | Global Infrastructure Advisory'", body, "home",
                  seo=("Home", "Fluxiovate | Global Infrastructure Advisory", DEFAULT_DESC))


def office_block(key, title, text, items, entity_key):
    return (f"<div class=\"office\"><div class=\"entity\"><?= t('{entity_key}') ?></div>{T(key + '.title', title, 'Office heading', 'h3')}"
            f"{T(key + '.text', text, 'Office description', 'p', long=True)}{L(key + '.items', items, 'What this office leads')}</div>")


def sector_rows():
    out = []
    for s in SECTOR_ORDER:
        S_ = SECTORS[s]
        ctx(S_["name"], "Hero")
        name = T(f"{s}.name", S_["name"], "Sector name", "h3")
        tag = T(f"{s}.tagline", S_["tagline"], "Tagline", "div", "tag")
        ctx(S_["name"], "Summary (used on Home and Services)")
        short = T(f"{s}.short", S_["short"], "One-sentence summary", "p", long=True)
        out.append(f'<a class="sector-row" href="{s}.html" style="--c:{S_["color"]}"><span class="bar"></span><div>{name}{tag}</div>{short}<span class="go">Explore</span></a>')
    return "".join(out)


def sector_page(key):
    s = SECTORS[key]
    ctx(s["name"], "Hero")
    name = T(f"{key}.name", s["name"], "Sector name", "h1")
    tag = T(f"{key}.tagline", s["tagline"], "Tagline", "p", "tagline")
    sub = T(f"{key}.subtitle", s["title"][0].upper() + s["title"][1:] + ".", "Subtitle", "p", "lede")
    photo = IMG(f"{key}.photo", "Wide photo under the hero", "band", f"{key}-band")
    ctx(s["name"], "Introduction")
    mt = T(f"{key}.intro.heading", s["matters_title"], "Heading", "h2")
    callout = T(f"{key}.intro.callout", s["callout"], "Highlighted statement", "p", "callout", long=True)
    intro = T(f"{key}.intro.text1", s["intro"], "First paragraph", "p", "lede ink", long=True)
    intro2 = T(f"{key}.intro.text2", s["intro2"], "Second paragraph", "p", long=True)
    chips = L(f"{key}.intro.chips", s["matters"], "Key points (shown as tags)", "chips")
    side = IMG(f"{key}.intro.photo", "Photo beside the introduction", "side", f"{key}-side")
    sec_intro = SEC(f"{key}.intro", f'<section class="section"><div class="wrap split"><div class="kicker">{mt}{callout}</div><div>{intro}{intro2}{chips}{side}</div></div></section>')
    ctx(s["name"], "Services")
    sh = section_head(f"{key}.services", f"Our {s['name'].lower()} services", "Select a service to see what it covers.")
    svc = S(f"{key}.services.items", s["services"], "Services")
    sec_svc = SEC(f"{key}.services", f'<section class="section alt"><div class="wrap">{sh}{svc}</div></section>')
    ctx(s["name"], "Who we work with")
    sh2 = section_head(f"{key}.serve", "Who we work with", "")
    serve = P(f"{key}.serve.items", s["serve"], "Client types", "audience")
    sec_serve = SEC(f"{key}.serve", f'<section class="section"><div class="wrap">{sh2}{serve}</div></section>')
    ctx(s["name"], "Why Fluxiovate")
    sh3 = section_head(f"{key}.why", f"Why Fluxiovate {s['name']}", s["vision"])
    why = P(f"{key}.why.items", s["why"], "Reasons", "why")
    sec_why = SEC(f"{key}.why", f'<section class="section alt"><div class="wrap">{sh3}{why}</div></section>')
    others = "".join(f"<a href=\"{o}.html\" style=\"--c:{SECTORS[o]['color']}\"><h4><?= t('{o}.name') ?></h4><p><?= t('{o}.tagline') ?></p></a>"
                     for o in SECTOR_ORDER if o != key)
    ctx(s["name"], "Related sectors")
    sec_rel = SEC(f"{key}.related", f'<section class="section"><div class="wrap"><div class="section-head"><h2>Part of a connected system</h2><p>Our sectors depend on each other. So does our advice.</p></div><div class="related">{others}</div></div></section>')
    ctx(s["name"], "Call to action")
    TOGGLE(f"{key}.cta")
    cta = cta_band(f"{key}.cta", f"Discuss your {s['name'].lower()} project")
    body = f"""
<section class="page-hero">
  {flux_svg(featured=key)}
  <div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <?= t('nav.sectors.label') ?> / <?= t('{key}.name') ?></div>{name}{tag}{sub}</div>
</section>
<div class="wrap">{photo}</div>
{sec_intro}{sec_svc}{sec_serve}{sec_why}{sec_rel}
<?php if (section_on('{key}.cta')): ?>{cta}<?php endif; ?>"""
    return layout(key, f"c('{key}.name') . ' | Fluxiovate'", body, key, s["color"], f"c('{key}.short')",
                  seo=(s["name"], "{" + key + ".name} | Fluxiovate", "{" + key + ".short}"))


def about():
    ctx("About", "Hero")
    h1 = T("about.hero.heading", "About Fluxiovate", "Main heading", "h1")
    tag = T("about.hero.tagline", "Global Infrastructure Advisory. Sustainable Development. Strategic Delivery.", "Tagline", "p", "tagline")
    lede = T("about.hero.text", "A specialized infrastructure advisory, project development and strategic consulting firm operating across North America and Africa.", "Intro text", "p", "lede", long=True)
    photo = IMG("about.photo", "Wide photo under the hero", "band", "about-band")
    ctx("About", "Why we exist")
    k1 = T("about.story.heading", "Why we exist", "Heading", "h2")
    k2 = T("about.story.callout", "Fluxiovate is a fusion of flux (movement, transformation, progress) and innovate.", "Highlighted statement", "p", "callout", long=True)
    p1 = T("about.story.text1", "Fluxiovate helps governments, utilities, investors, developers, development finance institutions and private enterprises unlock value from complex infrastructure investments.", "Paragraph 1", "p", "lede ink", long=True)
    p2 = T("about.story.text2", "As infrastructure demands evolve, organizations need more than technical advice. They need strategic partners who understand investment, policy, engineering, operations, sustainability, risk and implementation. Fluxiovate was established to fill that gap.", "Paragraph 2", "p", long=True)
    p3 = T("about.story.text3", "With deep expertise in transaction advisory, public-private partnerships, project preparation, infrastructure finance, project development and operational optimization, we help clients navigate every stage of the investment lifecycle.", "Paragraph 3", "p", long=True)
    s1 = SEC("about.story", f'<section class="section"><div class="wrap split"><div class="kicker">{k1}{k2}</div><div>{p1}{p2}{p3}</div></div></section>')
    ctx("About", "Vision & mission")
    vis = T("about.vision", "To become a trusted global infrastructure advisory and project development partner, helping clients create resilient, sustainable and economically transformative infrastructure systems.", "Vision", "p", long=True)
    mis = T("about.mission", "To help clients transform ambitious infrastructure ideas into bankable, sustainable and operational projects that deliver long-term economic and social impact.", "Mission", "p", long=True)
    s2 = SEC("about.vm", f'<section class="section alt"><div class="wrap"><div class="vm"><div><h3>Our vision</h3>{vis}</div><div><h3>Our mission</h3>{mis}</div></div></div></section>')
    ctx("About", "Values")
    vals = P("about.values", [("Integrity", "We maintain the highest ethical and professional standards."), ("Innovation", "We develop practical solutions to complex infrastructure challenges."),
                              ("Excellence", "We pursue exceptional outcomes for our clients and stakeholders."), ("Sustainability", "We support infrastructure that delivers lasting social, economic and environmental benefits."),
                              ("Partnership", "We work collaboratively with public and private sector stakeholders.")], "Values", "values")
    s3 = SEC("about.values", f'<section class="section"><div class="wrap"><div class="section-head"><h2>Our values</h2><p></p></div>{vals}</div></section>')
    ctx("About", "What makes us different")
    diff = P("about.different", [("Infrastructure-focused expertise", "Unlike general management consultants, we focus exclusively on the infrastructure sectors that drive economic growth."),
                                 ("Integrated perspective", "We understand how water, energy, digital infrastructure, supply chains and financial markets interact."),
                                 ("Transaction advisory experience", "Commercial insight combined with infrastructure expertise to structure projects that attract investors and lenders."),
                                 ("Global best practice, local understanding", "International standards, applied with sensitivity to local regulatory, social and economic realities."),
                                 ("North America and Africa reach", "International expertise with regional market knowledge."),
                                 ("Trusted partner approach", "Operating as an extension of our clients' leadership teams.")], "Differentiators", "why")
    s4 = SEC("about.different", f'<section class="section alt"><div class="wrap"><div class="section-head"><h2>What makes Fluxiovate different</h2><p></p></div><div style="--sector:var(--ink)">{diff}</div></div></section>')
    ctx("About", "Offices")
    sh = section_head("about.offices", "Two offices, one bridge", "Together, our offices connect global capital markets with emerging infrastructure opportunities.")
    hq = office_block("about.hq", "Canada Headquarters", "Burlington, Ontario. The strategic hub for North American operations.",
                      ["Infrastructure financing advisory", "Renewable energy transactions", "Data centre development support", "Institutional investor engagement", "Corporate sustainability advisory", "Strategic infrastructure planning"], "global.hq_entity")
    ke = office_block("about.ke", "Kenya Regional Office", "Nairobi. Our gateway to Africa.",
                      ["Public-private partnership transactions", "Water utility modernization", "Renewable energy projects", "Infrastructure project preparation", "Development finance initiatives", "Logistics and transportation projects"], "global.ke_entity")
    s5 = SEC("about.offices", f'<section class="section"><div class="wrap">{sh}<div class="offices">{hq}<div class="bridge">{bridge_svg()}</div>{ke}</div></div></section>')
    ctx("About", "Call to action")
    TOGGLE("about.cta")
    cta = cta_band()
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <?= t('nav.about.label') ?></div>{h1}{tag}{lede}</div></section>
<div class="wrap">{photo}</div>
{s1}{s2}{s3}{s4}{s5}
<?php if (section_on('about.cta')): ?>{cta}<?php endif; ?>"""
    return layout("about", "'About | Fluxiovate'", body, "about", desc_auto="c('about.hero.text')", seo=("About", "About | Fluxiovate", "{about.hero.text}"))


def services():
    ctx("Services", "Hero")
    h1 = T("services.hero.heading", "Advisory from concept to financial close", "Main heading", "h1")
    lede = T("services.hero.text", "Six service lines that apply across water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    photo = IMG("services.photo", "Wide photo under the hero", "band", "services-band")
    ctx("Services", "Service lines")
    svc = S("services.items", CORE_SERVICES, "Service lines")
    ctx("Services", "Sectors")
    sh = section_head("services.sectors", "Applied across four sectors", "Each sector has its own specialist services.")
    rows = sector_rows()
    ctx("Services", "Sectors")
    s1 = SEC("services.sectors", f'<section class="section alt"><div class="wrap">{sh}<div class="sectors">{rows}</div></div></section>')
    ctx("Services", "Call to action")
    TOGGLE("services.cta")
    cta = cta_band()
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <?= t('nav.services.label') ?></div>{h1}{lede}</div></section>
<div class="wrap">{photo}</div>
<section class="section"><div class="wrap">{svc}</div></section>
{s1}
<?php if (section_on('services.cta')): ?>{cta}<?php endif; ?>"""
    return layout("services", "'Services | Fluxiovate'", body, "services", desc_auto="c('services.hero.text')", seo=("Services", "Services | Fluxiovate", "{services.hero.text}"))


def contact():
    ctx("Contact", "Hero")
    h1 = T("contact.hero.heading", "Let's build the future together", "Main heading", "h1")
    lede = T("contact.hero.text", "Whether you are a government agency, utility, investor, developer or infrastructure operator, Fluxiovate is ready to help you plan, finance and deliver transformative projects.", "Intro text", "p", "lede", long=True)
    ctx("Contact", "Offices")
    hqd = T("contact.hq.text", "Serving clients across North America and international markets.", "HQ description", "p", long=True)
    ked = T("contact.ke.text", "Serving clients across Africa and emerging markets.", "Africa office description", "p", long=True)
    ctx("Contact", "Form")
    fh = T("contact.form.heading", "Send an enquiry", "Form heading", "h2")
    fp = T("contact.form.text", "Tell us about your project and the right person will be in touch.", "Form intro", "p", long=True)
    ok = T("contact.form.success", "Thank you. Your enquiry has been sent and we'll be in touch soon.", "Message after sending", "span", long=True)
    opts = "".join(f"<option>{e(x)}</option>" for x in ["Infrastructure advisory", "Transaction advisory", "Project finance", "Public-private partnerships", "Water", "Energy", "Data centres", "Logistics", "Other"])
    orgs = "".join(f"<option>{e(x)}</option>" for x in ["Government agency", "Utility", "Investor or fund", "Development finance institution", "Developer", "Infrastructure operator", "Other"])
    pre = "$ts = time(); $ts = $ts . '.' . hash_hmac('sha256', (string)$ts, secret());"
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <?= t('nav.contact.label') ?></div>{h1}{lede}</div></section>
<section class="section">
  <div class="wrap contact-grid">
    <div>
      <div class="contact-card"><h3>Global Headquarters</h3><div class="entity"><?= t('global.hq_entity') ?></div><p><?= t('global.hq_location') ?></p>{hqd}<?= r_phone('contact.hq.phone') ?></div>
      <div class="contact-card"><h3>Africa Regional Office</h3><div class="entity"><?= t('global.ke_entity') ?></div><p><?= t('global.ke_location') ?></p>{ked}<?= r_phone('contact.ke.phone') ?></div>
      <div class="contact-card"><h3>General inquiries</h3><p>{EMAIL()}</p><?= r_phone('biz.phone', 'Phone') ?><?= r_whatsapp() ?></div>
      <?= r_hours() ?>
      <?php if (has_social()): ?><div class="contact-card"><h3>Follow <?= t('biz.name') ?></h3><div class="socials">{social_links()}</div></div><?php endif; ?>
    </div>
    <form class="enquiry" id="enquiry" method="post" action="enquiry.php">
      {fh}{fp}
      <input type="hidden" name="ts" value="<?= h($ts) ?>">
      <div class="two"><div class="field"><label for="f-name">Full name</label><input id="f-name" name="name" autocomplete="name" required maxlength="200"></div>
      <div class="field"><label for="f-org">Organization</label><input id="f-org" name="organization" autocomplete="organization" maxlength="200"></div></div>
      <div class="two"><div class="field"><label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required maxlength="320"></div>
      <div class="field"><label for="f-phone">Phone <small>(optional)</small></label><input id="f-phone" name="phone" type="tel" autocomplete="tel" maxlength="50"></div></div>
      <div class="two"><div class="field"><label for="f-type">Organization type</label><select id="f-type" name="org_type">{orgs}</select></div>
      <div class="field"><label for="f-int">Area of interest</label><select id="f-int" name="interest">{opts}</select></div></div>
      <div class="field"><label for="f-msg">Project details</label><textarea id="f-msg" name="message" maxlength="5000"></textarea></div>
      <div class="hp" aria-hidden="true"><label for="f-web">Website</label><input id="f-web" name="website" tabindex="-1" autocomplete="off"></div>
      <button class="btn" type="submit">Send enquiry</button>
      <div class="form-status ok<?= isset($_GET['sent']) ? ' show' : '' ?>" role="status" id="form-ok">{ok}</div>
      <div class="form-status err<?= isset($_GET['error']) ? ' show' : '' ?>" role="alert" id="form-err">Your enquiry couldn't be sent. Please try again, or email us at <?= t('global.email') ?>.</div>
    </form>
  </div>
</section>
<?= r_map() ?>"""
    return layout("contact", "'Contact | Fluxiovate'", body, "contact", desc_auto="c('contact.hero.text')", pre=pre, seo=("Contact", "Contact | Fluxiovate", "{contact.hero.text}"))


def articles_page():
    ctx("Articles", "Page header")
    h1 = T("articles.hero.heading", "Insights", "Main heading", "h1")
    lede = T("articles.hero.text", "Perspectives on infrastructure investment, project finance, public-private partnerships, water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    empty = T("articles.empty", "New articles are on the way. Check back soon.", "Message when there are no articles", "p", long=True)
    pre = """if (!articles_on()) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
$articles = db()->query('SELECT slug, title, excerpt, cover_url, published_at FROM articles WHERE published = 1 ORDER BY published_at DESC')->fetchAll();"""
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <?= t('nav.articles.label') ?></div>{h1}{lede}</div></section>
<section class="section"><div class="wrap">
<?php if (!$articles): ?>{empty}<?php else: ?>
  <div class="article-grid">
  <?php foreach ($articles as $a): ?>
    <a class="article-card" href="<?= h(u('articles/' . $a['slug'])) ?>">
      <?php if ($a['cover_url'] && img_url($a['cover_url'])): ?><figure class="photo"><img src="<?= h(img_url($a['cover_url'])) ?>" alt="" loading="lazy"></figure><?php endif; ?>
      <h3><?= h($a['title']) ?></h3><?php if ($a['excerpt']): ?><p><?= h($a['excerpt']) ?></p><?php endif; ?>
      <span class="date"><?= h(fmt_date($a['published_at'])) ?></span>
    </a>
  <?php endforeach; ?>
  </div>
<?php endif; ?>
</div></section>"""
    return layout("articles", "'Articles | Fluxiovate'", body, "articles", desc_auto="c('articles.hero.text')", pre=pre, seo=("Articles", "Articles | Fluxiovate", "{articles.hero.text}"))


def article_page():
    pre = """$slug = (string)($_GET['a'] ?? '');
$st = db()->prepare('SELECT * FROM articles WHERE slug = ? AND published = 1 LIMIT 1'); $st->execute([$slug]);
$art = $st->fetch();
if (!articles_on() || !$art) { http_response_code(404); require __DIR__ . '/404.php'; exit; }"""
    body = """
<article class="article">
  <header class="page-hero article-hero"><div class="wrap narrow"><div class="crumbs"><a href="index.html">Home</a> / <a href="articles.html"><?= t('nav.articles.label') ?></a></div>
    <h1><?= h($art['title']) ?></h1><p class="article-meta"><?= h(fmt_date($art['published_at'])) ?></p></div></header>
  <div class="wrap narrow">
    <?php if ($art['cover_url'] && img_url($art['cover_url'])): ?><figure class="photo band"><img src="<?= h(img_url($art['cover_url'])) ?>" alt=""></figure><?php endif; ?>
    <div class="prose"><?= markdown($art['body']) ?></div>
    <p class="more"><a class="btn ghost" href="articles.html">All articles</a></p></div>
</article>"""
    return layout("article", "$art['title'] . ' | Fluxiovate'", body, "articles", desc_auto="($art['excerpt'] ?: $art['title'])", pre=pre, path_php="'articles/' . $art['slug']")


def projects_page():
    ctx("Projects", "Page header")
    h1 = T("projects.hero.heading", "Projects", "Main heading", "h1")
    lede = T("projects.hero.text", "A selection of infrastructure engagements across water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    empty = T("projects.empty", "Project case studies are coming soon.", "Message when there are no projects", "p", long=True)
    ctx("Projects", "Call to action")
    TOGGLE("projects.cta")
    cta = cta_band()
    chips = "".join(f"<a href=\"?sector={s}\" style=\"--c:{SECTORS[s]['color']}\"<?= $sector === '{s}' ? ' aria-current=\"true\"' : '' ?>><?= t('{s}.name') ?></a>" for s in SECTOR_ORDER)
    pre = """if (!projects_on()) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
$sector = (string)($_GET['sector'] ?? '');
$sectors = ['water' => '#7AA32A', 'energy' => '#D95B1A', 'data-centres' => '#4285D8', 'logistics' => '#111827'];
if (!isset($sectors[$sector])) $sector = '';
$st = db()->prepare('SELECT slug, title, sector, location, status, year, summary, cover_url FROM projects WHERE published = 1' . ($sector ? ' AND sector = ?' : '') . ' ORDER BY sort, updated_at DESC');
$st->execute($sector ? [$sector] : []);
$projects = $st->fetchAll();"""
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <?= t('nav.projects.label') ?></div>{h1}{lede}</div></section>
<section class="section"><div class="wrap">
  <nav class="chips filter" aria-label="Filter by sector"><a href="?"<?= $sector === '' ? ' aria-current="true"' : '' ?>>All</a>{chips}</nav>
<?php if (!$projects): ?>{empty}<?php else: ?>
  <div class="project-grid">
  <?php foreach ($projects as $p): ?>
    <a class="project-card" href="<?= h(u('projects/' . $p['slug'])) ?>" style="--c:<?= h($sectors[$p['sector']] ?? '#111827') ?>">
      <?php if ($p['cover_url'] && img_url($p['cover_url'])): ?><figure class="photo"><img src="<?= h(img_url($p['cover_url'])) ?>" alt="" loading="lazy"></figure><?php endif; ?>
      <?php if ($p['sector'] && isset($sectors[$p['sector']])): ?><span class="sector-tag"><?= t($p['sector'] . '.name') ?></span><?php endif; ?>
      <h3><?= h($p['title']) ?></h3>
      <p class="meta"><?= h(implode(' · ', array_filter([$p['location'], $p['year'], $p['status']]))) ?></p>
      <?php if ($p['summary']): ?><p><?= h($p['summary']) ?></p><?php endif; ?>
    </a>
  <?php endforeach; ?>
  </div>
<?php endif; ?>
</div></section>
<?php if (section_on('projects.cta')): ?>{cta}<?php endif; ?>"""
    return layout("projects", "'Projects | Fluxiovate'", body, "projects", desc_auto="c('projects.hero.text')", pre=pre, seo=("Projects", "Projects | Fluxiovate", "{projects.hero.text}"))


def project_page():
    pre = """$st = db()->prepare('SELECT * FROM projects WHERE slug = ? AND published = 1 LIMIT 1'); $st->execute([(string)($_GET['p'] ?? '')]);
$pr = $st->fetch();
if (!projects_on() || !$pr) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
$sectors = ['water' => '#7AA32A', 'energy' => '#D95B1A', 'data-centres' => '#4285D8', 'logistics' => '#111827'];
$gallery = array_values(array_filter(array_map(fn($g) => is_array($g) ? ['url' => img_url((string)($g['url'] ?? '')), 'alt' => (string)($g['alt'] ?? '')] : null, json_decode((string)$pr['gallery'], true) ?: []), fn($g) => $g && $g['url'] !== ''));
$facts = array_filter(['Client' => $pr['client'], 'Location' => $pr['location'], 'Sector' => ($pr['sector'] && isset($sectors[$pr['sector']])) ? c($pr['sector'] . '.name') : null, 'Status' => $pr['status'], 'Year' => $pr['year'], 'Value' => $pr['value']]);"""
    body = """
<article class="project" style="--sector:<?= h($sectors[$pr['sector']] ?? '#111827') ?>">
  <header class="page-hero article-hero"><div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / <a href="projects.html"><?= t('nav.projects.label') ?></a></div>
    <h1><?= h($pr['title']) ?></h1><?php if ($pr['summary']): ?><p class="lede"><?= h($pr['summary']) ?></p><?php endif; ?></div></header>
  <div class="wrap">
    <?php if ($pr['cover_url'] && img_url($pr['cover_url'])): ?><figure class="photo band"><img src="<?= h(img_url($pr['cover_url'])) ?>" alt=""></figure><?php endif; ?>
    <div class="project-body">
      <?php if ($facts): ?><dl class="facts"><?php foreach ($facts as $k => $v): ?><dt><?= h($k) ?></dt><dd><?= h((string)$v) ?></dd><?php endforeach; ?></dl><?php endif; ?>
      <div class="prose"><?= markdown((string)$pr['body']) ?></div>
    </div>
    <?php if ($gallery): ?><div class="gallery"><?php foreach ($gallery as $g): ?><figure class="photo"><a href="<?= h($g['url']) ?>" target="_blank" rel="noopener"><img src="<?= h($g['url']) ?>" alt="<?= h($g['alt']) ?>" loading="lazy"></a></figure><?php endforeach; ?></div><?php endif; ?>
    <p class="more"><a class="btn ghost" href="projects.html">All projects</a></p>
  </div>
</article>"""
    return layout("project", "$pr['title'] . ' | Fluxiovate'", body, "projects", desc_auto="($pr['summary'] ?: $pr['title'])", pre=pre, path_php="'projects/' . $pr['slug']")


def not_found():
    body = """
<section class="page-hero">""" + flux_svg() + """<div class="wrap"><h1>Page not found</h1>
<p class="lede">The page you're looking for has moved or no longer exists.</p>
<div class="actions" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:28px"><a class="btn" href="index.html">Go to the home page</a><a class="btn ghost" href="contact.html">Contact us</a></div></div></section>"""
    src = layout("404", "'Page not found | Fluxiovate'", body, "")
    src = src.replace("page_start('404');", "if (!headers_sent()) http_response_code(404);")
    return src.replace('<link rel="canonical"', '<meta name="robots" content="noindex"><link rel="canonical"')


# ---------------------------------------------------------------- links
def fix_links(src):
    """Internal .html links become page addresses (which follow any custom address set in SEO settings)."""
    def page(m):
        name, frag = m.group(1), m.group(2) or ""
        pid = "home" if name == "index" else name
        if pid in PAGE_IDS:
            return f'href="<?= h(page_url(\'{pid}\')) ?>{frag}"'
        return f'href="<?= u(\'{name}\') ?>{frag}"'
    src = re.sub(r'href="([a-z0-9-]+)\.html(#[^"]*)?"', page, src)
    src = src.replace('action="enquiry.php"', 'action="<?= u(\'enquiry.php\') ?>"')
    src = re.sub(r'(src|href)="assets/', lambda m: m.group(1) + "=\"<?= u('assets/') ?>", src)
    return src


# ---------------------------------------------------------------- build
def og_image():
    from PIL import Image, ImageDraw
    W, H = 1200, 630
    im = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(im)
    for k, c in enumerate(LINE_COLORS):
        y = 470 + k * 26
        d.rectangle((0, y, W, y + 14), fill=c)
    logo = Image.open(ROOT / "assets" / "fluxiovate-logo.png").convert("RGBA")
    w = 760; logo = logo.resize((w, int(logo.height * w / logo.width)))
    im.paste(logo, ((W - w) // 2, 170), logo)
    im.save(OUT / "assets" / "og-image.png", optimize=True)


def main():
    global ASSET_V
    ASSET_V = str(int(datetime.datetime.now().timestamp()))
    register_site_settings()
    layout("x", "''", "")                 # register header fields under Site-wide
    SEO_PAGES.clear()
    ctx("Site-wide", "Call to action"); cta_band()
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ROOT / "assets", OUT / "assets", ignore=shutil.ignore_patterns("supabase.min.js"))
    shutil.copytree(PHP_SRC, OUT, dirs_exist_ok=True)
    shutil.copy(ROOT / "admin" / "admin.css", OUT / "admin" / "admin.css")
    pages = {"index": home(), "about": about(), "services": services()}
    for k in SECTOR_ORDER:
        pages[k] = sector_page(k)
    pages["contact"] = contact()
    pages["projects"] = projects_page()
    pages["project"] = project_page()
    pages["articles"] = articles_page()
    pages["article"] = article_page()
    pages["404"] = not_found()
    for name, src in pages.items():
        (OUT / f"{name}.php").write_text(fix_links(src))
    special = ["Business information", "Navigation & footer", "SEO"]
    page_order = ["Site-wide", "Home", "About", "Services"] + [SECTORS[s]["name"] for s in SECTOR_ORDER] + ["Contact", "Projects", "Articles"] + special
    schema = sorted(SCHEMA, key=lambda f: page_order.index(f["page"]) if f["page"] in page_order else 99)
    extra = {"social_platforms": [n for n, u, p in SOCIAL], "social_icons": {n: p for n, u, p in SOCIAL}, "special": special,
             "seo_pages": SEO_PAGES, "stock": {k: v["preview"] for k, v in stock_json().items()},
             "sectors": [{"id": s, "name": SECTORS[s]["name"], "color": SECTORS[s]["color"]} for s in SECTOR_ORDER]}
    (OUT / "admin" / "schema.json").write_text(json.dumps({"pages": page_order, "fields": schema, **extra}, ensure_ascii=False))
    (OUT / "app" / "defaults.json").write_text(json.dumps({f["key"]: f["default"] for f in SCHEMA}, ensure_ascii=False))
    (OUT / "app" / "social.json").write_text(json.dumps({n: p for n, u, p in SOCIAL}, ensure_ascii=False))
    (OUT / "app" / "stock.json").write_text(json.dumps(stock_json(), ensure_ascii=False))
    (OUT / "uploads").mkdir(exist_ok=True)
    og_image()
    print("built", len(pages), "pages,", len(SCHEMA), "editable fields,", len(SEO_PAGES), "SEO pages")


if __name__ == "__main__":
    main()
