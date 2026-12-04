#!/usr/bin/env python3
"""Builds the Fluxiovate website (PHP + MySQL edition) into ../dist.

Editable elements are printed with PHP helpers (t, r_list, r_pairs, ...). Defaults come
from content.py; anything saved in the admin panel (Supabase `content` table) overrides
them, both here at build time and live in the browser (assets/site.js).
Run: python3 build/build.py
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


def IMG(key, label, cls=""):
    reg(key, label, "image", {"url": "", "alt": ""})
    return f"<?= r_image('{key}', '{cls}') ?>"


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


def head_meta(title_php, desc_php, path):
    """title_php / desc_php / path are PHP expressions (path may also be a plain page slug)."""
    path = path if (path.startswith("'") or "$" in path) else php_str(path)
    return (f"<title><?= h({title_php}) ?></title>\n"
            f"<meta name=\"description\" content=\"<?= h({desc_php}) ?>\">\n"
            f"<link rel=\"canonical\" href=\"<?= h(site_url({path})) ?>\">\n"
            f"<meta property=\"og:type\" content=\"website\"><meta property=\"og:site_name\" content=\"Fluxiovate\">\n"
            f"<meta property=\"og:title\" content=\"<?= h({title_php}) ?>\"><meta property=\"og:description\" content=\"<?= h({desc_php}) ?>\">\n"
            f"<meta property=\"og:image\" content=\"<?= h(site_url('assets/og-image.png')) ?>\"><meta property=\"og:url\" content=\"<?= h(site_url({path})) ?>\">\n"
            f"<meta name=\"twitter:card\" content=\"summary_large_image\"><meta name=\"theme-color\" content=\"#111827\">")


def php_str(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


def layout(title_php, body, current="", sector_color="#111827", desc_php=None, path="", pre=""):
    ctx("Site-wide", "Header & footer")
    sub = "".join(f'<a href="{s}.html" style="--c:{SECTORS[s]["color"]}"{" aria-current=page" if current == s else ""}>'
                  f'{T(f"{s}.name", SECTORS[s]["name"], f"{SECTORS[s]['name']}: sector name")}</a>' for s in SECTOR_ORDER)

    def nav(href, label, key):
        cur = ' aria-current="page"' if current == key else ""
        return f'<a href="{href}"{cur}>{label}</a>'

    foot_sectors = "".join(f"<li><a href=\"{s}.html\"><?= t('{s}.name') ?></a></li>" for s in SECTOR_ORDER)
    promise = T("global.promise", "Connecting Capital. Enabling Infrastructure. Delivering Impact.", "Footer promise line", "p", "promise-line")
    descriptor = T("global.descriptor", "Global Infrastructure Advisory | Water | Energy | Data Centres | Logistics", "Footer descriptor", "p")
    hq_name = T("global.hq_entity", "Fluxiovate International Inc.", "HQ company name")
    hq_loc = T("global.hq_location", "Burlington, Ontario, Canada", "HQ location")
    ke_name = T("global.ke_entity", "Fluxiovate International Ltd.", "Africa office company name")
    ke_loc = T("global.ke_location", "Nairobi, Kenya", "Africa office location")
    socials = social_links()
    email = EMAIL()
    desc_php = desc_php or php_str(DEFAULT_DESC)
    return f"""<?php
declare(strict_types=1);
require __DIR__ . '/app/bootstrap.php';
require __DIR__ . '/app/render.php';
{pre}
?><!DOCTYPE html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{head_meta(title_php, desc_php, path)}
<link rel="icon" href="assets/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/site.css?v={ASSET_V}">
</head>
<body style="--sector:{sector_color}">
<a class="skip" href="#main">Skip to content</a>
<header class="site-head">
  <div class="wrap">
    <a class="brand" href="index.html"><img src="assets/fluxiovate-logo.png" alt="Fluxiovate" width="180" height="36"></a>
    <button class="menu-toggle" aria-expanded="false" aria-controls="nav">Menu</button>
    <nav class="nav" id="nav" aria-label="Main">
      {nav("about.html", "About", "about")}
      {nav("services.html", "Services", "services")}
      <div class="has-sub"><button aria-expanded="false"{' class="is-current"' if current in SECTOR_ORDER else ''}>Sectors</button><div class="sub">{sub}</div></div>
      <?php if (articles_on()): ?>{nav("articles.html", "Articles", "articles")}<?php endif; ?>
      {nav("contact.html", "Contact", "contact")}
      <a class="btn" href="contact.html#enquiry">Start a conversation</a>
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
        <img src="assets/fluxiovate-logo.png" alt="Fluxiovate" width="180">
        {promise}
        {descriptor}
        <div class="socials">{socials}</div>
      </div>
      <div><h4>Sectors</h4><ul>{foot_sectors}</ul></div>
      <div><h4>Company</h4><ul><li><a href="about.html">About us</a></li><li><a href="services.html">Services</a></li><?php if (articles_on()): ?><li><a href="articles.html">Articles</a></li><?php endif; ?><li><a href="contact.html">Contact</a></li></ul></div>
      <div><h4>Offices</h4><ul>
        <li><strong>Canada Headquarters</strong><br><span class="muted">{hq_name}<br>{hq_loc}</span></li>
        <li style="margin-top:12px"><strong>Africa Regional Office</strong><br><span class="muted">{ke_name}<br>{ke_loc}</span></li>
        <li style="margin-top:12px">{email}</li></ul></div>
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


def cta_band(key_prefix="global.cta", heading="Let's build the future together",
             text="Whether you are a government agency, utility, investor, developer or infrastructure operator, Fluxiovate is ready to help you plan, finance and deliver transformative projects."):
    lines = "".join(f'<i style="--c:{c}"></i>' for c in LINE_COLORS)
    h = T(f"{key_prefix}.heading", heading, "Call-to-action heading", "h2")
    p = T(f"{key_prefix}.text", text, "Call-to-action text", "p", long=True)
    return f"""<section class="cta-band"><div class="wrap">
  <div>{h}</div>
  <div>{p}<div class="cta-actions"><a class="btn" href="contact.html#enquiry">Start a conversation</a>{EMAIL("btn ghost")}</div></div>
</div><div class="lines">{lines}</div></section>"""


def section_head(key, h2, p, plabel="Section intro"):
    return f'<div class="section-head">{T(key + ".heading", h2, "Section heading", "h2")}{T(key + ".intro", p, plabel, "p", long=True)}</div>'


# ---------------------------------------------------------------- pages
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


def home():
    ctx("Home", "Hero")
    legend = "".join(f"<span style=\"--c:{SECTORS[s]['color']}\"><?= t('{s}.name') ?></span>" for s in SECTOR_ORDER)
    h1 = T("home.hero.heading", "Mastering the flow of tomorrow", "Main heading", "h1")
    lede = T("home.hero.text", "Fluxiovate is a global infrastructure advisory and project development firm. We help governments, utilities, investors and developers plan, finance, develop and optimize critical infrastructure across water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    photo = IMG("home.hero.photo", "Wide photo under the hero (optional)", "band")
    ctx("Home", "Sectors")
    sh1 = section_head("home.sectors", "Four systems that shape modern economies", "Water, energy, digital infrastructure and supply chains depend on each other. We advise across all four, so solutions are practical, integrated and investment-ready.")
    rows = sector_rows()
    ctx("Home", "Promise")
    sh2 = section_head("home.promise", "Connecting capital with infrastructure", "Organizations need more than technical advice. They need a partner who understands investment, policy, engineering, operations, sustainability, risk and implementation.")
    promise = P("home.promise.items", [
        ("Connecting capital", "Structuring projects that attract investors, lenders and development partners, from PPP design to financial close."),
        ("Enabling infrastructure", "Turning ambitious ideas into bankable projects through feasibility, preparation and transaction advisory."),
        ("Delivering impact", "Independent oversight and ESG advisory so projects deliver lasting economic, social and environmental value.")],
        "Three promise columns", "promise", "h3")
    ctx("Home", "Lifecycle")
    sh3 = section_head("home.lifecycle", "With you at every stage of the investment lifecycle", "From the first strategy session to an operating asset, Fluxiovate supports projects through to financial close and beyond.")
    steps = STEPS("home.lifecycle.steps", LIFECYCLE, "Lifecycle stages (in order)")
    ctx("Home", "Who we serve")
    sh4 = section_head("home.serve", "Who we serve", "Public and private organizations investing in the infrastructure their economies depend on.")
    aud = P("home.serve.items", AUDIENCE, "Client types", "audience")
    ctx("Home", "Offices")
    sh5 = section_head("home.offices", "A bridge between global capital and emerging opportunity", "Headquartered in Canada with a regional office in Kenya, Fluxiovate brings international standards and local understanding to every engagement.")
    hq = office_block("home.hq", "Burlington, Canada", "Global headquarters and hub for North American operations.",
                      ["Infrastructure financing advisory", "Renewable energy transactions", "Data centre development support", "Institutional investor engagement"], "global.hq_entity", "Fluxiovate International Inc.")
    ke = office_block("home.ke", "Nairobi, Kenya", "Regional office and gateway to Africa.",
                      ["PPP transactions", "Water utility modernization", "Renewable energy projects", "Development finance initiatives"], "global.ke_entity", "Fluxiovate International Ltd.")
    ctx("Site-wide", "Call to action")
    cta = cta_band()
    body = f"""
<section class="hero">
  {flux_svg()}
  <div class="wrap">
    {h1}{lede}
    <div class="actions"><a class="btn" href="contact.html#enquiry">Start a conversation</a><a class="btn ghost" href="#sectors">See our sectors</a></div>
    <div class="hero-legend" aria-label="Our four sectors">{legend}</div>
  </div>
</section>
<div class="wrap">{photo}</div>
<section class="section alt" id="sectors"><div class="wrap">{sh1}<div class="sectors">{rows}</div></div></section>
<section class="section"><div class="wrap">{sh2}{promise}</div></section>
<section class="section alt"><div class="wrap">{sh3}{steps}<p class="more"><a class="btn ghost" href="services.html">View all services</a></p></div></section>
<section class="section"><div class="wrap">{sh4}{aud}</div></section>
<section class="section alt"><div class="wrap">{sh5}<div class="offices">{hq}<div class="bridge">{bridge_svg()}</div>{ke}</div></div></section>
{cta}"""
    return layout("'Fluxiovate | Global Infrastructure Advisory'", body, "home", path="")


def office_block(key, title, text, items, entity_key, entity_default):
    ent = T(entity_key, entity_default, "Company name")
    return (f'<div class="office"><div class="entity">{ent}</div>{T(key + ".title", title, "Office heading", "h3")}'
            f'{T(key + ".text", text, "Office description", "p", long=True)}{L(key + ".items", items, "What this office leads")}</div>')


def sector_page(key):
    s = SECTORS[key]
    ctx(s["name"], "Hero")
    name = T(f"{key}.name", s["name"], "Sector name", "h1")
    tag = T(f"{key}.tagline", s["tagline"], "Tagline", "p", "tagline")
    sub = T(f"{key}.subtitle", s["title"][0].upper() + s["title"][1:] + ".", "Subtitle", "p", "lede")
    photo = IMG(f"{key}.photo", "Wide photo under the hero (optional)", "band")
    ctx(s["name"], "Introduction")
    mt = T(f"{key}.intro.heading", s["matters_title"], "Heading", "h2")
    callout = T(f"{key}.intro.callout", s["callout"], "Highlighted statement", "p", "callout", long=True)
    intro = T(f"{key}.intro.text1", s["intro"], "First paragraph", "p", "lede ink", long=True)
    intro2 = T(f"{key}.intro.text2", s["intro2"], "Second paragraph", "p", long=True)
    chips = L(f"{key}.intro.chips", s["matters"], "Key points (shown as tags)", "chips")
    side = IMG(f"{key}.intro.photo", "Photo beside the introduction (optional)", "side")
    ctx(s["name"], "Services")
    sh = section_head(f"{key}.services", f"Our {s['name'].lower()} services", "Select a service to see what it covers.")
    svc = S(f"{key}.services.items", s["services"], "Services")
    ctx(s["name"], "Who we work with")
    sh2 = section_head(f"{key}.serve", "Who we work with", "")
    serve = P(f"{key}.serve.items", s["serve"], "Client types", "audience")
    ctx(s["name"], "Why Fluxiovate")
    sh3 = section_head(f"{key}.why", f"Why Fluxiovate {s['name']}", s["vision"])
    why = P(f"{key}.why.items", s["why"], "Reasons", "why")
    others = "".join(f"<a href=\"{o}.html\" style=\"--c:{SECTORS[o]['color']}\"><h4><?= t('{o}.name') ?></h4><p><?= t('{o}.tagline') ?></p></a>"
                     for o in SECTOR_ORDER if o != key)
    ctx(s["name"], "Call to action")
    cta = cta_band(f"{key}.cta", f"Discuss your {s['name'].lower()} project")
    body = f"""
<section class="page-hero">
  {flux_svg(featured=key)}
  <div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / Sectors / <?= t('{key}.name') ?></div>{name}{tag}{sub}</div>
</section>
<div class="wrap">{photo}</div>
<section class="section"><div class="wrap split">
  <div class="kicker">{mt}{callout}</div>
  <div>{intro}{intro2}{chips}{side}</div>
</div></section>
<section class="section alt"><div class="wrap">{sh}{svc}</div></section>
<section class="section"><div class="wrap">{sh2}{serve}</div></section>
<section class="section alt"><div class="wrap">{sh3}{why}</div></section>
<section class="section"><div class="wrap"><div class="section-head"><h2>Part of a connected system</h2><p>Our sectors depend on each other. So does our advice.</p></div><div class="related">{others}</div></div></section>
{cta}"""
    return layout(f"c('{key}.name') . ' | Fluxiovate'", body, key, s["color"], f"c('{key}.short')", key)


def about():
    ctx("About", "Hero")
    h1 = T("about.hero.heading", "About Fluxiovate", "Main heading", "h1")
    tag = T("about.hero.tagline", "Global Infrastructure Advisory. Sustainable Development. Strategic Delivery.", "Tagline", "p", "tagline")
    lede = T("about.hero.text", "A specialized infrastructure advisory, project development and strategic consulting firm operating across North America and Africa.", "Intro text", "p", "lede", long=True)
    photo = IMG("about.photo", "Wide photo under the hero (optional)", "band")
    ctx("About", "Why we exist")
    k1 = T("about.story.heading", "Why we exist", "Heading", "h2")
    k2 = T("about.story.callout", "Fluxiovate is a fusion of flux (movement, transformation, progress) and innovate.", "Highlighted statement", "p", "callout", long=True)
    p1 = T("about.story.text1", "Fluxiovate helps governments, utilities, investors, developers, development finance institutions and private enterprises unlock value from complex infrastructure investments.", "Paragraph 1", "p", "lede ink", long=True)
    p2 = T("about.story.text2", "As infrastructure demands evolve, organizations need more than technical advice. They need strategic partners who understand investment, policy, engineering, operations, sustainability, risk and implementation. Fluxiovate was established to fill that gap.", "Paragraph 2", "p", long=True)
    p3 = T("about.story.text3", "With deep expertise in transaction advisory, public-private partnerships, project preparation, infrastructure finance, project development and operational optimization, we help clients navigate every stage of the investment lifecycle.", "Paragraph 3", "p", long=True)
    ctx("About", "Vision & mission")
    vis = T("about.vision", "To become a trusted global infrastructure advisory and project development partner, helping clients create resilient, sustainable and economically transformative infrastructure systems.", "Vision", "p", long=True)
    mis = T("about.mission", "To help clients transform ambitious infrastructure ideas into bankable, sustainable and operational projects that deliver long-term economic and social impact.", "Mission", "p", long=True)
    ctx("About", "Values")
    vals = P("about.values", [("Integrity", "We maintain the highest ethical and professional standards."), ("Innovation", "We develop practical solutions to complex infrastructure challenges."),
                              ("Excellence", "We pursue exceptional outcomes for our clients and stakeholders."), ("Sustainability", "We support infrastructure that delivers lasting social, economic and environmental benefits."),
                              ("Partnership", "We work collaboratively with public and private sector stakeholders.")], "Values", "values")
    ctx("About", "What makes us different")
    diff = P("about.different", [("Infrastructure-focused expertise", "Unlike general management consultants, we focus exclusively on the infrastructure sectors that drive economic growth."),
                                 ("Integrated perspective", "We understand how water, energy, digital infrastructure, supply chains and financial markets interact."),
                                 ("Transaction advisory experience", "Commercial insight combined with infrastructure expertise to structure projects that attract investors and lenders."),
                                 ("Global best practice, local understanding", "International standards, applied with sensitivity to local regulatory, social and economic realities."),
                                 ("North America and Africa reach", "International expertise with regional market knowledge."),
                                 ("Trusted partner approach", "Operating as an extension of our clients' leadership teams.")], "Differentiators", "why")
    ctx("About", "Offices")
    sh = section_head("about.offices", "Two offices, one bridge", "Together, our offices connect global capital markets with emerging infrastructure opportunities.")
    hq = office_block("about.hq", "Canada Headquarters", "Burlington, Ontario. The strategic hub for North American operations.",
                      ["Infrastructure financing advisory", "Renewable energy transactions", "Data centre development support", "Institutional investor engagement", "Corporate sustainability advisory", "Strategic infrastructure planning"], "global.hq_entity", "Fluxiovate International Inc.")
    ke = office_block("about.ke", "Kenya Regional Office", "Nairobi. Our gateway to Africa.",
                      ["Public-private partnership transactions", "Water utility modernization", "Renewable energy projects", "Infrastructure project preparation", "Development finance initiatives", "Logistics and transportation projects"], "global.ke_entity", "Fluxiovate International Ltd.")
    ctx("Site-wide", "Call to action")
    cta = cta_band()
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / About</div>{h1}{tag}{lede}</div></section>
<div class="wrap">{photo}</div>
<section class="section"><div class="wrap split"><div class="kicker">{k1}{k2}</div><div>{p1}{p2}{p3}</div></div></section>
<section class="section alt"><div class="wrap"><div class="vm"><div><h3>Our vision</h3>{vis}</div><div><h3>Our mission</h3>{mis}</div></div></div></section>
<section class="section"><div class="wrap"><div class="section-head"><h2>Our values</h2><p></p></div>{vals}</div></section>
<section class="section alt"><div class="wrap"><div class="section-head"><h2>What makes Fluxiovate different</h2><p></p></div><div style="--sector:var(--ink)">{diff}</div></div></section>
<section class="section"><div class="wrap">{sh}<div class="offices">{hq}<div class="bridge">{bridge_svg()}</div>{ke}</div></div></section>
{cta}"""
    return layout("'About | Fluxiovate'", body, "about", desc_php="c('about.hero.text')", path="about")


def services():
    ctx("Services", "Hero")
    h1 = T("services.hero.heading", "Advisory from concept to financial close", "Main heading", "h1")
    lede = T("services.hero.text", "Six service lines that apply across water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    ctx("Services", "Service lines")
    svc = S("services.items", CORE_SERVICES, "Service lines")
    ctx("Services", "Sectors")
    sh = section_head("services.sectors", "Applied across four sectors", "Each sector has its own specialist services.")
    rows = sector_rows()
    ctx("Site-wide", "Call to action")
    cta = cta_band()
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / Services</div>{h1}{lede}</div></section>
<section class="section"><div class="wrap">{svc}</div></section>
<section class="section alt"><div class="wrap">{sh}<div class="sectors">{rows}</div></div></section>
{cta}"""
    return layout("'Services | Fluxiovate'", body, "services", desc_php="c('services.hero.text')", path="services")


def contact():
    ctx("Contact", "Hero")
    h1 = T("contact.hero.heading", "Let's build the future together", "Main heading", "h1")
    lede = T("contact.hero.text", "Whether you are a government agency, utility, investor, developer or infrastructure operator, Fluxiovate is ready to help you plan, finance and deliver transformative projects.", "Intro text", "p", "lede", long=True)
    ctx("Contact", "Offices")
    hqd = T("contact.hq.text", "Serving clients across North America and international markets.", "HQ description", "p", long=True)
    ked = T("contact.ke.text", "Serving clients across Africa and emerging markets.", "Africa office description", "p", long=True)
    phone_hq = T("contact.hq.phone", "", "HQ phone (optional)", "p", "phone")
    phone_ke = T("contact.ke.phone", "", "Africa office phone (optional)", "p", "phone")
    ctx("Contact", "Form")
    fh = T("contact.form.heading", "Send an enquiry", "Form heading", "h2")
    fp = T("contact.form.text", "Tell us about your project and the right person will be in touch.", "Form intro", "p", long=True)
    ok = T("contact.form.success", "Thank you. Your enquiry has been sent and we'll be in touch soon.", "Message after sending", "span", long=True)
    opts = "".join(f"<option>{e(x)}</option>" for x in ["Infrastructure advisory", "Transaction advisory", "Project finance", "Public-private partnerships", "Water", "Energy", "Data centres", "Logistics", "Other"])
    orgs = "".join(f"<option>{e(x)}</option>" for x in ["Government agency", "Utility", "Investor or fund", "Development finance institution", "Developer", "Infrastructure operator", "Other"])
    hq_name = T("global.hq_entity", "Fluxiovate International Inc.", "HQ company name", "div", "entity")
    ke_name = T("global.ke_entity", "Fluxiovate International Ltd.", "Africa office company name", "div", "entity")
    hq_loc = T("global.hq_location", "Burlington, Ontario, Canada", "HQ location", "p")
    ke_loc = T("global.ke_location", "Nairobi, Kenya", "Africa office location", "p")
    pre = "$ts = time(); $ts = $ts . '.' . hash_hmac('sha256', (string)$ts, secret());"
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / Contact</div>{h1}{lede}</div></section>
<section class="section">
  <div class="wrap contact-grid">
    <div>
      <div class="contact-card"><h3>Global Headquarters</h3>{hq_name}{hq_loc}{hqd}{phone_hq}</div>
      <div class="contact-card"><h3>Africa Regional Office</h3>{ke_name}{ke_loc}{ked}{phone_ke}</div>
      <div class="contact-card"><h3>General inquiries</h3><p>{EMAIL()}</p></div>
      <?php if (has_social()): ?><div class="contact-card"><h3>Follow Fluxiovate</h3><div class="socials">{social_links()}</div></div><?php endif; ?>
    </div>
    <form class="enquiry" id="enquiry" method="post" action="enquiry.php">
      {fh}{fp}
      <input type="hidden" name="ts" value="<?= h($ts) ?>">
      <div class="two"><div class="field"><label for="f-name">Full name</label><input id="f-name" name="name" autocomplete="name" required maxlength="200"></div>
      <div class="field"><label for="f-org">Organization</label><input id="f-org" name="organization" autocomplete="organization" maxlength="200"></div></div>
      <div class="two"><div class="field"><label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required maxlength="320"></div>
      <div class="field"><label for="f-type">Organization type</label><select id="f-type" name="org_type">{orgs}</select></div></div>
      <div class="field"><label for="f-int">Area of interest</label><select id="f-int" name="interest">{opts}</select></div>
      <div class="field"><label for="f-msg">Project details</label><textarea id="f-msg" name="message" maxlength="5000"></textarea></div>
      <div class="hp" aria-hidden="true"><label for="f-web">Website</label><input id="f-web" name="website" tabindex="-1" autocomplete="off"></div>
      <button class="btn" type="submit">Send enquiry</button>
      <div class="form-status ok<?= isset($_GET['sent']) ? ' show' : '' ?>" role="status" id="form-ok">{ok}</div>
      <div class="form-status err<?= isset($_GET['error']) ? ' show' : '' ?>" role="alert" id="form-err">Your enquiry couldn't be sent. Please try again, or email us at <?= t('global.email') ?>.</div>
    </form>
  </div>
</section>"""
    return layout("'Contact | Fluxiovate'", body, "contact", desc_php="c('contact.hero.text')", path="contact", pre=pre)


def articles_page():
    ctx("Articles", "Page header")
    h1 = T("articles.hero.heading", "Insights", "Main heading", "h1")
    lede = T("articles.hero.text", "Perspectives on infrastructure investment, project finance, public-private partnerships, water, energy, data centres and logistics.", "Intro text", "p", "lede", long=True)
    empty = T("articles.empty", "New articles are on the way. Check back soon.", "Message when there are no articles", "p", long=True)
    pre = """if (!articles_on()) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
$articles = db()->query('SELECT slug, title, excerpt, cover_url, published_at FROM articles WHERE published = 1 ORDER BY published_at DESC')->fetchAll();"""
    body = f"""
<section class="page-hero">{flux_svg()}<div class="wrap"><div class="crumbs"><a href="index.html">Home</a> / Articles</div>{h1}{lede}</div></section>
<section class="section"><div class="wrap">
<?php if (!$articles): ?>{empty}<?php else: ?>
  <div class="article-grid">
  <?php foreach ($articles as $a): ?>
    <a class="article-card" href="<?= h(u('articles/' . $a['slug'])) ?>">
      <?php if ($a['cover_url'] && safe_url($a['cover_url'])): ?><figure class="photo"><img src="<?= h($a['cover_url']) ?>" alt="" loading="lazy"></figure><?php endif; ?>
      <h3><?= h($a['title']) ?></h3><?php if ($a['excerpt']): ?><p><?= h($a['excerpt']) ?></p><?php endif; ?>
      <span class="date"><?= h(fmt_date($a['published_at'])) ?></span>
    </a>
  <?php endforeach; ?>
  </div>
<?php endif; ?>
</div></section>"""
    return layout("'Articles | Fluxiovate'", body, "articles", desc_php="c('articles.hero.text')", path="articles", pre=pre)


def article_page():
    pre = """$slug = (string)($_GET['a'] ?? '');
$st = db()->prepare('SELECT * FROM articles WHERE slug = ? AND published = 1 LIMIT 1'); $st->execute([$slug]);
$art = $st->fetch();
if (!articles_on() || !$art) { http_response_code(404); require __DIR__ . '/404.php'; exit; }"""
    body = """
<article class="article">
  <header class="page-hero article-hero"><div class="wrap narrow"><div class="crumbs"><a href="index.html">Home</a> / <a href="articles.html">Articles</a></div>
    <h1><?= h($art['title']) ?></h1><p class="article-meta"><?= h(fmt_date($art['published_at'])) ?></p></div></header>
  <div class="wrap narrow">
    <?php if ($art['cover_url'] && safe_url($art['cover_url'])): ?><figure class="photo band"><img src="<?= h($art['cover_url']) ?>" alt=""></figure><?php endif; ?>
    <div class="prose"><?= markdown($art['body']) ?></div>
    <p class="more"><a class="btn ghost" href="articles.html">All articles</a></p></div>
</article>"""
    return layout("$art['title'] . ' | Fluxiovate'", body, "articles", desc_php="($art['excerpt'] ?: $art['title'])", path="'articles/' . $art['slug']", pre=pre)


def not_found():
    body = """
<section class="page-hero">""" + flux_svg() + """<div class="wrap"><h1>Page not found</h1>
<p class="lede">The page you're looking for has moved or no longer exists.</p>
<div class="actions" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:28px"><a class="btn" href="index.html">Go to the home page</a><a class="btn ghost" href="contact.html">Contact us</a></div></div></section>"""
    src = layout("'Page not found | Fluxiovate'", body, "", path="")
    # 404 can be included from another page that already loaded the app
    src = src.replace("require __DIR__ . '/app/bootstrap.php';\nrequire __DIR__ . '/app/render.php';",
                      "require_once __DIR__ . '/app/bootstrap.php';\nrequire_once __DIR__ . '/app/render.php';\nif (!headers_sent()) http_response_code(404);")
    return src.replace('<link rel="canonical"', '<meta name="robots" content="noindex"><link rel="canonical"')


# ---------------------------------------------------------------- links
PAGE_SLUGS = {"index": ""}


def fix_links(src):
    """Turn internal .html links into clean URLs that work from any folder depth."""
    def page(m):
        name, frag = m.group(1), m.group(2) or ""
        path = PAGE_SLUGS.get(name, name)
        return f'href="<?= u(\'{path}\') ?>{frag}"'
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
    layout("''", "")                      # register header/footer fields first, under Site-wide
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
    pages["articles"] = articles_page()
    pages["article"] = article_page()
    pages["404"] = not_found()
    for name, src in pages.items():
        (OUT / f"{name}.php").write_text(fix_links(src))
    schema_extra = {"social_platforms": [n for n, u, p in SOCIAL], "social_icons": {n: p for n, u, p in SOCIAL}}
    page_order = ["Site-wide", "Home", "About", "Services"] + [SECTORS[s]["name"] for s in SECTOR_ORDER] + ["Contact", "Articles"]
    schema = sorted(SCHEMA, key=lambda f: page_order.index(f["page"]) if f["page"] in page_order else 99)
    (OUT / "admin" / "schema.json").write_text(json.dumps({"pages": page_order, "fields": schema, **schema_extra}, ensure_ascii=False))
    (OUT / "app" / "defaults.json").write_text(json.dumps({f["key"]: f["default"] for f in SCHEMA}, ensure_ascii=False))
    (OUT / "app" / "social.json").write_text(json.dumps({n: p for n, u, p in SOCIAL}, ensure_ascii=False))
    (OUT / "uploads").mkdir(exist_ok=True)
    og_image()
    print("built", len(pages), "pages,", len(SCHEMA), "editable fields")


if __name__ == "__main__":
    main()
