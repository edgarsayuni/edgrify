/* Fluxiovate website admin (talks to api.php) */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (v) => JSON.parse(JSON.stringify(v ?? null));
  const toDate = (d) => new Date(d.replace(" ", "T") + (d.length > 10 ? "Z" : "T00:00:00Z"));
  const fmt = (d) => (d ? toDate(d).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" }) : "");
  const fmtDay = (d) => (d ? toDate(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", ...(d.length <= 10 ? { timeZone: "UTC" } : {}) }) : "");
  const fmtBytes = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
  const COLORS = { green: "#7AA32A", blue: "#4285D8", orange: "#D95B1A", ink: "#111827", grey: "#9AA3AF" };
  let csrf = "", me = null, curTab = null;

  async function api(action, body, isForm = false) {
    const opts = { method: body === undefined ? "GET" : "POST", headers: { "X-CSRF-Token": csrf }, credentials: "same-origin" };
    if (body !== undefined) {
      if (isForm) opts.body = body; else { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    }
    const r = await fetch(`api.php?action=${action}`, opts);
    let data = {};
    try { data = await r.json(); } catch { data = { error: "The server returned an unexpected response." }; }
    if (r.status === 401 && me && !["login", "login_2fa"].includes(action)) { toast("Your session ended. Please sign in again.", true); setTimeout(() => location.reload(), 1500); }
    if (data.csrf_expired) { await refreshSession(); }
    if (!r.ok) { const e = new Error(data.error || "Something went wrong."); e.data = data; e.status = r.status; throw e; }
    if (data.csrf) csrf = data.csrf;
    return data;
  }
  async function refreshSession() { const s = await fetch("api.php?action=session", { credentials: "same-origin" }).then((r) => r.json()); csrf = s.csrf; return s; }
  function toast(msg, err = false) {
    const t = $("#toast"); if (!t) return alert(msg);
    t.textContent = msg; t.classList.toggle("err", err); t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 3600);
  }
  const can = (area) => me && me.can.includes(area);
  const switchHtml = (id, on, cls = "") => `<label class="switch"><input type="checkbox" ${id ? `id="${id}"` : ""} ${on ? "checked" : ""}><span></span><b class="${cls}">${on ? "On" : "Off"}</b></label>`;

  // ------------------------------------------------------------ sign in flows
  function view(name) { $$("[data-view]").forEach((f) => (f.hidden = f.dataset.view !== name)); $("#login-msg").textContent = ""; $("#login-msg").className = "msg"; const first = $(`[data-view=${name}] input`); first && first.focus(); }
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => view(b.dataset.go)));
  const msg = (t, ok = false) => { $("#login-msg").textContent = t; $("#login-msg").className = "msg" + (ok ? " ok" : ""); };
  async function busy(form, fn) { const b = form.querySelector("button[type=submit]"); b.disabled = true; try { await fn(); } catch (e) { msg(e.message); } finally { b.disabled = false; } }
  $("#login-form").addEventListener("submit", (ev) => { ev.preventDefault(); busy(ev.target, async () => {
    const d = await api("login", { email: $("#l-email").value.trim(), password: $("#l-pass").value });
    if (d.need_2fa) { await refreshSession(); view("tfa"); return; }
    enter(d.user);
  }); });
  $("#tfa-form").addEventListener("submit", (ev) => { ev.preventDefault(); busy(ev.target, async () => { const d = await api("login_2fa", { code: $("#tfa-code").value.trim() }); enter(d.user); }); });
  $("#forgot-form").addEventListener("submit", (ev) => { ev.preventDefault(); busy(ev.target, async () => {
    await api("forgot", { email: $("#f-email").value.trim() });
    view("login"); msg("If that email has an account, a reset link is on its way. Check your inbox (and spam folder).", true);
  }); });
  const token = new URLSearchParams(location.search).get("token");
  $("#token-form").addEventListener("submit", (ev) => { ev.preventDefault(); busy(ev.target, async () => {
    if ($("#t-pass").value !== $("#t-pass2").value) throw new Error("The passwords don't match.");
    const d = await api("accept_token", { token, password: $("#t-pass").value });
    history.replaceState(null, "", location.pathname);
    view("login"); $("#l-email").value = d.email; $("#l-pass").focus(); msg("Password saved. You can sign in now.", true);
  }); });

  async function start() {
    const s = await refreshSession();
    if (token) { $("#login").hidden = false; view("token"); return; }
    if (s.user) return enter(s.user);
    $("#login").hidden = false; view(s.pending_2fa ? "tfa" : "login");
  }
  async function enter(user) {
    me = user;
    $("#login").hidden = true; $("#app").hidden = false;
    $("#who").textContent = user.name;
    $$("[data-can]").forEach((el) => (el.hidden = !can(el.dataset.can)));
    if (can("content")) await loadSchema();
    await loadSettings();
    if (can("enquiries")) loadInbox();
    const want = location.hash.slice(1);
    const tabs = $$(".side-nav button").filter((b) => !b.hidden).map((b) => b.dataset.tab);
    showTab(tabs.includes(want) ? want : tabs[0]);
  }
  $("#sign-out").addEventListener("click", async () => { try { await api("logout", {}); } catch {} location.href = location.pathname; });

  // ------------------------------------------------------------ navigation
  const TAB_TITLES = {};
  $$(".side-nav button").forEach((b) => (TAB_TITLES[b.dataset.tab] = b.textContent.trim().replace(/\d+$/, "").trim()));
  function showTab(tab) {
    curTab = tab;
    $$(".side-nav button").forEach((x) => x.classList.toggle("on", x.dataset.tab === tab));
    $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== tab));
    $("#mtop-title").textContent = TAB_TITLES[tab] || "";
    history.replaceState(null, "", "#" + tab);
    closeMenu();
    ({ dashboard: loadDashboard, articles: loadArticles, projects: loadProjects, media: loadMedia, analytics: loadAnalytics, site: loadSite, account: loadAccount,
      pages: () => schema && showPage(curPage || "Home"), business: () => schema && renderFields($("#business-fields"), "Business information"),
      seo: loadSeo, inbox: loadInbox }[tab] || (() => {}))();
    window.scrollTo(0, 0);
  }
  $$(".side-nav button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  const closeMenu = () => { $("#side").classList.remove("open"); $("#shade").hidden = true; $("#menu-btn").setAttribute("aria-expanded", "false"); };
  $("#menu-btn").addEventListener("click", () => { const o = $("#side").classList.toggle("open"); $("#shade").hidden = !o; $("#menu-btn").setAttribute("aria-expanded", o); });
  $("#shade").addEventListener("click", closeMenu);

  // ------------------------------------------------------------ photos: upload, library, picker
  let media = null;
  const imgSrc = (url) => {
    if (!url) return "";
    if (url.startsWith("stock:")) { const n = url.slice(6); return schema?.stock?.[n] || ""; }
    return url;
  };
  function pickFiles(multiple) { return new Promise((res) => { const f = $(multiple ? "#files" : "#file"); f.value = ""; f.onchange = () => res([...f.files]); f.click(); }); }
  async function uploadFiles(files) {
    const out = [];
    for (const [i, file] of files.entries()) {
      if (file.size > 10 * 1024 * 1024) { toast(`${file.name} is over 10 MB.`, true); continue; }
      const fd = new FormData(); fd.append("file", file);
      toast(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : "Uploading photo…");
      try { const d = await api("upload", fd, true); out.push(d.media); } catch (e) { toast(`${file.name}: ${e.message}`, true); }
    }
    if (out.length) { media = media ? [...out, ...media] : null; toast(out.length > 1 ? `${out.length} photos uploaded` : "Photo uploaded"); }
    return out;
  }
  async function importFromLink() {
    const url = prompt("Paste the image address of a free photo (Unsplash, Pexels, Pixabay or Wikimedia Commons).\nTip: on Unsplash, right-click the photo and choose “Copy image address”.");
    if (!url) return null;
    const alt = prompt("Describe the photo in a few words (for screen readers and Google):") || "";
    toast("Adding photo…");
    try { const d = await api("media_import", { url: url.trim(), alt }); if (media) media.unshift(d.media); toast("Photo added to the library"); return d.media; }
    catch (e) { toast(e.message, true); return null; }
  }
  async function getMedia(force = false) { if (!media || force) media = (await api("media_list", {})).media; return media; }

  /** Opens the photo chooser. Resolves to an array of media rows (empty if closed). */
  function choosePhotos({ multiple = false } = {}) {
    return new Promise(async (resolve) => {
      const dlg = $("#picker"), grid = $("#picker-grid"); let chosen = new Set();
      const finish = (rows) => { dlg.close(); resolve(rows); };
      const draw = async () => {
        const list = await getMedia(); const q = $("#picker-search").value.toLowerCase();
        const rows = list.filter((m) => !q || (m.name + " " + m.alt).toLowerCase().includes(q));
        grid.innerHTML = rows.length ? rows.map((m) => `<button type="button" class="tile${chosen.has(+m.id) ? " sel" : ""}" data-id="${m.id}" title="${esc(m.alt || m.name)}"><img src="${esc(m.url)}" alt="" loading="lazy"><span>${esc(m.alt || m.name)}</span></button>`).join("")
          : `<p class="empty">No photos yet. Upload one, or add a free photo from a link.</p>`;
        $$(".tile", grid).forEach((t) => t.onclick = () => {
          const id = +t.dataset.id;
          if (!multiple) return finish(list.filter((m) => +m.id === id));
          chosen.has(id) ? chosen.delete(id) : chosen.add(id); t.classList.toggle("sel");
          $("#picker-done").textContent = `Add ${chosen.size} photo${chosen.size === 1 ? "" : "s"}`; $("#picker-done").disabled = !chosen.size;
        });
      };
      $("#picker-done")?.remove();
      if (multiple) { const b = document.createElement("button"); b.className = "btn small"; b.id = "picker-done"; b.textContent = "Add 0 photos"; b.disabled = true; $(".picker-tools").appendChild(b);
        b.onclick = async () => finish((await getMedia()).filter((m) => chosen.has(+m.id))); }
      $("#picker-search").value = ""; $("#picker-search").oninput = draw;
      $("#picker-close").onclick = () => finish([]);
      dlg.onclose = () => resolve([]);
      $("#picker-upload").onclick = async () => { const up = await uploadFiles(await pickFiles(multiple)); if (!up.length) return; await getMedia(true); if (!multiple) return finish(up); up.forEach((m) => chosen.add(+m.id)); draw(); $("#picker-done").disabled = false; $("#picker-done").textContent = `Add ${chosen.size} photos`; };
      $("#picker-import").onclick = async () => { const m = await importFromLink(); if (!m) return; await getMedia(true); if (!multiple) return finish([m]); chosen.add(+m.id); draw(); };
      dlg.showModal(); grid.innerHTML = '<p class="empty">Loading photos…</p>'; draw();
    });
  }

  // ------------------------------------------------------------ dashboard
  async function loadDashboard() {
    const box = $("#dash"); $("#dash-hello").textContent = `Signed in as ${me.name}`;
    box.innerHTML = '<p class="hint">Loading…</p>';
    try {
      const d = await api("dashboard", {});
      const v = d.visits, s = d.status, c = d.counts, e = d.enquiries;
      const change = (a, b) => (!b ? (a ? '<span class="up">New</span>' : "") : `<span class="${a >= b ? "up" : "down"}">${a >= b ? "▲" : "▼"} ${Math.abs(Math.round(((a - b) / b) * 100))}%</span>`);
      const pill = (ok, yes, no) => `<span class="status-pill ${ok ? "live" : "warn"}">${ok ? yes : no}</span>`;
      box.innerHTML = `
        <div class="stats">
          <div class="stat"><span class="lbl">Visitors · last 30 days</span><b>${v.visitors}</b>${change(v.visitors, v.prev_visitors)}${Charts.spark(v.series.map((x) => x.visitors), COLORS.blue)}</div>
          <div class="stat"><span class="lbl">Page views · last 30 days</span><b>${v.views}</b>${change(v.views, v.prev_views)}${Charts.spark(v.series.map((x) => x.views), COLORS.green)}</div>
          ${e ? `<button class="stat link-stat" data-go-tab="inbox"><span class="lbl">New enquiries</span><b>${e.new}</b><span class="hint">${e.last30} in the last 30 days</span></button>
          <div class="stat"><span class="lbl">Total enquiries</span><b>${e.total}</b><span class="hint">since the website launched</span></div>` : ""}
        </div>
        <div class="dash-grid">
          <div class="card chart-card wide"><div class="card-head"><h3>Website visitors</h3><span class="hint">Last 30 days</span></div><div id="dash-visits"></div></div>
          <div class="card"><h3>Website status</h3>
            <ul class="status-list">
              <li><span>Website</span>${pill(!s.maintenance, "Online", "Showing “Back soon”")}</li>
              <li><span>Secure connection (SSL)</span>${pill(s.https, "Active", "Not secure")}</li>
              <li><span>Search engines</span>${pill(!s.noindex, "Visible", "Hidden")}</li>
              <li><span>Domain</span><b>${esc(s.domain)}</b></li>
              <li><span>Projects page</span>${pill(s.projects, "On", "Off")}</li>
              <li><span>Articles page</span>${pill(s.articles, "On", "Off")}</li>
              ${s.drafts ? `<li><span>Unpublished drafts</span><span class="status-pill warn">${s.drafts} waiting</span></li>` : ""}
            </ul>
            <p class="hint small">Published: ${c.projects} project${c.projects === 1 ? "" : "s"}, ${c.articles} article${c.articles === 1 ? "" : "s"} · ${c.media} photos in the library${c.last_edit ? ` · Last page edit ${fmt(c.last_edit)}` : ""}</p>
          </div>
          ${e ? `<div class="card chart-card"><div class="card-head"><h3>Enquiries per month</h3><span class="hint">Last 12 months</span></div><div id="dash-enq"></div></div>
          <div class="card"><div class="card-head"><h3>Recent enquiries</h3><button class="link" data-go-tab="inbox">Open inbox</button></div>
            ${e.recent.length ? `<ul class="recent">${e.recent.map((q) => `<li><button class="link-row" data-inq="${q.id}"><span class="dot ${q.status}"></span><span><strong>${esc(q.name)}</strong><small>${esc(q.organization || q.email)}${q.interest ? " · " + esc(q.interest) : ""}</small></span><time>${fmtDay(q.created_at)}</time></button></li>`).join("")}</ul>` : '<p class="hint">No enquiries yet.</p>'}
          </div>` : ""}
          <div class="card quick"><h3>Quick actions</h3>
            <div class="quick-grid">
              ${can("content") ? '<button class="btn ghost small" data-go-tab="pages">Edit pages</button>' : ""}
              ${can("projects") ? '<button class="btn ghost small" data-go-tab="projects">Add a project</button>' : ""}
              ${can("articles") ? '<button class="btn ghost small" data-go-tab="articles">Write an article</button>' : ""}
              ${can("media") ? '<button class="btn ghost small" data-go-tab="media">Upload photos</button>' : ""}
              ${can("content") ? '<button class="btn ghost small" data-go-tab="business">Update contact details</button>' : ""}
              <a class="btn ghost small" href="../" target="_blank" rel="noopener">View website</a>
            </div></div>
        </div>`;
      Charts.line($("#dash-visits"), v.series.map((x) => fmtDay(x.day)), [{ name: "Visitors", values: v.series.map((x) => x.visitors), color: COLORS.blue }, { name: "Page views", values: v.series.map((x) => x.views), color: COLORS.green }], { label: "Visitors over the last 30 days" });
      if (e) {
        const months = lastMonths(12), map = Object.fromEntries(e.monthly.map((r) => [r.m, +r.n]));
        Charts.bars($("#dash-enq"), months.map(monthLabel), months.map((m) => map[m] || 0), { color: COLORS.orange, label: "Enquiries per month" });
      }
      $$("[data-go-tab]", box).forEach((b) => b.onclick = () => showTab(b.dataset.goTab));
      $$("[data-inq]", box).forEach((b) => b.onclick = async () => { inqFilter = "all"; $$(".filters [data-f]").forEach((x) => x.classList.toggle("on", x.dataset.f === "all")); showTab("inbox"); await loadInbox(); openInquiry(+b.dataset.inq); });
    } catch (err) { box.innerHTML = `<p class="hint">${esc(err.message)}</p>`; }
  }
  function lastMonths(n) { const out = [], d = new Date(); d.setUTCDate(1); for (let i = n - 1; i >= 0; i--) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); out.push(x.toISOString().slice(0, 7)); } return out; }
  const monthLabel = (m) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-CA", { month: "short", timeZone: "UTC" });

  // ------------------------------------------------------------ enquiries
  let inqFilter = "new", inquiries = [], selected = null;
  $$(".filters [data-f]").forEach((b) => b.addEventListener("click", () => { inqFilter = b.dataset.f; $$(".filters [data-f]").forEach((x) => x.classList.toggle("on", x === b)); loadInbox(); }));
  $("#inq-search").addEventListener("input", () => renderInbox());
  const STATUS = { new: "New", read: "Read", responded: "Responded", archived: "Archived" };
  async function loadInbox() {
    try {
      const d = await api("inq_list", { status: inqFilter });
      inquiries = d.inquiries; renderInbox();
      $("#new-count").textContent = d.new_count || ""; $("#new-count").hidden = !d.new_count;
      $$(".filters [data-f]").forEach((b) => { const n = b.dataset.f === "all" ? Object.values(d.counts || {}).reduce((a, x) => a + x, 0) : (d.counts || {})[b.dataset.f] || 0; b.textContent = `${STATUS[b.dataset.f] || "All"}${n ? ` (${n})` : ""}`; });
    } catch (e) { $("#inq-list").innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  function renderInbox() {
    const list = $("#inq-list"), q = $("#inq-search").value.trim().toLowerCase();
    const rows = inquiries.filter((x) => !q || [x.name, x.email, x.organization, x.phone, x.interest, x.message].join(" ").toLowerCase().includes(q));
    if (!rows.length) { list.innerHTML = `<p class="empty">${q ? "No enquiries match your search." : inqFilter === "new" ? "No new enquiries." : "Nothing here yet."}</p>`; return; }
    list.innerHTML = rows.map((x) => `<button class="row ${x.status}${selected === x.id ? " sel" : ""}" data-id="${x.id}">
      <span class="dot"></span><span><strong>${esc(x.name)}</strong><span class="meta">${esc(x.organization || x.email)}${x.interest ? " · " + esc(x.interest) : ""}</span></span>
      <time>${fmtDay(x.created_at)}</time></button>`).join("");
    $$(".row", list).forEach((r) => r.addEventListener("click", () => openInquiry(+r.dataset.id)));
  }
  async function openInquiry(id) {
    const q = inquiries.find((x) => +x.id === id); if (!q) return;
    selected = q.id;
    if (q.status === "new") { try { await api("inq_update", { id, status: "read" }); q.status = "read"; const n = +($("#new-count").textContent || 0) - 1; $("#new-count").textContent = n > 0 ? n : ""; $("#new-count").hidden = n <= 0; } catch {} }
    renderInbox();
    const subject = encodeURIComponent("Re: Your enquiry to Fluxiovate");
    const tel = q.phone ? q.phone.replace(/[^0-9+]/g, "") : "";
    $("#inq-detail").innerHTML = `
      <h2>${esc(q.name)}</h2><p class="hint">${fmt(q.created_at)} · <span class="status-pill ${q.status === "responded" ? "live" : ""}">${STATUS[q.status]}</span></p>
      <dl><dt>Email</dt><dd><a href="mailto:${esc(q.email)}">${esc(q.email)}</a></dd>
        <dt>Phone</dt><dd>${q.phone ? `<a href="tel:${esc(tel)}">${esc(q.phone)}</a>` : "—"}</dd>
        <dt>Organization</dt><dd>${esc(q.organization || "—")}</dd><dt>Organization type</dt><dd>${esc(q.org_type || "—")}</dd>
        <dt>Area of interest</dt><dd>${esc(q.interest || "—")}</dd></dl>
      <p class="message">${esc(q.message || "(No project details given)")}</p>
      <div class="acts contact-acts">
        <a class="btn small" href="mailto:${esc(q.email)}?subject=${subject}">Reply by email</a>
        ${q.phone ? `<a class="btn ghost small" href="tel:${esc(tel)}">Call ${esc(q.phone)}</a><a class="btn ghost small" href="https://wa.me/${esc(tel.replace("+", ""))}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      </div>
      <label for="q-notes">Internal notes <small>(only visible here)</small></label><textarea id="q-notes" rows="3" maxlength="5000">${esc(q.notes || "")}</textarea>
      <div class="acts">
        <button class="btn ghost small" id="q-save-notes">Save notes</button>
        ${q.status !== "responded" ? '<button class="btn ghost small" id="q-responded">Mark as responded</button>' : ""}
        ${q.status !== "archived" ? '<button class="btn ghost small" id="q-archive">Archive</button>' : '<button class="btn ghost small" id="q-unarchive">Move back to inbox</button>'}
        ${q.status !== "new" ? '<button class="link" id="q-unread">Mark as new</button>' : ""}
        <button class="link danger" id="q-delete">Delete</button>
      </div>`;
    const act = async (body, done) => { try { await api("inq_update", { id, ...body }); done(); } catch (e) { toast(e.message, true); } };
    $("#q-save-notes").onclick = () => act({ notes: $("#q-notes").value }, () => { q.notes = $("#q-notes").value; toast("Notes saved"); });
    const moved = (label) => () => { toast(label); selected = null; $("#inq-detail").innerHTML = '<p class="empty">Select an enquiry to read it.</p>'; loadInbox(); };
    $("#q-responded") && ($("#q-responded").onclick = () => act({ status: "responded" }, () => { q.status = "responded"; toast("Marked as responded"); loadInbox().then(() => openInquiry(id)); }));
    $("#q-archive") && ($("#q-archive").onclick = () => act({ status: "archived" }, moved("Archived")));
    $("#q-unarchive") && ($("#q-unarchive").onclick = () => act({ status: "read" }, moved("Moved back to inbox")));
    $("#q-unread") && ($("#q-unread").onclick = () => act({ status: "new" }, moved("Marked as new")));
    $("#q-delete").onclick = async () => {
      if (!confirm(`Delete the enquiry from ${q.name}? This can't be undone.`)) return;
      try { await api("inq_delete", { id }); moved("Enquiry deleted")(); } catch (e) { toast(e.message, true); }
    };
    if (innerWidth < 900) $("#inq-detail").scrollIntoView({ behavior: "smooth" });
  }
  $("#export").addEventListener("click", () => {
    if (!inquiries.length) return toast("No enquiries to export.");
    const cols = ["created_at", "name", "organization", "email", "phone", "org_type", "interest", "message", "status", "notes"];
    downloadCsv(`fluxiovate-enquiries-${new Date().toISOString().slice(0, 10)}.csv`, [cols, ...inquiries.map((q) => cols.map((c) => q[c]))]);
  });
  function downloadCsv(name, rows) {
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
    a.download = name; a.click();
  }

  // ------------------------------------------------------------ editable fields (Pages, Business, SEO, Navigation)
  let schema = null, saved = {}, drafts = {}, dirty = {}, curPage = null;
  const PAGE_PATH = { Home: "", About: "about", Services: "services", Water: "water", Energy: "energy", "Data Centres": "data-centres", Logistics: "logistics", Contact: "contact", Projects: "projects", Articles: "articles" };
  async function loadSchema() {
    schema = await fetch("schema.json?v=" + Date.now(), { credentials: "same-origin" }).then((r) => r.json());
    const d = await api("content_get", {});
    saved = d.content || {}; drafts = d.drafts || {};
    const special = schema.special || [];
    const pages = schema.pages.filter((p) => !special.includes(p) && schema.fields.some((f) => f.page === p));
    $("#page-list").innerHTML = pages.map((p) => `<button data-p="${esc(p)}">${esc(p)}</button>`).join("");
    $$("#page-list button").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.p)));
    curPage = "Home";
    updateSavebar();
  }
  const valueOf = (key) => { const f = schema.fields.find((x) => x.key === key); return key in dirty ? dirty[key] : key in drafts ? drafts[key] : key in saved ? saved[key] : f ? f.default : ""; };
  const current = (f) => valueOf(f.key);
  function showPage(p) {
    curPage = p;
    $$("#page-list button").forEach((b) => b.classList.toggle("on", b.dataset.p === p));
    renderFields($("#fields"), p, { previewPath: PAGE_PATH[p] ?? "" });
  }
  function renderFields(box, page, opts = {}) {
    const fields = schema.fields.filter((f) => f.page === page && (!opts.section || f.section === opts.section));
    box.innerHTML = "";
    if (opts.intro) box.insertAdjacentHTML("beforeend", opts.intro);
    [...new Set(fields.map((f) => f.section))].forEach((s) => {
      const g = document.createElement("div"); g.className = "group";
      const inGroup = fields.filter((f) => f.section === s);
      const secToggle = inGroup.find((f) => f.type === "toggle" && f.label === "Show this section on the website");
      g.innerHTML = `<div class="group-head"><h2>${esc(s || page)}</h2></div>`;
      if (secToggle) {
        const on = current(secToggle) !== false;
        const head = $(".group-head", g); head.insertAdjacentHTML("beforeend", `<span class="sec-toggle">${switchHtml("", on)}<small>Show on website</small></span>`);
        g.classList.toggle("off", !on);
        $("input", head).onchange = (e) => { markDirty(secToggle, e.target.checked, g); g.classList.toggle("off", !e.target.checked); $("b", head).textContent = e.target.checked ? "On" : "Off"; };
      }
      inGroup.filter((f) => f !== secToggle).forEach((f) => g.appendChild(fieldEditor(f, opts)));
      box.appendChild(g);
    });
  }
  function updateSavebar() {
    const n = Object.keys(dirty).length, dn = Object.keys(drafts).length;
    $("#savebar").hidden = !n && !dn;
    const parts = []; if (n) parts.push(`${n} unsaved change${n === 1 ? "" : "s"}`); if (dn) parts.push(`${dn} draft${dn === 1 ? "" : "s"} not yet published`);
    $("#dirty-count").textContent = parts.join(" · ");
    $("#save-draft").hidden = !n;
  }
  function markDirty(f, v, wrap) { dirty[f.key] = v; wrap && wrap.classList.add("changed"); updateSavebar(); }
  function fieldEditor(f, opts = {}) {
    const wrap = document.createElement("div"); wrap.className = "field" + (f.key in dirty ? " changed" : f.key in drafts ? " drafted" : "");
    const id = "f_" + f.key.replace(/[^a-z0-9]/gi, "_");
    const resettable = (f.key in saved || f.key in drafts) && f.type !== "toggle";
    wrap.innerHTML = `<div class="fl"><label for="${id}">${esc(f.label)}</label>${resettable ? `<button class="link reset" type="button">${f.type === "socials" ? "Remove all" : "Restore original"}</button>` : ""}</div>`;
    const set = (v) => markDirty(f, v, wrap);
    const v = clone(current(f));
    const ph = opts.placeholder ? opts.placeholder(f) : "";
    const body = document.createElement("div");
    if (f.type === "text") { body.innerHTML = `<input id="${id}" value="${esc(v)}" placeholder="${esc(ph)}">`; $("input", body).addEventListener("input", (e) => set(e.target.value)); }
    else if (f.type === "textarea") { body.innerHTML = `<textarea id="${id}" rows="${Math.min(8, Math.max(2, Math.ceil(String(v || ph).length / 90)))}" placeholder="${esc(ph)}">${esc(v)}</textarea>`; $("textarea", body).addEventListener("input", (e) => set(e.target.value)); }
    else if (f.type === "list") { body.innerHTML = `<textarea id="${id}" rows="${Math.max(3, v.length + 1)}">${esc(v.join("\n"))}</textarea><p class="help">One item per line.</p>`; $("textarea", body).addEventListener("input", (e) => set(e.target.value.split("\n").map((x) => x.trim()).filter(Boolean))); }
    else if (f.type === "pairs") pairsEditor(body, v, set, id);
    else if (f.type === "services") servicesEditor(body, v, set);
    else if (f.type === "image") imageEditor(body, v || { url: "", alt: "" }, set);
    else if (f.type === "socials") socialsEditor(body, v || [], set, id);
    else if (f.type === "button") buttonEditor(body, v || { label: "", url: "" }, set, id);
    else if (f.type === "toggle") { wrap.classList.add("toggle-field"); body.innerHTML = switchHtml(id, v !== false); $("input", body).onchange = (e) => { set(e.target.checked); $("b", body).textContent = e.target.checked ? "On" : "Off"; }; }
    if (opts.after) opts.after(f, body);
    wrap.appendChild(body);
    $(".reset", wrap)?.addEventListener("click", async () => {
      if (!confirm(f.type === "socials" ? "Remove all social media links?" : "Restore the original for this field? This takes effect on the live website now.")) return;
      try { await api("content_reset", { key: f.key }); delete saved[f.key]; delete dirty[f.key]; delete drafts[f.key]; toast("Restored"); refreshFieldsView(); updateSavebar(); }
      catch (e) { toast(e.message, true); }
    });
    return wrap;
  }
  function refreshFieldsView() { if (curTab === "pages") showPage(curPage); else if (curTab === "business") renderFields($("#business-fields"), "Business information"); else if (curTab === "seo") showSeo(curSeo); else if (curTab === "site") renderNav(); }
  function tools(onUp, onDown, onRemove) {
    const t = document.createElement("div"); t.className = "rep-tools";
    t.innerHTML = '<button type="button" title="Move up">↑</button><button type="button" title="Move down">↓</button><button type="button">Remove</button>';
    const [u, d, r] = $$("button", t); u.onclick = onUp; d.onclick = onDown; r.onclick = onRemove; return t;
  }
  const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return false; [arr[i], arr[j]] = [arr[j], arr[i]]; return true; };
  function pairsEditor(box, items, set, id) {
    const draw = () => {
      box.innerHTML = "";
      items.forEach((p, i) => {
        const it = document.createElement("div"); it.className = "rep-item";
        it.appendChild(tools(() => move(items, i, -1) && (set(clone(items)), draw()), () => move(items, i, 1) && (set(clone(items)), draw()), () => { items.splice(i, 1); set(clone(items)); draw(); }));
        it.insertAdjacentHTML("beforeend", `<label>Title</label><input value="${esc(p.title)}"><label>Text</label><textarea rows="2">${esc(p.text)}</textarea>`);
        $("input", it).oninput = (e) => { p.title = e.target.value; set(clone(items)); };
        $("textarea", it).oninput = (e) => { p.text = e.target.value; set(clone(items)); };
        box.appendChild(it);
      });
      const add = document.createElement("button"); add.type = "button"; add.className = "add"; add.id = id; add.textContent = "+ Add item";
      add.onclick = () => { items.push({ title: "", text: "" }); set(clone(items)); draw(); }; box.appendChild(add);
    };
    draw();
  }
  function servicesEditor(box, items, set) {
    const save = () => set(clone(items));
    const draw = () => {
      box.innerHTML = "";
      items.forEach((s, i) => {
        const it = document.createElement("div"); it.className = "rep-item";
        it.appendChild(tools(() => move(items, i, -1) && (save(), draw()), () => move(items, i, 1) && (save(), draw()), () => { if (confirm(`Remove "${s.name}"?`)) { items.splice(i, 1); save(); draw(); } }));
        it.insertAdjacentHTML("beforeend", `<label>Service name</label><input class="sv-name" value="${esc(s.name)}"><label>Short description</label><input class="sv-sum" value="${esc(s.summary)}">`);
        $(".sv-name", it).oninput = (e) => { s.name = e.target.value; save(); };
        $(".sv-sum", it).oninput = (e) => { s.summary = e.target.value; save(); };
        (s.groups || (s.groups = [])).forEach((g, j) => {
          const gi = document.createElement("div"); gi.className = "rep-item";
          gi.appendChild(tools(() => move(s.groups, j, -1) && (save(), draw()), () => move(s.groups, j, 1) && (save(), draw()), () => { s.groups.splice(j, 1); save(); draw(); }));
          gi.insertAdjacentHTML("beforeend", `<label>List heading</label><input value="${esc(g.heading)}"><label>Items <small>(one per line)</small></label><textarea rows="${Math.max(3, g.items.length + 1)}">${esc(g.items.join("\n"))}</textarea>`);
          $("input", gi).oninput = (e) => { g.heading = e.target.value; save(); };
          $("textarea", gi).oninput = (e) => { g.items = e.target.value.split("\n").map((x) => x.trim()).filter(Boolean); save(); };
          it.appendChild(gi);
        });
        const ag = document.createElement("button"); ag.type = "button"; ag.className = "add"; ag.textContent = "+ Add a list";
        ag.onclick = () => { s.groups.push({ heading: "Services include", items: [] }); save(); draw(); }; it.appendChild(ag);
        box.appendChild(it);
      });
      const add = document.createElement("button"); add.type = "button"; add.className = "add"; add.textContent = "+ Add a service";
      add.onclick = () => { items.push({ name: "New service", summary: "", groups: [{ heading: "Services include", items: [] }] }); save(); draw(); };
      box.appendChild(add);
    };
    draw();
  }
  function socialsEditor(box, items, set, id) {
    const platforms = schema.social_platforms || [], icons = schema.social_icons || {};
    const urls = Object.fromEntries(items.map((x) => [x.platform, x.url]));
    const save = () => set(platforms.filter((p) => urls[p]).map((p) => ({ platform: p, url: urls[p] })));
    box.innerHTML = '<p class="help">Add a link to show that icon on the website. Leave a box empty to hide it.</p><div class="social-grid"></div>';
    const grid = $(".social-grid", box);
    platforms.forEach((p, i) => {
      const row = document.createElement("div"); row.className = "social-line";
      row.innerHTML = `<span class="s-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${icons[p] || ""}</svg></span>
        <label for="${id}_${i}">${esc(p)}</label><input id="${id}_${i}" type="url" placeholder="https://" value="${esc(urls[p] || "")}">
        <span class="s-state">${urls[p] ? "Shown" : "Hidden"}</span><p class="help warn" hidden>Links must start with https://</p>`;
      const inp = $("input", row), state = $(".s-state", row), warn = $(".warn", row);
      inp.addEventListener("input", () => {
        const v = inp.value.trim(); urls[p] = v;
        warn.hidden = !v || /^https?:\/\/\S+$/i.test(v);
        state.textContent = v ? "Shown" : "Hidden"; row.classList.toggle("on", !!v);
        save();
      });
      row.classList.toggle("on", !!urls[p]);
      grid.appendChild(row);
    });
  }
  function buttonEditor(box, v, set, id) {
    const pages = Object.entries(PAGE_PATH).map(([n, p]) => `<option value="${p ? p : "home"}">${esc(n)}</option>`).join("");
    box.innerHTML = `<div class="btn-edit"><div><label class="mini" for="${id}">Button text <small>(empty hides the button)</small></label><input id="${id}" value="${esc(v.label)}" maxlength="80"></div>
      <div><label class="mini" for="${id}_u">Goes to</label><input id="${id}_u" value="${esc(v.url)}" maxlength="500" list="${id}_l" placeholder="contact#enquiry, a page, or https://…"><datalist id="${id}_l">${pages}<option value="contact#enquiry">Contact form</option></datalist></div></div>
      <p class="help">Use a page name (like <code>services</code>), <code>contact#enquiry</code> for the enquiry form, or a full link starting with https://.</p>`;
    const [l, u] = $$("input", box);
    l.oninput = () => { v.label = l.value; set(clone(v)); };
    u.oninput = () => { v.url = u.value.trim(); set(clone(v)); };
  }
  function imageEditor(box, v, set) {
    const draw = () => {
      const src = imgSrc(v.url);
      box.innerHTML = `<div class="img-slot"><div class="preview${src ? " has" : ""}" style="${src ? `background-image:url('${esc(src)}')` : ""}">No photo</div>
        <div class="row-btns"><button type="button" class="btn ghost small choose">${v.url ? "Replace photo" : "Choose photo"}</button>${v.url ? '<button type="button" class="link danger rm">Remove photo</button>' : ""}${v.url.startsWith("stock:") ? '<span class="hint small">Starter photo (free from Unsplash)</span>' : ""}</div>
        <label>Photo description <small>(for screen readers and search engines)</small></label><input class="alt" value="${esc(v.alt || "")}"></div>`;
      $(".choose", box).onclick = async () => { const [m] = await choosePhotos(); if (m) { v.url = m.url; if (m.alt) v.alt = m.alt; set(clone(v)); draw(); } };
      $(".rm", box) && ($(".rm", box).onclick = () => { v.url = ""; set(clone(v)); draw(); });
      $(".alt", box).oninput = (e) => { v.alt = e.target.value; set(clone(v)); };
    };
    draw();
  }
  function pendingItems() {
    const items = Object.entries(dirty).map(([key, value]) => ({ key, value }));
    const bad = items.find((it) => Array.isArray(it.value) && it.value.some((x) => x && "platform" in x && !/^https?:\/\/\S+$/i.test(x.url || "")));
    if (bad) { toast("Each social media link needs a full address starting with https://", true); return null; }
    return items;
  }
  $("#save").addEventListener("click", async () => {
    const items = pendingItems(); if (!items) return;
    $("#save").disabled = true;
    try { await api("publish", { items }); Object.assign(saved, drafts); items.forEach((r) => (saved[r.key] = r.value)); dirty = {}; drafts = {}; updateSavebar(); refreshFieldsView(); toast("Published. Your changes are live on the website."); }
    catch (e) { toast("Couldn't publish: " + e.message, true); }
    finally { $("#save").disabled = false; }
  });
  async function saveDraft(quiet) {
    const items = pendingItems(); if (!items) return false;
    if (!items.length) return true;
    try { await api("draft_save", { items }); items.forEach((r) => (drafts[r.key] = r.value)); dirty = {}; updateSavebar(); refreshFieldsView(); if (!quiet) toast("Draft saved. Use Preview to see it, then Publish when ready."); return true; }
    catch (e) { toast("Couldn't save the draft: " + e.message, true); return false; }
  }
  $("#save-draft").addEventListener("click", () => saveDraft(false));
  $("#preview").addEventListener("click", async () => {
    const w = window.open("about:blank", "_blank");
    if (!(await saveDraft(true))) { w && w.close(); return; }
    let path = "";
    if (curTab === "pages") { const p = PAGE_PATH[curPage]; const id = p === "" ? "home" : p; path = id === "home" ? "" : (valueOf(`seo.${id}.slug`) || p || ""); }
    const url = `../${path}?preview=1`;
    if (w) w.location = url; else location.href = url;
  });
  $("#discard").addEventListener("click", async () => {
    const dn = Object.keys(drafts).length;
    if (dn && !confirm(`Discard all unsaved changes and the ${dn} saved draft${dn === 1 ? "" : "s"}? The live website stays as it is.`)) return;
    try { if (dn) await api("draft_discard", {}); dirty = {}; drafts = {}; updateSavebar(); refreshFieldsView(); toast("Changes discarded"); } catch (e) { toast(e.message, true); }
  });
  window.addEventListener("beforeunload", (e) => { if (Object.keys(dirty).length) { e.preventDefault(); e.returnValue = ""; } });

  // ------------------------------------------------------------ SEO settings
  let curSeo = "Whole website";
  const fillTpl = (tpl) => String(tpl || "").replace(/\{([^}]+)\}/g, (_, k) => String(valueOf(k) ?? ""));
  function loadSeo() {
    if (!schema) return;
    const names = ["Whole website", ...schema.seo_pages.map((p) => p.name)];
    $("#seo-list").innerHTML = names.map((n) => `<button data-p="${esc(n)}">${esc(n)}</button>`).join("");
    $$("#seo-list button").forEach((b) => b.addEventListener("click", () => showSeo(b.dataset.p)));
    seoStatus(); showSeo(curSeo);
  }
  function seoInfo(p) {
    const title = (valueOf(`seo.${p.id}.title`) || "").trim() || fillTpl(p.title_auto);
    const desc = (valueOf(`seo.${p.id}.desc`) || "").trim() || fillTpl(p.desc_auto);
    const slug = p.id === "home" ? "" : (valueOf(`seo.${p.id}.slug`) || "").trim() || p.path;
    const img = (valueOf(`seo.${p.id}.image`) || {}).url || (valueOf("seo.share_image") || {}).url;
    return { title, desc, slug, img };
  }
  function seoStatus() {
    const rows = schema.seo_pages.map((p) => {
      const s = seoInfo(p), page = p.name;
      const missingAlt = schema.fields.filter((f) => f.page === page && f.type === "image").filter((f) => { const v = valueOf(f.key) || {}; return v.url && !(v.alt || "").trim(); }).length;
      const checks = [
        [s.title.length >= 20 && s.title.length <= 65, `Title ${s.title.length} characters`],
        [s.desc.length >= 70 && s.desc.length <= 170, `Description ${s.desc.length} characters`],
        [missingAlt === 0, missingAlt ? `${missingAlt} photo${missingAlt === 1 ? "" : "s"} without a description` : "Photo descriptions"],
      ];
      const score = checks.filter((c) => c[0]).length;
      return `<tr><td><button class="link" data-seo="${esc(page)}">${esc(page)}</button><br><small class="hint">/${esc(s.slug)}</small></td>
        <td>${checks.map(([ok, label]) => `<span class="chk ${ok ? "ok" : "no"}">${ok ? "✓" : "!"} ${esc(label)}</span>`).join("")}</td><td><span class="score s${score}">${score}/3</span></td></tr>`;
    }).join("");
    const site = [
      [settingsState.https, "Secure connection (HTTPS)"], [!settingsState.noindex, "Visible to search engines"], [true, "Sitemap at /sitemap.xml"],
      [!!(valueOf("seo.favicon") || {}).url, "Custom browser icon (optional)"], [!!(valueOf("seo.share_image") || {}).url, "Default sharing image (optional; the logo image is used otherwise)"],
    ];
    $("#seo-status").innerHTML = `<div class="card"><div class="card-head"><h3>SEO status</h3><a class="link" href="../sitemap.xml" target="_blank" rel="noopener">View sitemap</a></div>
      <div class="site-checks">${site.map(([ok, l]) => `<span class="chk ${ok ? "ok" : "no"}">${ok ? "✓" : "!"} ${esc(l)}</span>`).join("")}</div>
      <table class="art-table seo-table"><thead><tr><th>Page</th><th>Checks</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="help">Titles work best at 50–60 characters and descriptions at 120–160. Empty fields use automatic text based on the page content.</p></div>`;
    $$("[data-seo]").forEach((b) => b.onclick = () => { showSeo(b.dataset.seo); $("#seo-fields").scrollIntoView({ behavior: "smooth" }); });
  }
  function showSeo(name) {
    curSeo = name;
    $$("#seo-list button").forEach((b) => b.classList.toggle("on", b.dataset.p === name));
    const p = schema.seo_pages.find((x) => x.name === name);
    const box = $("#seo-fields");
    renderFields(box, "SEO", {
      section: name,
      placeholder: (f) => !p ? "" : f.key.endsWith(".title") ? fillTpl(p.title_auto) : f.key.endsWith(".desc") ? fillTpl(p.desc_auto) : f.key.endsWith(".slug") ? p.path : "",
      after: (f, body) => {
        if (!p || !/\.(title|desc)$/.test(f.key)) return;
        const inp = $("input, textarea", body), cnt = document.createElement("p"); cnt.className = "help count";
        const upd = () => { const n = (inp.value || inp.placeholder).length, [lo, hi] = f.key.endsWith(".title") ? [50, 60] : [120, 160]; cnt.textContent = `${n} characters${inp.value ? "" : " (automatic)"} · aim for ${lo}–${hi}`; cnt.classList.toggle("warn", n > hi + 5 || n < lo - 25); drawSnippet(); };
        inp.addEventListener("input", upd); body.appendChild(cnt); setTimeout(upd);
      },
    });
    if (p) { box.insertAdjacentHTML("afterbegin", `<div class="group"><div class="group-head"><h2>Google preview</h2></div><div class="snippet" id="snippet"></div></div>`); drawSnippet(); }
    function drawSnippet() {
      if (!p || !$("#snippet")) return;
      const s = seoInfo(p), host = settingsState.domain || location.host;
      $("#snippet").innerHTML = `<span class="sn-url">${esc(host)}${s.slug ? " › " + esc(s.slug) : ""}</span><span class="sn-title">${esc(s.title.length > 62 ? s.title.slice(0, 60) + "…" : s.title)}</span><span class="sn-desc">${esc(s.desc.length > 162 ? s.desc.slice(0, 160) + "…" : s.desc)}</span>`;
    }
  }

  // ------------------------------------------------------------ media library
  let mediaSel = null;
  $("#media-upload").addEventListener("click", async () => { const up = await uploadFiles(await pickFiles(true)); if (up.length) { await getMedia(true); drawMedia(); } });
  $("#media-import").addEventListener("click", async () => { if (await importFromLink()) { await getMedia(true); drawMedia(); } });
  $("#media-search").addEventListener("input", () => drawMedia());
  async function loadMedia() { $("#media-grid").innerHTML = '<p class="hint">Loading…</p>'; try { await getMedia(true); drawMedia(); } catch (e) { $("#media-grid").innerHTML = `<p class="hint">${esc(e.message)}</p>`; } }
  function drawMedia() {
    const q = $("#media-search").value.trim().toLowerCase();
    const rows = media.filter((m) => !q || (m.name + " " + m.alt).toLowerCase().includes(q));
    const total = media.reduce((a, m) => a + (+m.bytes || 0), 0);
    $("#media-count").textContent = `${media.length} photo${media.length === 1 ? "" : "s"} · ${fmtBytes(total)}${media.some((m) => !m.alt) ? ` · ${media.filter((m) => !m.alt).length} without a description` : ""}`;
    $("#media-grid").innerHTML = rows.length ? rows.map((m) => `<button type="button" class="tile${mediaSel === +m.id ? " sel" : ""}${m.alt ? "" : " noalt"}" data-id="${m.id}"><img src="${esc(m.url)}" alt="" loading="lazy"><span>${esc(m.alt || m.name)}</span></button>`).join("")
      : `<div class="card"><p>${q ? "No photos match your search." : "No photos yet. Upload photos, or add free photos from Unsplash or Pexels with a link."}</p>${q ? "" : '<button class="btn ghost small" id="media-stock">Download the starter photos</button>'}</div>`;
    $$("#media-grid .tile").forEach((t) => t.onclick = () => openMedia(+t.dataset.id));
    $("#media-stock") && ($("#media-stock").onclick = async () => { toast("Downloading starter photos…"); try { await api("media_fetch_stock", {}); await loadMedia(); toast("Starter photos added"); } catch (e) { toast(e.message, true); } });
  }
  async function openMedia(id) {
    const m = media.find((x) => +x.id === id); if (!m) return;
    mediaSel = id; drawMedia();
    const box = $("#media-detail"); box.hidden = false;
    const full = new URL(m.url, location.href).href;
    box.innerHTML = `<div class="md-top"><h3>Photo details</h3><button class="link" id="md-close">Close</button></div>
      <a href="${esc(m.url)}" target="_blank" rel="noopener"><img class="md-img" src="${esc(m.url)}" alt=""></a>
      <label for="md-alt">Description <small>(for screen readers and Google)</small></label><textarea id="md-alt" rows="2" maxlength="300">${esc(m.alt)}</textarea>
      <label for="md-name">File name</label><input id="md-name" value="${esc(m.name)}" maxlength="200">
      <button class="btn small" id="md-save">Save details</button>
      <dl class="md-facts"><dt>Size</dt><dd>${m.width ? `${m.width} × ${m.height} px · ` : ""}${fmtBytes(+m.bytes || 0)}</dd><dt>Added</dt><dd>${fmt(m.created_at)}</dd>
        ${m.source ? `<dt>Source</dt><dd>${/^https?:/.test(m.source) ? `<a href="${esc(m.source)}" target="_blank" rel="noopener">Original photo</a>` : esc(m.source)}</dd>` : ""}
        <dt>Address</dt><dd class="copyrow"><input readonly value="${esc(full)}"><button class="btn ghost small" id="md-copy">Copy</button></dd></dl>
      <h4>Where it's used</h4><div id="md-used" class="hint">Checking…</div>
      <p><button class="link danger" id="md-del">Delete photo</button></p>`;
    $("#md-close").onclick = () => { box.hidden = true; mediaSel = null; drawMedia(); };
    $("#md-copy").onclick = () => navigator.clipboard.writeText(full).then(() => toast("Address copied"));
    $("#md-save").onclick = async () => { try { const d = await api("media_update", { id, alt: $("#md-alt").value, name: $("#md-name").value }); Object.assign(m, d.media); drawMedia(); toast("Photo details saved"); } catch (e) { toast(e.message, true); } };
    $("#md-del").onclick = async () => {
      try { await api("media_delete", { id }); }
      catch (e) {
        if (e.status !== 409) return toast(e.message, true);
        if (!confirm(`This photo is used in:\n• ${e.data.used.join("\n• ")}\n\nDelete it anyway? Those places will show no photo (or the online copy for starter photos).`)) return;
        try { await api("media_delete", { id, force: true }); } catch (e2) { return toast(e2.message, true); }
      }
      media = media.filter((x) => +x.id !== id); box.hidden = true; mediaSel = null; drawMedia(); toast("Photo deleted");
    };
    try { const u = await api("media_usage", { id }); $("#md-used").innerHTML = u.used.length ? `<ul class="used">${u.used.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "Not used anywhere yet."; } catch { $("#md-used").textContent = ""; }
    if (innerWidth < 900) box.scrollIntoView({ behavior: "smooth" });
  }

  // ------------------------------------------------------------ projects
  let proj = null, pSlugTouched = false;
  const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  async function loadProjects() {
    $("#proj-editor").hidden = true; $("#proj-index").hidden = false;
    if (!$("#p-sector").options.length || $("#p-sector").options.length === 1) $("#p-sector").insertAdjacentHTML("beforeend", (schema?.sectors || []).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join(""));
    try {
      const { projects } = await api("projects_list", {});
      const sec = Object.fromEntries((schema?.sectors || []).map((s) => [s.id, s]));
      $("#proj-list").innerHTML = projects.length ? `<p class="hint">Use the arrows to set the order projects appear in.</p><table class="art-table"><thead><tr><th></th><th>Project</th><th>Sector</th><th>Status</th><th>Website</th><th></th></tr></thead><tbody>${
        projects.map((p, i) => `<tr data-id="${p.id}"><td class="ord"><button class="link up" ${i ? "" : "disabled"} title="Move up">↑</button><button class="link down" ${i < projects.length - 1 ? "" : "disabled"} title="Move down">↓</button></td>
          <td><div class="p-cell">${p.cover_url ? `<img src="${esc(imgSrc(p.cover_url))}" alt="">` : '<span class="noimg"></span>'}<span>${esc(p.title)}<br><small class="hint">${esc([p.location, p.year].filter(Boolean).join(" · "))}</small></span></div></td>
          <td>${p.sector && sec[p.sector] ? `<span class="sector-dot" style="--c:${sec[p.sector].color}"></span>${esc(sec[p.sector].name)}` : "—"}</td><td>${esc(p.status || "—")}</td>
          <td><span class="status-pill${+p.published ? " live" : ""}">${+p.published ? "Published" : "Draft"}</span></td><td><button class="link" data-edit="${p.id}">Edit</button></td></tr>`).join("")
      }</tbody></table>` : '<div class="card"><p>No projects yet. Click “Add a project” to add your first case study. The Projects page stays hidden until you turn it on.</p></div>';
      $$("#proj-list [data-edit]").forEach((b) => b.addEventListener("click", () => editProject(+b.dataset.edit)));
      const ids = projects.map((p) => +p.id);
      $$("#proj-list tr[data-id]").forEach((tr, i) => {
        const go = async (d) => { const j = i + d; [ids[i], ids[j]] = [ids[j], ids[i]]; try { await api("projects_sort", { ids }); loadProjects(); } catch (e) { toast(e.message, true); } };
        $(".up", tr).onclick = () => go(-1); $(".down", tr).onclick = () => go(1);
      });
    } catch (e) { $("#proj-list").innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  $("#proj-new").addEventListener("click", () => editProject(null));
  $("#proj-back").addEventListener("click", () => loadProjects());
  async function editProject(id) {
    if (id) { try { proj = (await api("project_get", { id })).project; pSlugTouched = true; } catch (e) { return toast(e.message, true); } }
    else { proj = { title: "", slug: "", sector: "", status: "", client: "", location: "", year: "", value: "", summary: "", body: "", cover_url: "", gallery: [], published: 0 }; pSlugTouched = false; }
    $("#proj-index").hidden = true; $("#proj-editor").hidden = false;
    ["title", "slug", "sector", "status", "client", "location", "year", "value", "summary", "body"].forEach((k) => ($(`#p-${k}`).value = proj[k] || ""));
    drawProjStatus(); drawProjCover(); drawGallery(); $("#p-title").focus(); window.scrollTo(0, 0);
  }
  function drawProjStatus() {
    const pub = !!+proj.published, s = $("#proj-status");
    s.textContent = pub ? "Published" : proj.id ? "Draft" : "New project"; s.classList.toggle("live", pub);
    $("#p-publish").textContent = pub ? "Update published project" : "Publish";
    $("#p-unpublish").hidden = !pub; $("#p-view").hidden = !pub || !settingsState.projects_enabled; $("#p-view").href = `../projects/${encodeURIComponent(proj.slug)}`;
    $("#p-delete").hidden = !proj.id;
  }
  function coverSlot(box, get, setUrl) {
    const draw = () => {
      const src = imgSrc(get());
      box.innerHTML = `<div class="preview${src ? " has" : ""}" style="${src ? `background-image:url('${esc(src)}')` : ""}">No cover photo</div>
        <div class="row-btns"><button type="button" class="btn ghost small up">${src ? "Replace" : "Choose photo"}</button>${src ? '<button type="button" class="link danger rm">Remove</button>' : ""}</div>`;
      $(".up", box).onclick = async () => { const [m] = await choosePhotos(); if (m) { setUrl(m.url); draw(); } };
      $(".rm", box) && ($(".rm", box).onclick = () => { setUrl(""); draw(); });
    };
    draw();
  }
  const drawProjCover = () => coverSlot($("#p-cover"), () => proj.cover_url, (u) => (proj.cover_url = u));
  function drawGallery() {
    const box = $("#p-gallery");
    box.innerHTML = proj.gallery.map((g, i) => `<div class="g-item" data-i="${i}"><img src="${esc(imgSrc(g.url))}" alt=""><input value="${esc(g.alt)}" placeholder="Photo description"><div class="g-tools"><button type="button" class="link l">←</button><button type="button" class="link r">→</button><button type="button" class="link danger x">Remove</button></div></div>`).join("")
      + '<button type="button" class="add g-add">+ Add photos</button>';
    $$(".g-item", box).forEach((el) => {
      const i = +el.dataset.i;
      $("input", el).oninput = (e) => (proj.gallery[i].alt = e.target.value);
      $(".l", el).onclick = () => move(proj.gallery, i, -1) && drawGallery();
      $(".r", el).onclick = () => move(proj.gallery, i, 1) && drawGallery();
      $(".x", el).onclick = () => { proj.gallery.splice(i, 1); drawGallery(); };
    });
    $(".g-add", box).onclick = async () => { const rows = await choosePhotos({ multiple: true }); rows.forEach((m) => proj.gallery.push({ url: m.url, alt: m.alt || "" })); drawGallery(); };
  }
  $("#p-title").addEventListener("input", (e) => { if (!pSlugTouched) $("#p-slug").value = slugify(e.target.value); });
  $("#p-slug").addEventListener("input", () => { pSlugTouched = true; });
  async function saveProject(publish) {
    const title = $("#p-title").value.trim(), slug = slugify($("#p-slug").value || title);
    if (!title) return toast("Add a project name first.", true);
    const body = { id: proj.id || 0, title, slug, cover_url: proj.cover_url || "", gallery: proj.gallery, published: publish };
    ["sector", "status", "client", "location", "year", "value", "summary", "body"].forEach((k) => (body[k] = $(`#p-${k}`).value));
    try {
      const d = await api("project_save", body); proj = d.project; $("#p-slug").value = proj.slug; pSlugTouched = true; drawProjStatus();
      toast(publish === true ? (settingsState.projects_enabled ? "Published. It's live on the website." : "Published. Turn on the Projects page to show it on the website.") : publish === false ? "Unpublished. It's now a draft." : "Draft saved");
    } catch (e) { toast(e.message, true); }
  }
  $("#p-save").addEventListener("click", () => saveProject(null));
  $("#p-publish").addEventListener("click", () => saveProject(true));
  $("#p-unpublish").addEventListener("click", () => saveProject(false));
  $("#p-delete").addEventListener("click", async () => {
    if (!proj.id || !confirm(`Delete "${proj.title}"? This can't be undone.`)) return;
    try { await api("project_delete", { id: proj.id }); toast("Project deleted"); loadProjects(); } catch (e) { toast(e.message, true); }
  });

  // ------------------------------------------------------------ articles
  let art = null, slugTouched = false;
  async function loadArticles() {
    $("#art-editor").hidden = true; $("#art-index").hidden = false;
    try {
      const { articles } = await api("articles_list", {});
      $("#art-list").innerHTML = articles.length ? `<table class="art-table"><thead><tr><th>Title</th><th>Status</th><th>Last edited</th><th></th></tr></thead><tbody>${
        articles.map((a) => `<tr><td>${esc(a.title)}</td><td><span class="status-pill${+a.published ? " live" : ""}">${+a.published ? "Published" : "Draft"}</span></td><td>${fmt(a.updated_at)}</td><td><button class="link" data-edit="${a.id}">Edit</button></td></tr>`).join("")
      }</tbody></table>` : '<div class="card"><p>No articles yet. Click “Write an article” to start your first one.</p></div>';
      $$("#art-list [data-edit]").forEach((b) => b.addEventListener("click", () => editArticle(+b.dataset.edit)));
    } catch (e) { $("#art-list").innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  $("#art-new").addEventListener("click", () => editArticle(null));
  $("#art-back").addEventListener("click", () => loadArticles());
  async function editArticle(id) {
    if (id) { try { art = (await api("article_get", { id })).article; slugTouched = true; } catch (e) { return toast(e.message, true); } }
    else { art = { title: "", slug: "", excerpt: "", body: "", cover_url: "", published: 0 }; slugTouched = false; }
    $("#art-index").hidden = true; $("#art-editor").hidden = false;
    $("#a-title").value = art.title; $("#a-slug").value = art.slug; $("#a-excerpt").value = art.excerpt || ""; $("#a-body").value = art.body || "";
    setPreview(false); drawArtStatus(); coverSlot($("#a-cover"), () => art.cover_url, (u) => (art.cover_url = u)); $("#a-title").focus();
  }
  function drawArtStatus() {
    const pub = !!+art.published, s = $("#art-status");
    s.textContent = pub ? "Published" : art.id ? "Draft" : "New article"; s.classList.toggle("live", pub);
    $("#a-publish").textContent = pub ? "Update published article" : "Publish";
    $("#a-unpublish").hidden = !pub; $("#a-view").hidden = !pub || !settingsState.articles_enabled; $("#a-view").href = `../articles/${encodeURIComponent(art.slug)}`;
    $("#a-delete").hidden = !art.id;
  }
  $("#a-title").addEventListener("input", (e) => { if (!slugTouched) $("#a-slug").value = slugify(e.target.value); });
  $("#a-slug").addEventListener("input", () => { slugTouched = true; });
  async function saveArticle(publish) {
    const title = $("#a-title").value.trim(), slug = slugify($("#a-slug").value || title);
    if (!title) return toast("Add a title first.", true);
    if (!slug) return toast("Add a web address.", true);
    try {
      const d = await api("article_save", { id: art.id || 0, title, slug, excerpt: $("#a-excerpt").value, body: $("#a-body").value, cover_url: art.cover_url || "", published: publish });
      art = d.article; $("#a-slug").value = art.slug; slugTouched = true; drawArtStatus();
      toast(publish === true ? (settingsState.articles_enabled ? "Published. It's live on the website." : "Published. Turn on the Articles page to show it.") : publish === false ? "Unpublished. It's now a draft." : "Draft saved");
    } catch (e) { toast(e.message, true); }
  }
  $("#a-save").addEventListener("click", () => saveArticle(null));
  $("#a-publish").addEventListener("click", () => saveArticle(true));
  $("#a-unpublish").addEventListener("click", () => saveArticle(false));
  $("#a-delete").addEventListener("click", async () => {
    if (!art.id || !confirm(`Delete "${art.title}"? This can't be undone.`)) return;
    try { await api("article_delete", { id: art.id }); toast("Article deleted"); loadArticles(); } catch (e) { toast(e.message, true); }
  });
  function wrapSel(before, after = before, placeholder = "text") { const t = $("#a-body"), s = t.selectionStart, e = t.selectionEnd; t.setRangeText(before + (t.value.slice(s, e) || placeholder) + after, s, e, "select"); t.focus(); }
  function linePrefix(prefix) {
    const t = $("#a-body"); let s = t.selectionStart; const e = t.selectionEnd; s = t.value.lastIndexOf("\n", s - 1) + 1;
    const out = t.value.slice(s, e).split("\n").map((l, i) => (typeof prefix === "function" ? prefix(i) : prefix) + l.replace(/^(#{1,6} |> |- |\d+\. )/, "")).join("\n");
    t.setRangeText(out, s, e, "end"); t.focus();
  }
  $$(".md-tools [data-md]").forEach((b) => b.addEventListener("click", async () => {
    const m = b.dataset.md;
    if (m === "b") wrapSel("**"); else if (m === "i") wrapSel("_");
    else if (m === "h2") linePrefix("## "); else if (m === "h3") linePrefix("### ");
    else if (m === "ul") linePrefix("- "); else if (m === "ol") linePrefix((i) => `${i + 1}. `); else if (m === "quote") linePrefix("> ");
    else if (m === "link") { const url = prompt("Link address (https://…)"); if (url) wrapSel("[", `](${url})`, "link text"); }
    else if (m === "img") { const [ph] = await choosePhotos(); if (ph) { const t = $("#a-body"); t.setRangeText(`\n![${ph.alt || "Photo description"}](${ph.url})\n`, t.selectionStart, t.selectionEnd, "end"); t.focus(); } }
  }));
  function setPreview(on) {
    $("#md-preview").setAttribute("aria-pressed", on); $("#a-preview").hidden = !on; $("#a-body").hidden = on;
    if (on) $("#a-preview").innerHTML = DOMPurify.sanitize(marked.parse($("#a-body").value || "*Nothing written yet.*"));
  }
  $("#md-preview").addEventListener("click", () => setPreview($("#md-preview").getAttribute("aria-pressed") !== "true"));

  // ------------------------------------------------------------ analytics
  let anDays = 30, anData = null;
  $$("#an-range button").forEach((b) => b.addEventListener("click", () => { anDays = +b.dataset.d; $$("#an-range button").forEach((x) => x.classList.toggle("on", x === b)); loadAnalytics(); }));
  const SRC = { direct: ["Direct / typed in", COLORS.ink], search: ["Search engines", COLORS.blue], social: ["Social media", COLORS.orange], referral: ["Other websites", COLORS.green], campaign: ["Ads & campaigns", "#A855F7"] };
  const DEV = { desktop: ["Desktop", COLORS.ink], mobile: ["Mobile", COLORS.blue], tablet: ["Tablet", COLORS.green] };
  const PAGE_NAMES = { home: "Home", about: "About", services: "Services", water: "Water", energy: "Energy", "data-centres": "Data Centres", logistics: "Logistics", contact: "Contact", projects: "Projects", project: "Project pages", articles: "Articles", article: "Article pages" };
  let regionNames = null; try { regionNames = new Intl.DisplayNames(["en"], { type: "region" }); } catch {}
  async function loadAnalytics() {
    const box = $("#an"); box.innerHTML = '<p class="hint">Loading…</p>';
    try {
      const d = anData = await api("analytics", { days: anDays });
      const perVisit = d.visitors ? (d.views / d.visitors).toFixed(1) : "0";
      const top = d.sources[0] ? (SRC[d.sources[0].k] || [d.sources[0].k])[0] : "—";
      box.innerHTML = `
        ${!d.first_day ? '<div class="card note"><p><strong>Visitor counting has just started.</strong> Numbers will appear here as people visit the website.</p></div>' : ""}
        <div class="stats">
          <div class="stat"><span class="lbl">Visitors</span><b>${d.visitors}</b><span class="hint">${anDays === 365 ? "last 12 months" : `last ${anDays} days`}</span></div>
          <div class="stat"><span class="lbl">Page views</span><b>${d.views}</b><span class="hint">all pages</span></div>
          <div class="stat"><span class="lbl">Pages per visit</span><b>${perVisit}</b><span class="hint">on average</span></div>
          <div class="stat"><span class="lbl">Top traffic source</span><b class="txt">${esc(top)}</b><span class="hint">${d.first_day ? `counting since ${fmtDay(d.first_day)}` : ""}</span></div>
        </div>
        <div class="card chart-card"><div class="card-head"><h3>Visitors and page views</h3></div><div id="an-line"></div></div>
        <div class="dash-grid">
          <div class="card"><h3>Most visited pages</h3><div id="an-pages"></div></div>
          <div class="card"><h3>Traffic sources</h3><div id="an-src"></div>${d.referrers.length ? `<h4 class="mini-h">Websites sending visitors</h4><div id="an-refs"></div>` : ""}</div>
          <div class="card"><h3>Devices</h3><div id="an-dev"></div></div>
          <div class="card"><h3>Visitor locations</h3><div id="an-geo"></div></div>
        </div>
        <div class="card"><div class="card-head"><h3>Monthly report</h3><span class="hint">Last 12 months</span></div><div id="an-month-chart"></div>
          <table class="art-table month-table"><thead><tr><th>Month</th><th>Visitors</th><th>Page views</th><th>Enquiries</th></tr></thead><tbody>${
            lastMonths(12).reverse().map((m) => { const r = d.monthly.find((x) => x.m === m) || { visitors: 0, views: 0, enquiries: 0 }; return `<tr><td>${new Date(m + "-01T00:00:00Z").toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" })}</td><td>${r.visitors}</td><td>${r.views}</td><td>${r.enquiries}</td></tr>`; }).join("")
          }</tbody></table></div>`;
      const labels = d.series.map((x) => fmtDay(x.day));
      Charts.line($("#an-line"), labels, [{ name: "Visitors", values: d.series.map((x) => x.visitors), color: COLORS.blue }, { name: "Page views", values: d.series.map((x) => x.views), color: COLORS.green }], { height: 260, label: "Visitors and page views" });
      Charts.hbars($("#an-pages"), d.pages.map((p) => ({ label: PAGE_NAMES[p.page] || p.page, value: +p.visitors, sub: `${p.views} view${+p.views === 1 ? "" : "s"} · ${p.path}` })), { color: COLORS.blue });
      Charts.donut($("#an-src"), d.sources.map((s) => ({ label: (SRC[s.k] || [s.k])[0], value: +s.visitors, color: (SRC[s.k] || [0, COLORS.grey])[1] })), { unit: "visitors" });
      d.referrers.length && Charts.hbars($("#an-refs"), d.referrers.map((r) => ({ label: r.k, value: +r.visitors })), { color: COLORS.green });
      Charts.donut($("#an-dev"), d.devices.map((s) => ({ label: (DEV[s.k] || [s.k])[0], value: +s.visitors, color: (DEV[s.k] || [0, COLORS.grey])[1] })), { unit: "visitors" });
      Charts.hbars($("#an-geo"), d.countries.map((c) => ({ label: c.k ? (regionNames?.of(c.k) || c.k) : "Unknown", value: +c.visitors })), { color: COLORS.orange });
      const months = lastMonths(12), mm = Object.fromEntries(d.monthly.map((r) => [r.m, r]));
      Charts.bars($("#an-month-chart"), months.map(monthLabel), months.map((m) => +(mm[m]?.visitors || 0)), { color: COLORS.blue, label: "Visitors per month", height: 200 });
    } catch (e) { box.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  $("#an-export").addEventListener("click", () => {
    if (!anData) return;
    const rows = [["Month", "Visitors", "Page views", "Enquiries"], ...lastMonths(12).map((m) => { const r = anData.monthly.find((x) => x.m === m) || {}; return [m, r.visitors || 0, r.views || 0, r.enquiries || 0]; })];
    downloadCsv(`fluxiovate-monthly-report-${new Date().toISOString().slice(0, 7)}.csv`, rows);
  });

  // ------------------------------------------------------------ domain & website settings
  let settingsState = {};
  async function loadSettings() {
    if (!can("settings")) { settingsState = { articles_enabled: true, projects_enabled: true, https: location.protocol === "https:" }; return; }
    try {
      settingsState = await api("settings_get", {});
      syncSwitches();
      $("#s-notify").value = settingsState.notify_emails || "";
      $("#s-maint-msg").value = settingsState.maintenance_message || "";
    } catch {}
  }
  function syncSwitches() {
    const set = (sel, on, lblSel) => { $$(sel).forEach((x) => (x.checked = on)); $$(lblSel).forEach((x) => (x.textContent = on ? "On" : "Off")); };
    set("#s-articles, #s-articles2", !!settingsState.articles_enabled, ".s-articles-label");
    set("#s-projects, #s-projects2", !!settingsState.projects_enabled, ".s-projects-label");
    set("#s-online", !settingsState.maintenance, "#s-online-label");
    set("#s-index", !settingsState.noindex, "#s-index-label");
  }
  async function saveSetting(body, okMsg) {
    try { await api("settings_save", body); Object.assign(settingsState, body); syncSwitches(); toast(okMsg); }
    catch (e) { syncSwitches(); toast(e.message, true); }
  }
  $$("#s-articles, #s-articles2").forEach((el) => el.addEventListener("change", (e) => saveSetting({ articles_enabled: e.target.checked }, e.target.checked ? "Articles page is now on the website" : "Articles page is now hidden")));
  $$("#s-projects, #s-projects2").forEach((el) => el.addEventListener("change", (e) => saveSetting({ projects_enabled: e.target.checked }, e.target.checked ? "Projects page is now on the website" : "Projects page is now hidden")));
  $("#s-online").addEventListener("change", (e) => {
    if (!e.target.checked && !confirm("Take the website offline? Visitors will see a “Back soon” page until you turn it back on.")) { e.target.checked = true; return; }
    saveSetting({ maintenance: !e.target.checked }, e.target.checked ? "The website is online" : "Visitors now see the “Back soon” page");
  });
  $("#s-index").addEventListener("change", (e) => {
    if (!e.target.checked && !confirm("Hide the website from Google and other search engines? It can take weeks to reappear after you turn this back on.")) { e.target.checked = true; return; }
    saveSetting({ noindex: !e.target.checked }, e.target.checked ? "Search engines can find the website" : "The website is hidden from search engines");
  });
  $("#s-maint-save").addEventListener("click", () => saveSetting({ maintenance_message: $("#s-maint-msg").value }, "Message saved"));
  $("#notify-form").addEventListener("submit", (e) => { e.preventDefault(); saveSetting({ notify_emails: $("#s-notify").value }, "Notification emails saved"); });
  $("#s-test-email").addEventListener("click", async () => { try { const d = await api("test_email", {}); toast(d.ok ? `Test email sent to ${d.sent_to.join(", ")}. Check the inbox and spam folder.` : "The server couldn't send the email.", !d.ok); } catch (e) { toast(e.message, true); } });
  async function loadSite() {
    await loadSettings(); renderNav();
    const box = $("#domain-box");
    const draw = (ssl) => {
      box.innerHTML = `<ul class="status-list">
        <li><span>Domain</span><b>${esc(settingsState.domain)}</b></li>
        <li><span>Website address</span><a href="${esc(settingsState.site_url)}" target="_blank" rel="noopener">${esc(settingsState.site_url)}</a></li>
        <li><span>Secure connection (HTTPS)</span><span class="status-pill ${settingsState.https ? "live" : "warn"}">${settingsState.https ? "On" : "Off"}</span></li>
        <li><span>SSL certificate</span>${ssl ? (ssl.valid ? `<span class="status-pill live">Valid until ${esc(ssl.expires)}</span>` : '<span class="status-pill warn">Not found</span>') : '<span class="hint">Checking…</span>'}</li>
        ${ssl && ssl.issuer ? `<li><span>Issued by</span><span>${esc(ssl.issuer)}</span></li>` : ""}
      </ul>
      <p class="help">The certificate renews automatically through the hosting (Hostinger). The domain name and its DNS records are managed at the domain registrar (Squarespace Domains). Email stays with Google Workspace.</p>
      <button class="link" id="ssl-refresh">Check again</button>`;
      $("#ssl-refresh").onclick = async () => { draw(null); try { draw((await api("ssl_check", { refresh: true })).ssl); } catch (e) { toast(e.message, true); } };
    };
    draw(null);
    try { draw((await api("ssl_check", {})).ssl); } catch { draw({ valid: false }); }
  }
  function renderNav() { if (schema && can("content")) renderFields($("#nav-fields"), "Navigation & footer"); else $("#nav-fields").innerHTML = '<p class="hint">Editing the menu needs page editing access.</p>'; }

  // ------------------------------------------------------------ account & security
  function loadAccount() {
    $("#acct-name").value = me.name; $("#acct-email").value = me.email; $("#acct-pw-row").hidden = true;
    drawTfa(); loadActivity();
    if (can("users")) loadUsers();
  }
  $("#acct-email").addEventListener("input", () => ($("#acct-pw-row").hidden = $("#acct-email").value.trim().toLowerCase() === me.email));
  $("#acct-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { const d = await api("account_update", { name: $("#acct-name").value, email: $("#acct-email").value, password: $("#acct-pw").value }); me = { ...me, ...d.user }; $("#who").textContent = me.name; $("#acct-pw").value = ""; $("#acct-pw-row").hidden = true; toast("Your details are saved"); }
    catch (err) { toast(err.message, true); }
  });
  $("#act-all").addEventListener("change", loadActivity);
  const device = (ua) => {
    if (!ua) return "Unknown device";
    const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
    const o = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return o ? `${b} on ${o}` : b;
  };
  async function loadActivity() {
    try {
      const d = await api("login_activity", { all: $("#act-all").checked });
      $("#activity").innerHTML = d.activity.length ? `<table class="art-table"><thead><tr><th>When</th>${d.all ? "<th>Account</th>" : ""}<th>Result</th><th>Device</th><th>IP address</th></tr></thead><tbody>${
        d.activity.map((a) => `<tr><td>${fmt(a.created_at)}</td>${d.all ? `<td>${esc(a.email)}</td>` : ""}<td>${a.kind === "reset" ? '<span class="status-pill">Password reset requested</span>' : +a.success ? '<span class="status-pill live">Signed in</span>' : '<span class="status-pill warn">Failed sign in</span>'}</td><td>${esc(device(a.user_agent))}</td><td>${esc(a.ip)}</td></tr>`).join("")
      }</tbody></table><p class="help">If you see a sign in you don't recognise, change your password and turn on two-step sign in.</p>` : '<p class="hint">No sign-in activity yet.</p>';
    } catch (e) { $("#activity").innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  const roleName = { owner: "Owner", manager: "Manager", editor: "Editor" };
  function showLink(link, label) {
    const box = $("#invite-result"); box.hidden = false;
    box.innerHTML = `<p><strong>${esc(label)}</strong> Send this private link to them. It works once.</p><div class="copyrow"><input readonly value="${esc(link)}"><button class="btn small" type="button">Copy</button></div>`;
    $("button", box).onclick = async () => { try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch { $("input", box).select(); } };
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  $("#invite-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const d = await api("user_invite", { name: $("#i-name").value.trim(), email: $("#i-email").value.trim(), role: $("#i-role").value });
      showLink(d.link, `Invite link for ${$("#i-name").value.trim()} (valid 7 days).`); e.target.reset(); loadUsers();
    } catch (err) { toast(err.message, true); }
  });
  async function loadUsers() {
    try {
      const { users } = await api("users_list", {});
      $("#user-list").innerHTML = `<table class="art-table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Two-step</th><th>Last sign in</th><th></th></tr></thead><tbody>${users.map((u) => {
        const self = +u.id === me.id;
        return `<tr data-id="${u.id}"><td>${esc(u.name)}<br><small class="hint">${esc(u.email)}</small></td>
          <td>${self ? roleName[u.role] : `<select class="u-role">${Object.keys(roleName).map((r) => `<option value="${r}"${r === u.role ? " selected" : ""}>${roleName[r]}</option>`).join("")}</select>`}</td>
          <td>${+u.pending ? '<span class="status-pill">Invited</span>' : +u.active ? '<span class="status-pill live">Active</span>' : '<span class="status-pill">Disabled</span>'}</td>
          <td>${+u.totp_enabled ? "On" : "Off"}</td><td>${fmt(u.last_login_at) || "—"}</td>
          <td class="u-acts">${self ? "<small class='hint'>You</small>" : `<button class="link u-link">${+u.pending ? "New invite link" : "Password link"}</button>
            ${+u.totp_enabled ? '<button class="link u-2fa">Reset two-step</button>' : ""}
            <button class="link u-active">${+u.active ? "Disable" : "Enable"}</button><button class="link danger u-del">Delete</button>`}</td></tr>`;
      }).join("")}</tbody></table>`;
      $$("#user-list tr[data-id]").forEach((tr) => {
        const id = +tr.dataset.id, u = users.find((x) => +x.id === id), name = u.name;
        const run = async (action, body, ok) => { try { const d = await api(action, { id, ...body }); ok && ok(d); loadUsers(); } catch (e) { toast(e.message, true); loadUsers(); } };
        $(".u-role", tr) && ($(".u-role", tr).onchange = (e) => run("user_update", { role: e.target.value }, () => toast(`${name} is now ${roleName[e.target.value]}`)));
        $(".u-link", tr) && ($(".u-link", tr).onclick = () => run("user_link", {}, (d) => showLink(d.link, `Set-password link for ${name} (valid 3 days).`)));
        $(".u-2fa", tr) && ($(".u-2fa", tr).onclick = () => confirm(`Turn off two-step sign in for ${name}? They can set it up again.`) && run("user_reset_2fa", {}, () => toast("Two-step sign in reset")));
        $(".u-active", tr) && ($(".u-active", tr).onclick = () => run("user_update", { active: !+u.active }, () => toast(+u.active ? `${name} can no longer sign in` : `${name} can sign in again`)));
        $(".u-del", tr) && ($(".u-del", tr).onclick = () => confirm(`Delete ${name}'s account? This can't be undone.`) && run("user_delete", {}, () => toast("User deleted")));
      });
    } catch (e) { $("#user-list").innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  function drawTfa() {
    const box = $("#tfa-box");
    if (me.totp_enabled) {
      box.innerHTML = `<p><span class="status-pill live">On</span> Signing in asks for a code from your authenticator app.</p>
        <form id="tfa-off" class="inline"><input type="password" id="tfa-off-pw" placeholder="Your password" autocomplete="current-password" required><button class="btn ghost small">Turn off</button></form>`;
      $("#tfa-off").onsubmit = async (e) => { e.preventDefault(); try { await api("totp_disable", { password: $("#tfa-off-pw").value }); me.totp_enabled = false; drawTfa(); toast("Two-step sign in turned off"); } catch (err) { toast(err.message, true); } };
    } else {
      box.innerHTML = `<p><span class="status-pill warn">Off</span> Add a second step when signing in: a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy or 1Password).</p><button class="btn small" id="tfa-start">Set up two-step sign in</button>`;
      $("#tfa-start").onclick = tfaSetup;
    }
  }
  async function tfaSetup() {
    try {
      const d = await api("totp_setup", {});
      const qr = qrcode(0, "M"); qr.addData(d.uri); qr.make();
      $("#tfa-box").innerHTML = `<ol class="steps"><li>Open your authenticator app and scan this code.<div class="qr">${qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true })}</div>
          <small class="hint">Can't scan? Enter this key instead: <code>${esc(d.secret)}</code></small></li>
        <li>Enter the 6-digit code the app shows.<form id="tfa-confirm" class="inline"><input id="tfa-confirm-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="123456"><button class="btn small">Turn on</button></form></li></ol>
        <button class="link" id="tfa-cancel">Cancel</button>`;
      $("#tfa-cancel").onclick = drawTfa;
      $("#tfa-confirm").onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api("totp_enable", { code: $("#tfa-confirm-code").value });
          me.totp_enabled = true;
          $("#tfa-box").innerHTML = `<p><span class="status-pill live">On</span> Two-step sign in is now on.</p>
            <p><strong>Save these recovery codes somewhere safe.</strong> Each one works once if you lose your phone. They won't be shown again.</p>
            <pre class="codes">${r.recovery_codes.join("\n")}</pre><button class="btn ghost small" id="codes-copy">Copy codes</button> <button class="btn small" id="codes-done">I've saved them</button>`;
          $("#codes-copy").onclick = () => navigator.clipboard.writeText(r.recovery_codes.join("\n")).then(() => toast("Codes copied"));
          $("#codes-done").onclick = drawTfa;
        } catch (err) { toast(err.message, true); }
      };
      $("#tfa-confirm-code").focus();
    } catch (e) { toast(e.message, true); }
  }
  $("#pw-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = $("#pw-msg"); m.className = "msg";
    if ($("#pw1").value !== $("#pw2").value) { m.textContent = "The new passwords don't match."; return; }
    try { await api("change_password", { current: $("#pw0").value, password: $("#pw1").value }); e.target.reset(); m.classList.add("ok"); m.textContent = "Password updated."; }
    catch (err) { m.textContent = err.message; }
  });

  start();
})();
