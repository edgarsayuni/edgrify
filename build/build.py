#!/usr/bin/env python3
"""Builds the Fluxiovate UI preview into ../public. Run: python3 build.py"""
from pathlib import Path
import shutil, html
from content import SECTORS, SECTOR_ORDER, CORE_SERVICES, AUDIENCE, LIFECYCLE, SOCIAL

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public"
LINE_COLORS = [SECTORS[k]["color"] for k in SECTOR_ORDER]
e = html.escape


def flux_svg(featured=None, cls="draw"):
    """Four sector lines entering from the right and braiding into one bundle."""
    starts = [60, 260, 480, 700]
    paths = []
    for k, y0 in enumerate(starts):
        yb = 372 + k * 16
        xb = 456 + k * 16
        d = (f"M1020,{y0} C820,{y0} 760,{yb} 600,{yb} "
             f"C500,{yb} {xb},{yb + 80} {xb},{yb + 200} L{xb},900")
        key = SECTOR_ORDER[k]
        if featured is None:
            stroke, width, op = LINE_COLORS[k], 9, 1
        elif key == featured:
            stroke, width, op = LINE_COLORS[k], 12, 1
        else:
            stroke, width, op = "#D5DAE1", 4, 1
        paths.append(f'<path class="{cls}" d="{d}" stroke="{stroke}" stroke-width="{width}" opacity="{op}"/>')
    # draw the featured line last so it sits on top
    if featured:
        i = SECTOR_ORDER.index(featured)
        paths.append(paths.pop(i))
    return f'<div class="flux" aria-hidden="true"><svg viewBox="0 0 1000 900" preserveAspectRatio="xMaxYMid meet">{"".join(paths)}</svg></div>'


def bridge_svg():
    arcs = []
    for k, c in enumerate(LINE_COLORS):
        off = k * 9
        arcs.append(f'<path d="M30,{150 - off} C140,{20 - off} 340,{20 - off} 450,{150 - off}" fill="none" stroke="{c}" stroke-width="5" stroke-linecap="round"/>')
    dots = '<circle cx="30" cy="140" r="12" fill="#111827"/><circle cx="450" cy="140" r="12" fill="#111827"/>'
    return f'<svg viewBox="0 0 480 170" aria-hidden="true">{"".join(arcs)}{dots}</svg>'


def social_links():
    return "".join(
        f'<a href="{u}" target="_blank" rel="noopener" aria-label="Fluxiovate on {n}"><svg viewBox="0 0 24 24" aria-hidden="true">{p}</svg></a>'
        for n, u, p in SOCIAL)


def layout(title, body, current="", sector_color="#111827", description=""):
    sub = "".join(
        f'<a href="{s}.html" style="--c:{SECTORS[s]["color"]}"{" aria-current=page" if current == s else ""}>{e(SECTORS[s]["name"])}</a>'
        for s in SECTOR_ORDER)

    def nav(href, label, key):
        cur = ' aria-current="page"' if current == key else ""
        return f'<a href="{href}"{cur}>{label}</a>'

    sectors_cur = current in SECTOR_ORDER
    foot_sectors = "".join(f'<li><a href="{s}.html">{e(SECTORS[s]["name"])}</a></li>' for s in SECTOR_ORDER)
    return f"""<!DOCTYPE html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{e(title)}</title>
<meta name="description" content="{e(description or 'Fluxiovate is a global infrastructure advisory firm supporting governments, utilities, developers and investors across Water, Energy, Data Centres and Logistics.')}">
<link rel="icon" href="assets/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/site.css">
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
      <div class="has-sub"><button aria-expanded="false" {'style="box-shadow: inset 0 -3px 0 var(--sector); border-radius:0"' if sectors_cur else ''}>Sectors</button><div class="sub">{sub}</div></div>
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
        <p class="promise-line">Connecting Capital. Enabling Infrastructure. Delivering Impact.</p>
        <p>Global Infrastructure Advisory | Water | Energy | Data Centres | Logistics</p>
        <div class="socials">{social_links()}</div>
      </div>
      <div><h4>Sectors</h4><ul>{foot_sectors}</ul></div>
      <div><h4>Company</h4><ul><li><a href="about.html">About us</a></li><li><a href="services.html">Services</a></li><li><a href="contact.html">Contact</a></li></ul></div>
      <div><h4>Offices</h4><ul>
        <li><strong>Canada Headquarters</strong><br><span style="color:var(--slate)">Fluxiovate International Inc.<br>Burlington, Ontario, Canada</span></li>
        <li style="margin-top:12px"><strong>Africa Regional Office</strong><br><span style="color:var(--slate)">Fluxiovate International Ltd.<br>Nairobi, Kenya</span></li>
        <li style="margin-top:12px"><a href="mailto:info@fluxiovate.com">info@fluxiovate.com</a></li></ul></div>
    </div>
    <div class="foot-base">
      <span>© 2026 Fluxiovate International Inc. All rights reserved.</span>
      <a class="made-by" href="https://edgrify.com" target="_blank" rel="noopener">Website design preview by <img src="assets/edgrify-logo.png" alt="Edgrify"></a>
    </div>
  </div>
</footer>
<script>
  const t = document.querySelector('.menu-toggle'), n = document.getElementById('nav');
  t.addEventListener('click', () => {{ const o = n.classList.toggle('open'); t.setAttribute('aria-expanded', o); }});
  document.querySelectorAll('.has-sub > button').forEach(b => b.addEventListener('click', () => {{
    const o = b.parentElement.classList.toggle('open'); b.setAttribute('aria-expanded', o); }}));
</script>
</body>
</html>"""


def cta_band(heading="Let's build the future together",
             text="Whether you are a government agency, utility, investor, developer or infrastructure operator, Fluxiovate is ready to help you plan, finance and deliver transformative projects."):
    lines = "".join(f'<i style="--c:{c}"></i>' for c in LINE_COLORS)
    return f"""<section class="cta-band"><div class="wrap">
  <div><h2>{e(heading)}</h2></div>
  <div><p>{e(text)}</p><div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:22px"><a class="btn" href="contact.html#enquiry">Start a conversation</a><a class="btn ghost" href="mailto:info@fluxiovate.com">info@fluxiovate.com</a></div></div>
</div><div class="lines">{lines}</div></section>"""


def service_list(items):
    rows = []
    for i, (name, sub, groups) in enumerate(items):
        cols = "".join(f'<div><h4>{e(h)}</h4><ul>{"".join(f"<li>{e(x)}</li>" for x in xs)}</ul></div>' for h, xs in groups.items())
        rows.append(f"""<details class="service"{' open' if i == 0 else ''}>
  <summary><div><h3>{e(name)}</h3><div class="sub">{e(sub)}</div></div><span class="plus" aria-hidden="true"></span></summary>
  <div class="body">{cols}</div>
</details>""")
    return f'<div class="services">{"".join(rows)}</div>'


# ---------- Home ----------
def home():
    legend = "".join(f'<span style="--c:{SECTORS[s]["color"]}">{e(SECTORS[s]["name"])}</span>' for s in SECTOR_ORDER)
    rows = "".join(f"""<a class="sector-row" href="{s}.html" style="--c:{SECTORS[s]['color']}">
  <span class="bar"></span>
  <div><h3>{e(SECTORS[s]['name'])}</h3><div class="tag">{e(SECTORS[s]['tagline'])}</div></div>
  <p>{e(SECTORS[s]['short'])}</p>
  <span class="go">Explore {e(SECTORS[s]['name'].lower())}</span>
</a>""" for s in SECTOR_ORDER)
    stages = "".join(f"<li><h4>{e(a)}</h4><p>{e(b)}</p></li>" for a, b in LIFECYCLE)
    aud = "".join(f"<div><h4>{e(a)}</h4><p>{e(b)}</p></div>" for a, b in AUDIENCE)
    body = f"""
<section class="hero">
  {flux_svg()}
  <div class="wrap">
    <h1>Mastering the flow of tomorrow</h1>
    <p class="lede">Fluxiovate is a global infrastructure advisory and project development firm. We help governments, utilities, investors and developers plan, finance, develop and optimize critical infrastructure across water, energy, data centres and logistics.</p>
    <div class="actions"><a class="btn" href="contact.html#enquiry">Start a conversation</a><a class="btn ghost" href="#sectors">See our sectors</a></div>
    <div class="hero-legend" aria-label="Our four sectors">{legend}</div>
  </div>
</section>

<section class="section alt" id="sectors">
  <div class="wrap">
    <div class="section-head"><h2>Four systems that shape modern economies</h2><p>Water, energy, digital infrastructure and supply chains depend on each other. We advise across all four, so solutions are practical, integrated and investment-ready.</p></div>
    <div class="sectors">{rows}</div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="section-head"><h2>Connecting capital with infrastructure</h2><p>Organizations need more than technical advice. They need a partner who understands investment, policy, engineering, operations, sustainability, risk and implementation.</p></div>
    <div class="promise">
      <div><h3>Connecting capital</h3><p>Structuring projects that attract investors, lenders and development partners, from PPP design to financial close.</p></div>
      <div><h3>Enabling infrastructure</h3><p>Turning ambitious ideas into bankable projects through feasibility, preparation and transaction advisory.</p></div>
      <div><h3>Delivering impact</h3><p>Independent oversight and ESG advisory so projects deliver lasting economic, social and environmental value.</p></div>
    </div>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <div class="section-head"><h2>With you at every stage of the investment lifecycle</h2><p>From the first strategy session to an operating asset, Fluxiovate supports projects through to financial close and beyond.</p></div>
    <ol class="lifecycle">{stages}</ol>
    <p style="margin-top:40px"><a class="btn ghost" href="services.html">View all services</a></p>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="section-head"><h2>Who we serve</h2><p>Public and private organizations investing in the infrastructure their economies depend on.</p></div>
    <div class="audience">{aud}</div>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <div class="section-head"><h2>A bridge between global capital and emerging opportunity</h2><p>Headquartered in Canada with a regional office in Kenya, Fluxiovate brings international standards and local understanding to every engagement.</p></div>
    <div class="offices">
      <div class="office"><div class="entity">Fluxiovate International Inc.</div><h3>Burlington, Canada</h3><p>Global headquarters and hub for North American operations.</p><ul><li>Infrastructure financing advisory</li><li>Renewable energy transactions</li><li>Data centre development support</li><li>Institutional investor engagement</li></ul></div>
      <div class="bridge">{bridge_svg()}</div>
      <div class="office"><div class="entity">Fluxiovate International Ltd.</div><h3>Nairobi, Kenya</h3><p>Regional office and gateway to Africa.</p><ul><li>PPP transactions</li><li>Water utility modernization</li><li>Renewable energy projects</li><li>Development finance initiatives</li></ul></div>
    </div>
  </div>
</section>
{cta_band()}"""
    return layout("Fluxiovate | Global Infrastructure Advisory", body, "home")


# ---------- Sector pages ----------
def sector_page(key):
    s = SECTORS[key]
    chips = "".join(f"<li>{e(m)}</li>" for m in s["matters"])
    serve = "".join(f"<div><h4>{e(a)}</h4><p>{e(b)}</p></div>" for a, b in s["serve"])
    why = "".join(f"<div><h4>{e(a)}</h4><p>{e(b)}</p></div>" for a, b in s["why"])
    others = "".join(f"""<a href="{o}.html" style="--c:{SECTORS[o]['color']}"><h4>{e(SECTORS[o]['name'])}</h4><p>{e(SECTORS[o]['tagline'])}</p></a>"""
                     for o in SECTOR_ORDER if o != key)
    body = f"""
<section class="page-hero">
  {flux_svg(featured=key)}
  <div class="wrap">
    <div class="crumbs"><a href="index.html">Home</a> / Sectors / {e(s['name'])}</div>
    <h1>{e(s['name'])}</h1>
    <p class="tagline">{e(s['tagline'])}</p>
    <p class="lede">{e(s['title'][0].upper() + s['title'][1:])}.</p>
  </div>
</section>

<section class="section">
  <div class="wrap split">
    <div class="kicker"><h2>{e(s['matters_title'])}</h2><p class="callout">{e(s['callout'])}</p></div>
    <div><p class="lede" style="color:var(--ink)">{e(s['intro'])}</p><p>{e(s['intro2'])}</p><ul class="chips">{chips}</ul></div>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <div class="section-head"><h2>Our {e(s['name'].lower())} services</h2><p>Select a service to see what it covers.</p></div>
    {service_list(s['services'])}
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="section-head"><h2>Who we work with</h2><p></p></div>
    <div class="audience">{serve}</div>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <div class="section-head"><h2>Why Fluxiovate {e(s['name'])}</h2><p>{e(s['vision'])}</p></div>
    <div class="why">{why}</div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="section-head"><h2>Part of a connected system</h2><p>Our sectors depend on each other. So does our advice.</p></div>
    <div class="related">{others}</div>
  </div>
</section>
{cta_band(f"Discuss your {s['name'].lower()} project")}"""
    return layout(f"{s['name']} | Fluxiovate", body, key, s["color"], s["short"])


# ---------- About ----------
def about():
    values = [("Integrity", "We maintain the highest ethical and professional standards."), ("Innovation", "We develop practical solutions to complex infrastructure challenges."),
              ("Excellence", "We pursue exceptional outcomes for our clients and stakeholders."), ("Sustainability", "We support infrastructure that delivers lasting social, economic and environmental benefits."),
              ("Partnership", "We work collaboratively with public and private sector stakeholders.")]
    vals = "".join(f"<div><h4>{a}</h4><p>{b}</p></div>" for a, b in values)
    diff = [("Infrastructure-focused expertise", "Unlike general management consultants, we focus exclusively on the infrastructure sectors that drive economic growth."),
            ("Integrated perspective", "We understand how water, energy, digital infrastructure, supply chains and financial markets interact."),
            ("Transaction advisory experience", "Commercial insight combined with infrastructure expertise to structure projects that attract investors and lenders."),
            ("Global best practice, local understanding", "International standards, applied with sensitivity to local regulatory, social and economic realities."),
            ("North America and Africa reach", "International expertise with regional market knowledge."),
            ("Trusted partner approach", "Operating as an extension of our clients' leadership teams.")]
    d = "".join(f"<div><h4>{a}</h4><p>{b}</p></div>" for a, b in diff)
    body = f"""
<section class="page-hero">
  {flux_svg()}
  <div class="wrap">
    <div class="crumbs"><a href="index.html">Home</a> / About</div>
    <h1>About Fluxiovate</h1>
    <p class="tagline">Global Infrastructure Advisory. Sustainable Development. Strategic Delivery.</p>
    <p class="lede">A specialized infrastructure advisory, project development and strategic consulting firm operating across North America and Africa.</p>
  </div>
</section>
<section class="section">
  <div class="wrap split">
    <div class="kicker"><h2>Why we exist</h2><p class="callout">Fluxiovate is a fusion of flux (movement, transformation, progress) and innovate.</p></div>
    <div>
      <p class="lede" style="color:var(--ink)">Fluxiovate helps governments, utilities, investors, developers, development finance institutions and private enterprises unlock value from complex infrastructure investments.</p>
      <p>As infrastructure demands evolve, organizations need more than technical advice. They need strategic partners who understand investment, policy, engineering, operations, sustainability, risk and implementation. Fluxiovate was established to fill that gap.</p>
      <p>With deep expertise in transaction advisory, public-private partnerships, project preparation, infrastructure finance, project development and operational optimization, we help clients navigate every stage of the investment lifecycle.</p>
    </div>
  </div>
</section>
<section class="section alt">
  <div class="wrap">
    <div class="vm">
      <div><h3>Our vision</h3><p>To become a trusted global infrastructure advisory and project development partner, helping clients create resilient, sustainable and economically transformative infrastructure systems.</p></div>
      <div><h3>Our mission</h3><p>To help clients transform ambitious infrastructure ideas into bankable, sustainable and operational projects that deliver long-term economic and social impact.</p></div>
    </div>
  </div>
</section>
<section class="section">
  <div class="wrap">
    <div class="section-head"><h2>Our values</h2><p></p></div>
    <div class="values">{vals}</div>
  </div>
</section>
<section class="section alt">
  <div class="wrap">
    <div class="section-head"><h2>What makes Fluxiovate different</h2><p></p></div>
    <div class="why" style="--sector:var(--ink)">{d}</div>
  </div>
</section>
<section class="section">
  <div class="wrap">
    <div class="section-head"><h2>Two offices, one bridge</h2><p>Together, our offices connect global capital markets with emerging infrastructure opportunities.</p></div>
    <div class="offices">
      <div class="office"><div class="entity">Fluxiovate International Inc.</div><h3>Canada Headquarters</h3><p>Burlington, Ontario. The strategic hub for North American operations.</p><ul><li>Infrastructure financing advisory</li><li>Renewable energy transactions</li><li>Data centre development support</li><li>Institutional investor engagement</li><li>Corporate sustainability advisory</li><li>Strategic infrastructure planning</li></ul></div>
      <div class="bridge">{bridge_svg()}</div>
      <div class="office"><div class="entity">Fluxiovate International Ltd.</div><h3>Kenya Regional Office</h3><p>Nairobi. Our gateway to Africa.</p><ul><li>Public-private partnership transactions</li><li>Water utility modernization</li><li>Renewable energy projects</li><li>Infrastructure project preparation</li><li>Development finance initiatives</li><li>Logistics and transportation projects</li></ul></div>
    </div>
  </div>
</section>
{cta_band()}"""
    return layout("About | Fluxiovate", body, "about")


# ---------- Services ----------
def services():
    rows = "".join(f"""<a class="sector-row" href="{s}.html" style="--c:{SECTORS[s]['color']}"><span class="bar"></span><div><h3>{e(SECTORS[s]['name'])}</h3><div class="tag">{e(SECTORS[s]['tagline'])}</div></div><p>{e(SECTORS[s]['short'])}</p><span class="go">Explore {e(SECTORS[s]['name'].lower())}</span></a>""" for s in SECTOR_ORDER)
    body = f"""
<section class="page-hero">
  {flux_svg()}
  <div class="wrap">
    <div class="crumbs"><a href="index.html">Home</a> / Services</div>
    <h1>Advisory from concept to financial close</h1>
    <p class="lede">Six service lines that apply across water, energy, data centres and logistics.</p>
  </div>
</section>
<section class="section">
  <div class="wrap">{service_list(CORE_SERVICES)}</div>
</section>
<section class="section alt">
  <div class="wrap">
    <div class="section-head"><h2>Applied across four sectors</h2><p>Each sector has its own specialist services.</p></div>
    <div class="sectors">{rows}</div>
  </div>
</section>
{cta_band()}"""
    return layout("Services | Fluxiovate", body, "services")


# ---------- Contact ----------
def contact():
    opts = "".join(f"<option>{e(x)}</option>" for x in ["Infrastructure advisory", "Transaction advisory", "Project finance", "Public-private partnerships", "Water", "Energy", "Data centres", "Logistics", "Other"])
    orgs = "".join(f"<option>{e(x)}</option>" for x in ["Government agency", "Utility", "Investor or fund", "Development finance institution", "Developer", "Infrastructure operator", "Other"])
    body = f"""
<section class="page-hero">
  {flux_svg()}
  <div class="wrap">
    <div class="crumbs"><a href="index.html">Home</a> / Contact</div>
    <h1>Let's build the future together</h1>
    <p class="lede">Whether you are a government agency, utility, investor, developer or infrastructure operator, Fluxiovate is ready to help you plan, finance and deliver transformative projects.</p>
  </div>
</section>
<section class="section">
  <div class="wrap contact-grid">
    <div>
      <div class="contact-card"><h3>Global Headquarters</h3><div class="entity">Fluxiovate International Inc.</div><p>Burlington, Ontario, Canada<br>Serving clients across North America and international markets.</p></div>
      <div class="contact-card"><h3>Africa Regional Office</h3><div class="entity">Fluxiovate International Ltd.</div><p>Nairobi, Kenya<br>Serving clients across Africa and emerging markets.</p></div>
      <div class="contact-card"><h3>General inquiries</h3><p><a href="mailto:info@fluxiovate.com">info@fluxiovate.com</a><br>www.fluxiovate.com</p></div>
      <div class="contact-card"><h3>Follow Fluxiovate</h3><p>Insights on infrastructure investment, project finance, PPPs, water, energy, data centres and logistics.</p><div class="socials">{social_links()}</div></div>
    </div>
    <form class="enquiry" id="enquiry" novalidate>
      <h2 style="font-size:28px;margin-bottom:8px">Send an enquiry</h2>
      <p style="color:var(--slate);font-size:15px">Tell us about your project and the right person will be in touch.</p>
      <div class="two"><div class="field"><label for="n">Full name</label><input id="n" autocomplete="name" required></div>
      <div class="field"><label for="o">Organization</label><input id="o" autocomplete="organization"></div></div>
      <div class="two"><div class="field"><label for="m">Email</label><input id="m" type="email" autocomplete="email" required></div>
      <div class="field"><label for="t">Organization type</label><select id="t">{orgs}</select></div></div>
      <div class="field"><label for="a">Area of interest</label><select id="a">{opts}</select></div>
      <div class="field"><label for="msg">Project details</label><textarea id="msg"></textarea></div>
      <button class="btn" type="submit">Send enquiry</button>
      <div class="form-status" role="status" id="status">This is a design preview, so the form isn't connected yet. On the live site, enquiries will go to info@fluxiovate.com.</div>
    </form>
  </div>
</section>
<script>document.getElementById('enquiry').addEventListener('submit', ev => {{ ev.preventDefault(); document.getElementById('status').classList.add('show'); }});</script>"""
    return layout("Contact | Fluxiovate", body, "contact")


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "assets").mkdir(parents=True)
    for f in (ROOT / "assets").iterdir():
        shutil.copy(f, OUT / "assets" / f.name)
    pages = {"index.html": home(), "about.html": about(), "services.html": services(), "contact.html": contact()}
    for k in SECTOR_ORDER:
        pages[f"{k}.html"] = sector_page(k)
    for name, src in pages.items():
        (OUT / name).write_text(src)
    (OUT / "robots.txt").write_text("User-agent: *\nDisallow: /\n")
    print("built", len(pages), "pages")


if __name__ == "__main__":
    main()
