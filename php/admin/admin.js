/* Fluxiovate website admin (talks to api.php) */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (v) => JSON.parse(JSON.stringify(v ?? null));
  const fmt = (d) => (d ? new Date(d.replace(" ", "T") + "Z").toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" }) : "");
  let csrf = "", me = null;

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
    if (!r.ok) throw new Error(data.error || "Something went wrong.");
    if (data.csrf) csrf = data.csrf;
    return data;
  }
  async function refreshSession() { const s = await fetch("api.php?action=session", { credentials: "same-origin" }).then((r) => r.json()); csrf = s.csrf; return s; }
  function toast(msg, err = false) {
    const t = $("#toast"); if (!t) return alert(msg);
    t.textContent = msg; t.classList.toggle("err", err); t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 3400);
  }
  const can = (area) => me && me.can.includes(area);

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
  $("#tfa-form").addEventListener("submit", (ev) => { ev.preventDefault(); busy(ev.target, async () => {
    const d = await api("login_2fa", { code: $("#tfa-code").value.trim() }); enter(d.user);
  }); });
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
  function enter(user) {
    me = user;
    $("#login").hidden = true; $("#app").hidden = false;
    $("#who").textContent = user.name;
    $$("[data-can]").forEach((el) => (el.hidden = !can(el.dataset.can)));
    const first = $$(".tabs button").find((b) => !b.hidden);
    showTab(first.dataset.tab);
    if (can("enquiries")) loadInbox();
    if (can("content")) loadSchema();
    loadSettings();
  }
  $("#sign-out").addEventListener("click", async () => { try { await api("logout", {}); } catch {} location.href = location.pathname; });

  // ------------------------------------------------------------ tabs
  function showTab(tab) {
    $$(".tabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === tab));
    $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== tab));
    if (tab === "articles") loadArticles();
    if (tab === "users") loadUsers();
  }
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.tab !== "pages" && Object.keys(dirty).length && !confirm("You have unsaved changes on Pages. Leave without saving?")) return;
    showTab(b.dataset.tab);
  }));

  // ------------------------------------------------------------ uploads
  function pickFile() { return new Promise((res) => { const f = $("#file"); f.value = ""; f.onchange = () => res(f.files[0] || null); f.click(); }); }
  async function upload() {
    const file = await pickFile(); if (!file) return null;
    if (file.size > 10 * 1024 * 1024) { toast("Photos must be under 10 MB.", true); return null; }
    const fd = new FormData(); fd.append("file", file);
    toast("Uploading photo…");
    try { const d = await api("upload", fd, true); toast("Photo uploaded"); return d.url; } catch (e) { toast(e.message, true); return null; }
  }

  // ------------------------------------------------------------ enquiries
  let inqFilter = "new", inquiries = [], selected = null;
  $$(".filters button").forEach((b) => b.addEventListener("click", () => { inqFilter = b.dataset.f; $$(".filters button").forEach((x) => x.classList.toggle("on", x === b)); loadInbox(); }));
  async function loadInbox() {
    try {
      const d = await api("inq_list", { status: inqFilter });
      inquiries = d.inquiries; renderInbox();
      $("#new-count").textContent = d.new_count || ""; $("#new-count").hidden = !d.new_count;
    } catch (e) { $("#inq-list").innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  function renderInbox() {
    const list = $("#inq-list");
    if (!inquiries.length) { list.innerHTML = `<p class="empty">${inqFilter === "new" ? "No new enquiries." : "Nothing here yet."}</p>`; return; }
    list.innerHTML = inquiries.map((q) => `<button class="row ${q.status}${selected === q.id ? " sel" : ""}" data-id="${q.id}">
      <span class="dot"></span><span><strong>${esc(q.name)}</strong><span class="meta">${esc(q.organization || q.email)}${q.interest ? " · " + esc(q.interest) : ""}</span></span>
      <time>${new Date(q.created_at.replace(" ", "T") + "Z").toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</time></button>`).join("");
    $$(".row", list).forEach((r) => r.addEventListener("click", () => openInquiry(+r.dataset.id)));
  }
  async function openInquiry(id) {
    const q = inquiries.find((x) => +x.id === id); if (!q) return;
    selected = q.id;
    if (q.status === "new") { try { await api("inq_update", { id, status: "read" }); q.status = "read"; const n = +($("#new-count").textContent || 0) - 1; $("#new-count").textContent = n > 0 ? n : ""; $("#new-count").hidden = n <= 0; } catch {} }
    renderInbox();
    const subject = encodeURIComponent("Re: Your enquiry to Fluxiovate");
    $("#inq-detail").innerHTML = `
      <h2>${esc(q.name)}</h2><p class="hint">${fmt(q.created_at)}</p>
      <dl><dt>Email</dt><dd><a href="mailto:${esc(q.email)}">${esc(q.email)}</a></dd>
        <dt>Organization</dt><dd>${esc(q.organization || "—")}</dd><dt>Organization type</dt><dd>${esc(q.org_type || "—")}</dd>
        <dt>Area of interest</dt><dd>${esc(q.interest || "—")}</dd><dt>Status</dt><dd>${esc(q.status)}</dd></dl>
      <p class="message">${esc(q.message || "(No project details given)")}</p>
      <label for="q-notes">Internal notes <small>(only visible here)</small></label><textarea id="q-notes" rows="3" maxlength="5000">${esc(q.notes || "")}</textarea>
      <div class="acts">
        <a class="btn small" href="mailto:${esc(q.email)}?subject=${subject}">Reply by email</a>
        <button class="btn ghost small" id="q-save-notes">Save notes</button>
        ${q.status !== "archived" ? '<button class="btn ghost small" id="q-archive">Archive</button>' : '<button class="btn ghost small" id="q-unarchive">Move back to inbox</button>'}
        ${q.status === "read" ? '<button class="link" id="q-unread">Mark as new</button>' : ""}
        <button class="link danger" id="q-delete">Delete</button>
      </div>`;
    const act = async (body, done) => { try { await api("inq_update", { id, ...body }); done(); } catch (e) { toast(e.message, true); } };
    $("#q-save-notes").onclick = () => act({ notes: $("#q-notes").value }, () => { q.notes = $("#q-notes").value; toast("Notes saved"); });
    const moved = (label) => () => { toast(label); selected = null; $("#inq-detail").innerHTML = '<p class="empty">Select an enquiry to read it.</p>'; loadInbox(); };
    $("#q-archive") && ($("#q-archive").onclick = () => act({ status: "archived" }, moved("Archived")));
    $("#q-unarchive") && ($("#q-unarchive").onclick = () => act({ status: "read" }, moved("Moved back to inbox")));
    $("#q-unread") && ($("#q-unread").onclick = () => act({ status: "new" }, moved("Marked as new")));
    $("#q-delete").onclick = async () => {
      if (!confirm(`Delete the enquiry from ${q.name}? This can't be undone.`)) return;
      try { await api("inq_delete", { id }); moved("Enquiry deleted")(); } catch (e) { toast(e.message, true); }
    };
  }
  $("#export").addEventListener("click", () => {
    if (!inquiries.length) return toast("No enquiries to export.");
    const cols = ["created_at", "name", "organization", "email", "org_type", "interest", "message", "status", "notes"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.join(","), ...inquiries.map((q) => cols.map((c) => cell(q[c])).join(","))].join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `fluxiovate-enquiries-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  });

  // ------------------------------------------------------------ pages editor
  let schema = null, saved = {}, dirty = {}, curPage = null;
  async function loadSchema() {
    schema = await fetch("schema.json?v=" + Date.now(), { credentials: "same-origin" }).then((r) => r.json());
    saved = (await api("content_get", {})).content || {};
    const pages = schema.pages.filter((p) => schema.fields.some((f) => f.page === p));
    $("#page-list").innerHTML = pages.map((p) => `<button data-p="${esc(p)}">${esc(p)}</button>`).join("");
    $$("#page-list button").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.p)));
    showPage(pages.includes("Home") ? "Home" : pages[0]);
  }
  const current = (f) => (f.key in dirty ? dirty[f.key] : f.key in saved ? saved[f.key] : f.default);
  function showPage(p) {
    curPage = p;
    $$("#page-list button").forEach((b) => b.classList.toggle("on", b.dataset.p === p));
    const fields = schema.fields.filter((f) => f.page === p);
    const box = $("#fields"); box.innerHTML = "";
    [...new Set(fields.map((f) => f.section))].forEach((s) => {
      const g = document.createElement("div"); g.className = "group"; g.innerHTML = `<h2>${esc(s || p)}</h2>`;
      fields.filter((f) => f.section === s).forEach((f) => g.appendChild(fieldEditor(f)));
      box.appendChild(g);
    });
  }
  function markDirty(f, v, wrap) {
    dirty[f.key] = v; wrap.classList.add("changed");
    const n = Object.keys(dirty).length; $("#savebar").hidden = !n; $("#dirty-count").textContent = `${n} unsaved change${n === 1 ? "" : "s"}`;
  }
  function fieldEditor(f) {
    const wrap = document.createElement("div"); wrap.className = "field" + (f.key in dirty ? " changed" : "");
    const id = "f_" + f.key.replace(/[^a-z0-9]/gi, "_");
    wrap.innerHTML = `<div class="fl"><label for="${id}">${esc(f.label)}</label>${f.key in saved ? `<button class="link reset" type="button">${f.type === "socials" ? "Remove all" : "Restore original"}</button>` : ""}</div>`;
    const set = (v) => markDirty(f, v, wrap);
    const v = clone(current(f));
    const body = document.createElement("div");
    if (f.type === "text") { body.innerHTML = `<input id="${id}" value="${esc(v)}">`; $("input", body).addEventListener("input", (e) => set(e.target.value)); }
    else if (f.type === "textarea") { body.innerHTML = `<textarea id="${id}" rows="${Math.min(8, Math.max(2, Math.ceil(String(v).length / 90)))}">${esc(v)}</textarea>`; $("textarea", body).addEventListener("input", (e) => set(e.target.value)); }
    else if (f.type === "list") { body.innerHTML = `<textarea id="${id}" rows="${Math.max(3, v.length + 1)}">${esc(v.join("\n"))}</textarea><p class="help">One item per line.</p>`; $("textarea", body).addEventListener("input", (e) => set(e.target.value.split("\n").map((x) => x.trim()).filter(Boolean))); }
    else if (f.type === "pairs") pairsEditor(body, v, set, id);
    else if (f.type === "services") servicesEditor(body, v, set);
    else if (f.type === "image") imageEditor(body, v || { url: "", alt: "" }, set);
    else if (f.type === "socials") socialsEditor(body, v || [], set, id);
    wrap.appendChild(body);
    $(".reset", wrap)?.addEventListener("click", async () => {
      if (!confirm(f.type === "socials" ? "Remove all social media links?" : "Restore the original text for this field?")) return;
      try { await api("content_reset", { key: f.key }); delete saved[f.key]; delete dirty[f.key]; toast("Restored"); showPage(curPage); $("#savebar").hidden = !Object.keys(dirty).length; }
      catch (e) { toast(e.message, true); }
    });
    return wrap;
  }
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
    const platforms = schema.social_platforms || [];
    const draw = () => {
      box.innerHTML = items.length ? "" : '<p class="help">No social media links yet. Nothing shows on the website until you add one.</p>';
      items.forEach((s, i) => {
        const it = document.createElement("div"); it.className = "rep-item social-row";
        it.appendChild(tools(() => move(items, i, -1) && (set(clone(items)), draw()), () => move(items, i, 1) && (set(clone(items)), draw()), () => { items.splice(i, 1); set(clone(items)); draw(); }));
        it.insertAdjacentHTML("beforeend", `<div class="social-fields"><div><label>Platform</label><select>${platforms.map((p) => `<option${p === s.platform ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></div>
          <div><label>Link</label><input type="url" placeholder="https://www.linkedin.com/company/…" value="${esc(s.url)}"></div></div><p class="help warn" hidden>Links must start with https://</p>`);
        const warn = $(".warn", it);
        $("select", it).onchange = (e) => { s.platform = e.target.value; set(clone(items)); };
        $("input", it).oninput = (e) => { s.url = e.target.value.trim(); warn.hidden = !s.url || /^https?:\/\//i.test(s.url); set(clone(items)); };
        box.appendChild(it);
      });
      const add = document.createElement("button"); add.type = "button"; add.className = "add"; add.id = id; add.textContent = "+ Add a social media link";
      add.onclick = () => { const used = items.map((x) => x.platform); items.push({ platform: platforms.find((p) => !used.includes(p)) || platforms[0], url: "" }); set(clone(items)); draw(); $$("input", box).pop()?.focus(); };
      box.appendChild(add);
    };
    draw();
  }
  function imageEditor(box, v, set) {
    const draw = () => {
      box.innerHTML = `<div class="img-slot"><div class="preview${v.url ? " has" : ""}" style="${v.url ? `background-image:url('${esc(v.url)}')` : ""}">No photo yet</div>
        <div class="row-btns"><button type="button" class="btn ghost small up">${v.url ? "Replace photo" : "Upload photo"}</button>${v.url ? '<button type="button" class="link danger rm">Remove photo</button>' : ""}</div>
        <label>Photo description <small>(for screen readers and search engines)</small></label><input class="alt" value="${esc(v.alt || "")}"></div>`;
      $(".up", box).onclick = async () => { const url = await upload(); if (url) { v.url = url; set(clone(v)); draw(); } };
      $(".rm", box) && ($(".rm", box).onclick = () => { v.url = ""; set(clone(v)); draw(); });
      $(".alt", box).oninput = (e) => { v.alt = e.target.value; set(clone(v)); };
    };
    draw();
  }
  $("#save").addEventListener("click", async () => {
    const items = Object.entries(dirty).map(([key, value]) => ({ key, value }));
    if (!items.length) return;
    const bad = items.find((it) => Array.isArray(it.value) && it.value.some((x) => x && "platform" in x && !/^https?:\/\/\S+$/i.test(x.url || "")));
    if (bad) return toast("Each social media link needs a full address starting with https:// (or remove the empty row).", true);
    $("#save").disabled = true;
    try { await api("content_save", { items }); items.forEach((r) => (saved[r.key] = r.value)); dirty = {}; $("#savebar").hidden = true; showPage(curPage); toast("Saved. Your changes are live on the website."); }
    catch (e) { toast("Couldn't save: " + e.message, true); }
    finally { $("#save").disabled = false; }
  });
  $("#discard").addEventListener("click", () => { dirty = {}; $("#savebar").hidden = true; showPage(curPage); });
  window.addEventListener("beforeunload", (e) => { if (Object.keys(dirty).length) { e.preventDefault(); e.returnValue = ""; } });

  // ------------------------------------------------------------ articles
  let art = null, slugTouched = false, articlesOn = false;
  const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  async function loadArticles() {
    $("#art-editor").hidden = true; $("#art-index").hidden = false;
    $("#art-off-note").hidden = articlesOn;
    try {
      const { articles } = await api("articles_list", {});
      $("#art-list").innerHTML = articles.length ? `<table class="art-table"><thead><tr><th>Title</th><th>Status</th><th>Last edited</th><th></th></tr></thead><tbody>${
        articles.map((a) => `<tr><td>${esc(a.title)}</td><td><span class="status-pill${+a.published ? " live" : ""}">${+a.published ? "Published" : "Draft"}</span></td><td>${fmt(a.updated_at)}</td><td><button class="link" data-edit="${a.id}">Edit</button></td></tr>`).join("")
      }</tbody></table>` : '<div class="card"><p>No articles yet. Click “Write an article” to start your first one.</p></div>';
      $$("[data-edit]").forEach((b) => b.addEventListener("click", () => editArticle(+b.dataset.edit)));
    } catch (e) { $("#art-list").innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  $("#art-new").addEventListener("click", () => editArticle(null));
  $("#art-back").addEventListener("click", () => loadArticles());
  async function editArticle(id) {
    if (id) { try { art = (await api("article_get", { id })).article; slugTouched = true; } catch (e) { return toast(e.message, true); } }
    else { art = { title: "", slug: "", excerpt: "", body: "", cover_url: "", published: 0 }; slugTouched = false; }
    $("#art-index").hidden = true; $("#art-editor").hidden = false;
    $("#a-title").value = art.title; $("#a-slug").value = art.slug; $("#a-excerpt").value = art.excerpt || ""; $("#a-body").value = art.body || "";
    setPreview(false); drawArtStatus(); drawCover(); $("#a-title").focus();
  }
  function drawArtStatus() {
    const pub = !!+art.published, s = $("#art-status");
    s.textContent = pub ? "Published" : art.id ? "Draft" : "New article"; s.classList.toggle("live", pub);
    $("#a-publish").textContent = pub ? "Update published article" : "Publish";
    $("#a-unpublish").hidden = !pub; $("#a-view").hidden = !pub || !articlesOn; $("#a-view").href = `../articles/${encodeURIComponent(art.slug)}`;
    $("#a-delete").hidden = !art.id;
  }
  function drawCover() {
    const box = $("#a-cover");
    box.innerHTML = `<div class="preview${art.cover_url ? " has" : ""}" style="${art.cover_url ? `background-image:url('${esc(art.cover_url)}')` : ""}">No cover photo</div>
      <div class="row-btns"><button type="button" class="btn ghost small up">${art.cover_url ? "Replace" : "Upload"}</button>${art.cover_url ? '<button type="button" class="link danger rm">Remove</button>' : ""}</div>`;
    $(".up", box).onclick = async () => { const url = await upload(); if (url) { art.cover_url = url; drawCover(); } };
    $(".rm", box) && ($(".rm", box).onclick = () => { art.cover_url = ""; drawCover(); });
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
      toast(publish === true ? (articlesOn ? "Published. It's live on the website." : "Published. Turn on the Articles section in Settings to show it.") : publish === false ? "Unpublished. It's now a draft." : "Draft saved");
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
    else if (m === "img") { const url = await upload(); if (url) { const t = $("#a-body"); t.setRangeText(`\n![Photo description](${url})\n`, t.selectionStart, t.selectionEnd, "end"); t.focus(); } }
  }));
  function setPreview(on) {
    $("#md-preview").setAttribute("aria-pressed", on); $("#a-preview").hidden = !on; $("#a-body").hidden = on;
    if (on) $("#a-preview").innerHTML = DOMPurify.sanitize(marked.parse($("#a-body").value || "*Nothing written yet.*"));
  }
  $("#md-preview").addEventListener("click", () => setPreview($("#md-preview").getAttribute("aria-pressed") !== "true"));

  // ------------------------------------------------------------ users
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

  // ------------------------------------------------------------ settings
  async function loadSettings() {
    drawTfa();
    if (!can("settings")) { articlesOn = true; return; }
    try {
      const s = await api("settings_get", {});
      articlesOn = s.articles_enabled; $("#s-articles").checked = s.articles_enabled; $("#s-articles-label").textContent = s.articles_enabled ? "On" : "Off";
      $("#s-notify").value = s.notify_emails || "";
    } catch {}
  }
  $("#s-articles").addEventListener("change", async (e) => {
    const on = e.target.checked;
    try { await api("settings_save", { articles_enabled: on }); articlesOn = on; $("#s-articles-label").textContent = on ? "On" : "Off"; toast(on ? "Articles are now shown on the website" : "Articles are now hidden from the website"); }
    catch (err) { e.target.checked = !on; toast(err.message, true); }
  });
  $("#notify-form").addEventListener("submit", async (e) => { e.preventDefault(); try { await api("settings_save", { notify_emails: $("#s-notify").value }); toast("Notification emails saved"); } catch (err) { toast(err.message, true); } });
  function drawTfa() {
    const box = $("#tfa-box");
    if (me.totp_enabled) {
      box.innerHTML = `<p><span class="status-pill live">On</span> Signing in asks for a code from your authenticator app.</p>
        <form id="tfa-off" class="inline"><input type="password" id="tfa-off-pw" placeholder="Your password" autocomplete="current-password" required><button class="btn ghost small">Turn off</button></form>`;
      $("#tfa-off").onsubmit = async (e) => { e.preventDefault(); try { await api("totp_disable", { password: $("#tfa-off-pw").value }); me.totp_enabled = false; drawTfa(); toast("Two-step sign in turned off"); } catch (err) { toast(err.message, true); } };
    } else {
      box.innerHTML = `<p>Add a second step when signing in: a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy or 1Password).</p><button class="btn small" id="tfa-start">Set up two-step sign in</button>`;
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
