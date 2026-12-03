/* Fluxiovate site script: live content from the admin panel, enquiry form, articles. */
(() => {
  const SB = "https://ojpmvxbmafxaqouwfwgh.supabase.co";
  const KEY = "sb_publishable_DjvcS2P5RcwN5BcYosEpjw_kwUeW6dR"; // public key; access is limited by database rules
  const H = { apikey: KEY };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (path, opts = {}) => fetch(`${SB}/rest/v1/${path}`, { ...opts, headers: { ...H, ...(opts.headers || {}) } });

  // ---- menus
  const toggle = document.querySelector(".menu-toggle"), nav = document.getElementById("nav");
  toggle?.addEventListener("click", () => { const o = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", o); });
  document.querySelectorAll(".has-sub > button").forEach((b) => b.addEventListener("click", () => {
    const o = b.parentElement.classList.toggle("open"); b.setAttribute("aria-expanded", o);
  }));
  document.querySelectorAll("[data-year]").forEach((el) => (el.textContent = new Date().getFullYear()));

  // ---- renderers (mirror build/build.py)
  const R = {
    text: (el, v) => { el.textContent = v ?? ""; },
    list: (el, v) => { el.innerHTML = (v || []).map((x) => `<li>${esc(x)}</li>`).join(""); },
    pairs: (el, v) => { const h = el.dataset.h || "h4"; el.innerHTML = (v || []).map((p) => `<div><${h}>${esc(p.title)}</${h}><p>${esc(p.text)}</p></div>`).join(""); },
    steps: (el, v) => { el.innerHTML = (v || []).map((p) => `<li><h4>${esc(p.title)}</h4><p>${esc(p.text)}</p></li>`).join(""); },
    services: (el, v) => {
      el.innerHTML = (v || []).map((s, i) => `<details class="service"${i ? "" : " open"}><summary><div><h3>${esc(s.name)}</h3><div class="sub">${esc(s.summary)}</div></div><span class="plus" aria-hidden="true"></span></summary><div class="body">${
        (s.groups || []).map((g) => `<div><h4>${esc(g.heading)}</h4><ul>${(g.items || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("")}</div></details>`).join("");
    },
    image: (el, v) => {
      const img = el.querySelector("img");
      if (v && v.url) { if (img.getAttribute("src") !== v.url) img.src = v.url; img.alt = v.alt || ""; el.hidden = false; } else el.hidden = true;
    },
    href: (el, v) => { if (v) { el.href = v; el.hidden = false; } else el.hidden = true; },
    email: (el, v) => { if (!v) return; el.href = "mailto:" + v; el.textContent = v; },
  };

  let settings = {};
  const contentReady = api("content?select=key,value")
    .then((r) => (r.ok ? r.json() : []))
    .then((rows) => {
      const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      document.querySelectorAll("[data-k]").forEach((el) => {
        const k = el.dataset.k;
        if (k in map && R[el.dataset.t]) R[el.dataset.t](el, map[k]);
      });
      settings.articles = map["settings.articles_enabled"] === true;
      document.querySelectorAll("[data-articles-link]").forEach((el) => (el.hidden = !settings.articles));
      return map;
    })
    .catch(() => ({}));

  // ---- enquiry form
  const form = document.getElementById("enquiry");
  if (form) {
    const ok = document.getElementById("form-ok"), err = document.getElementById("form-err");
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      ok.classList.remove("show"); err.classList.remove("show");
      const d = Object.fromEntries(new FormData(form));
      if (d.website) { ok.classList.add("show"); form.reset(); return; } // bot trap
      if (!d.name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) {
        err.textContent = "Please enter your name and a valid email address."; err.classList.add("show"); return;
      }
      const btn = form.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
      const body = { name: d.name.trim(), organization: d.organization.trim() || null, email: d.email.trim(), org_type: d.org_type, interest: d.interest, message: d.message.trim() || null };
      try {
        const r = await api("inquiries", { method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error();
        form.reset(); ok.classList.add("show");
      } catch {
        const email = document.querySelector('[data-t="email"]')?.textContent || "info@fluxiovate.com";
        err.textContent = `Your enquiry couldn't be sent. Please try again, or email us at ${email}.`; err.classList.add("show");
      } finally { btn.disabled = false; btn.textContent = "Send enquiry"; }
    });
  }

  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) : "");

  // ---- articles list
  const list = document.getElementById("article-list");
  if (list) {
    contentReady.then(async () => {
      if (!settings.articles) { location.replace("index.html"); return; }
      const r = await api("articles?select=slug,title,excerpt,cover_url,published_at&published=eq.true&order=published_at.desc.nullslast");
      const rows = r.ok ? await r.json() : [];
      if (!rows.length) { list.innerHTML = ""; document.getElementById("article-empty").hidden = false; return; }
      list.innerHTML = rows.map((a) => `<a class="article-card" href="article.html?a=${encodeURIComponent(a.slug)}">
        ${a.cover_url ? `<figure class="photo"><img src="${esc(a.cover_url)}" alt="" loading="lazy"></figure>` : ""}
        <h3>${esc(a.title)}</h3>${a.excerpt ? `<p>${esc(a.excerpt)}</p>` : ""}<span class="date">${fmtDate(a.published_at)}</span></a>`).join("");
    });
  }

  // ---- single article
  const art = document.getElementById("article");
  if (art) {
    contentReady.then(async () => {
      if (!settings.articles) { location.replace("index.html"); return; }
      const slug = new URLSearchParams(location.search).get("a") || "";
      const r = await api(`articles?select=title,excerpt,body,cover_url,published_at&published=eq.true&slug=eq.${encodeURIComponent(slug)}&limit=1`);
      const a = r.ok ? (await r.json())[0] : null;
      if (!a) { document.getElementById("a-title").textContent = "Article not found"; document.getElementById("a-body").innerHTML = '<p>This article may have been moved or unpublished.</p>'; return; }
      document.title = `${a.title} | Fluxiovate`;
      document.getElementById("a-title").textContent = a.title;
      document.getElementById("a-date").textContent = fmtDate(a.published_at);
      if (a.cover_url) { const f = document.getElementById("a-cover"); f.querySelector("img").src = a.cover_url; f.hidden = false; }
      const html = window.marked ? window.marked.parse(a.body || "") : esc(a.body);
      document.getElementById("a-body").innerHTML = window.DOMPurify ? window.DOMPurify.sanitize(html) : esc(a.body);
    });
  }
})();
