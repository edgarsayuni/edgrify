/* Fluxiovate website admin */
(() => {
  const SB = "https://ojpmvxbmafxaqouwfwgh.supabase.co";
  const KEY = "sb_publishable_DjvcS2P5RcwN5BcYosEpjw_kwUeW6dR";
  const BUCKET = "site-media";
  const db = window.supabase.createClient(SB, KEY);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (v) => JSON.parse(JSON.stringify(v ?? null));
  const fmt = (d) => (d ? new Date(d).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" }) : "");
  let me = null;

  function toast(msg, err = false) {
    const t = $("#toast"); t.textContent = msg; t.classList.toggle("err", err); t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 3200);
  }

  // ------------------------------------------------------------ auth
  async function start() {
    const { data } = await db.auth.getSession();
    if (data.session) return enter(data.session.user);
    $("#login").hidden = false;
  }
  $("#login-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const msg = $("#login-msg"); msg.textContent = "";
    const btn = ev.target.querySelector("button"); btn.disabled = true;
    const { data, error } = await db.auth.signInWithPassword({ email: $("#l-email").value.trim(), password: $("#l-pass").value });
    btn.disabled = false;
    if (error) { msg.textContent = "Email or password is incorrect."; return; }
    enter(data.user);
  });
  async function enter(user) {
    const { data: ok } = await db.rpc("is_admin");
    if (!ok) {
      await db.auth.signOut();
      $("#login").hidden = false; $("#app").hidden = true;
      $("#login-msg").textContent = "This account doesn't have admin access. Ask Edgrify to add your email.";
      return;
    }
    me = user;
    $("#login").hidden = true; $("#app").hidden = false;
    $("#who").textContent = user.email;
    loadInbox(); loadSchema(); loadSettings();
  }
  $("#sign-out").addEventListener("click", async () => { await db.auth.signOut(); location.reload(); });

  // ------------------------------------------------------------ tabs
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.tab !== "pages" && Object.keys(dirty).length && !confirm("You have unsaved changes on Pages. Leave without saving?")) return;
    $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
    $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== b.dataset.tab));
    if (b.dataset.tab === "articles") loadArticles();
  }));

  // ------------------------------------------------------------ uploads
  function pickFile() {
    return new Promise((res) => {
      const f = $("#file"); f.value = "";
      f.onchange = () => res(f.files[0] || null);
      f.click();
    });
  }
  async function upload(folder) {
    const file = await pickFile();
    if (!file) return null;
    if (file.size > 10 * 1024 * 1024) { toast("Photos must be under 10 MB.", true); return null; }
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    toast("Uploading photo…");
    const { error } = await db.storage.from(BUCKET).upload(path, file, { cacheControl: "31536000", contentType: file.type });
    if (error) { toast("Upload failed: " + error.message, true); return null; }
    return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  // ------------------------------------------------------------ enquiries
  let inqFilter = "new", inquiries = [], selected = null;
  $$(".filters button").forEach((b) => b.addEventListener("click", () => {
    inqFilter = b.dataset.f; $$(".filters button").forEach((x) => x.classList.toggle("on", x === b)); loadInbox();
  }));
  async function loadInbox() {
    let q = db.from("inquiries").select("*").order("created_at", { ascending: false }).limit(500);
    if (inqFilter !== "all") q = q.eq("status", inqFilter);
    const { data, error } = await q;
    if (error) { $("#inq-list").innerHTML = `<p class="empty">Couldn't load enquiries: ${esc(error.message)}</p>`; return; }
    inquiries = data;
    renderInbox();
    const { count } = await db.from("inquiries").select("id", { count: "exact", head: true }).eq("status", "new");
    $("#new-count").textContent = count || ""; $("#new-count").hidden = !count;
  }
  function renderInbox() {
    const list = $("#inq-list");
    if (!inquiries.length) {
      list.innerHTML = `<p class="empty">${inqFilter === "new" ? "No new enquiries." : "Nothing here yet."}</p>`;
      if (!selected) $("#inq-detail").innerHTML = '<p class="empty">Select an enquiry to read it.</p>';
      return;
    }
    list.innerHTML = inquiries.map((q) => `<button class="row ${q.status}${selected === q.id ? " sel" : ""}" data-id="${q.id}">
      <span class="dot"></span><span><strong>${esc(q.name)}</strong><span class="meta">${esc(q.organization || q.email)}${q.interest ? " · " + esc(q.interest) : ""}</span></span>
      <time>${new Date(q.created_at).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}</time></button>`).join("");
    $$(".row", list).forEach((r) => r.addEventListener("click", () => openInquiry(r.dataset.id)));
  }
  async function openInquiry(id) {
    const q = inquiries.find((x) => x.id === id); if (!q) return;
    selected = id;
    if (q.status === "new") { await setStatus(q, "read", true); }
    renderInbox();
    const subject = encodeURIComponent("Re: Your enquiry to Fluxiovate");
    $("#inq-detail").innerHTML = `
      <h2>${esc(q.name)}</h2><p class="hint">${fmt(q.created_at)}</p>
      <dl><dt>Email</dt><dd><a href="mailto:${esc(q.email)}">${esc(q.email)}</a></dd>
        <dt>Organization</dt><dd>${esc(q.organization || "—")}</dd>
        <dt>Organization type</dt><dd>${esc(q.org_type || "—")}</dd>
        <dt>Area of interest</dt><dd>${esc(q.interest || "—")}</dd>
        <dt>Status</dt><dd>${esc(q.status)}</dd></dl>
      <p class="message">${esc(q.message || "(No project details given)")}</p>
      <label for="q-notes">Internal notes <small>(only visible here)</small></label>
      <textarea id="q-notes" rows="3" maxlength="5000">${esc(q.notes || "")}</textarea>
      <div class="acts">
        <a class="btn small" href="mailto:${esc(q.email)}?subject=${subject}">Reply by email</a>
        <button class="btn ghost small" id="q-save-notes">Save notes</button>
        ${q.status !== "archived" ? '<button class="btn ghost small" id="q-archive">Archive</button>' : '<button class="btn ghost small" id="q-unarchive">Move back to inbox</button>'}
        ${q.status === "read" ? '<button class="link" id="q-unread">Mark as new</button>' : ""}
        <button class="link danger" id="q-delete">Delete</button>
      </div>`;
    $("#q-save-notes").onclick = async () => {
      const { error } = await db.from("inquiries").update({ notes: $("#q-notes").value || null }).eq("id", id);
      if (error) return toast(error.message, true); q.notes = $("#q-notes").value; toast("Notes saved");
    };
    $("#q-archive") && ($("#q-archive").onclick = () => setStatus(q, "archived"));
    $("#q-unarchive") && ($("#q-unarchive").onclick = () => setStatus(q, "read"));
    $("#q-unread") && ($("#q-unread").onclick = () => setStatus(q, "new"));
    $("#q-delete").onclick = async () => {
      if (!confirm(`Delete the enquiry from ${q.name}? This can't be undone.`)) return;
      const { error } = await db.from("inquiries").delete().eq("id", id);
      if (error) return toast(error.message, true);
      selected = null; $("#inq-detail").innerHTML = '<p class="empty">Enquiry deleted.</p>'; loadInbox();
    };
  }
  async function setStatus(q, status, quiet) {
    const { error } = await db.from("inquiries").update({ status }).eq("id", q.id);
    if (error) return toast(error.message, true);
    q.status = status;
    if (!quiet) { toast(status === "archived" ? "Archived" : "Updated"); selected = null; $("#inq-detail").innerHTML = '<p class="empty">Select an enquiry to read it.</p>'; loadInbox(); }
    else { const n = +($("#new-count").textContent || 0) - 1; $("#new-count").textContent = n > 0 ? n : ""; $("#new-count").hidden = n <= 0; }
  }
  $("#export").addEventListener("click", () => {
    if (!inquiries.length) return toast("No enquiries to export.");
    const cols = ["created_at", "name", "organization", "email", "org_type", "interest", "message", "status", "notes"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.join(","), ...inquiries.map((q) => cols.map((c) => cell(q[c])).join(","))].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `fluxiovate-enquiries-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  });

  // ------------------------------------------------------------ pages editor
  let schema = null, saved = {}, dirty = {}, curPage = null;
  async function loadSchema() {
    schema = await fetch("schema.json", { cache: "no-store" }).then((r) => r.json());
    const { data } = await db.from("content").select("key,value");
    saved = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    const pages = schema.pages.filter((p) => schema.fields.some((f) => f.page === p));
    $("#page-list").innerHTML = pages.map((p) => `<button data-p="${esc(p)}">${esc(p)}</button>`).join("");
    $$("#page-list button").forEach((b) => b.addEventListener("click", () => showPage(b.dataset.p)));
    showPage(pages.includes("Home") ? "Home" : pages[0]);
  }
  function current(f) { return f.key in dirty ? dirty[f.key] : f.key in saved ? saved[f.key] : f.default; }
  function showPage(p) {
    curPage = p;
    $$("#page-list button").forEach((b) => b.classList.toggle("on", b.dataset.p === p));
    const fields = schema.fields.filter((f) => f.page === p);
    const sections = [...new Set(fields.map((f) => f.section))];
    const box = $("#fields"); box.innerHTML = "";
    sections.forEach((s) => {
      const g = document.createElement("div"); g.className = "group";
      g.innerHTML = `<h2>${esc(s || p)}</h2>`;
      fields.filter((f) => f.section === s).forEach((f) => g.appendChild(fieldEditor(f)));
      box.appendChild(g);
    });
  }
  function markDirty(f, v, wrap) {
    dirty[f.key] = v; wrap.classList.add("changed");
    const n = Object.keys(dirty).length;
    $("#savebar").hidden = !n; $("#dirty-count").textContent = `${n} unsaved change${n === 1 ? "" : "s"}`;
  }
  function fieldEditor(f) {
    const wrap = document.createElement("div"); wrap.className = "field" + (f.key in dirty ? " changed" : "");
    const id = "f_" + f.key.replace(/[^a-z0-9]/gi, "_");
    const isSaved = f.key in saved;
    wrap.innerHTML = `<div class="fl"><label for="${id}">${esc(f.label)}</label>${isSaved ? '<button class="link reset" type="button">Restore original</button>' : ""}</div>`;
    const set = (v) => markDirty(f, v, wrap);
    const v = clone(current(f));
    const body = document.createElement("div");
    if (f.type === "text") {
      body.innerHTML = `<input id="${id}" value="${esc(v)}">`;
      $("input", body).addEventListener("input", (e) => set(e.target.value));
    } else if (f.type === "textarea") {
      body.innerHTML = `<textarea id="${id}" rows="${Math.min(8, Math.max(2, Math.ceil(String(v).length / 90)))}">${esc(v)}</textarea>`;
      $("textarea", body).addEventListener("input", (e) => set(e.target.value));
    } else if (f.type === "list") {
      body.innerHTML = `<textarea id="${id}" rows="${Math.max(3, v.length + 1)}">${esc(v.join("\n"))}</textarea><p class="help">One item per line.</p>`;
      $("textarea", body).addEventListener("input", (e) => set(e.target.value.split("\n").map((x) => x.trim()).filter(Boolean)));
    } else if (f.type === "pairs") {
      pairsEditor(body, v, set, id);
    } else if (f.type === "services") {
      servicesEditor(body, v, set);
    } else if (f.type === "image") {
      imageEditor(body, v || { url: "", alt: "" }, set, f.key);
    }
    wrap.appendChild(body);
    $(".reset", wrap)?.addEventListener("click", async () => {
      if (!confirm("Restore the original text for this field?")) return;
      const { error } = await db.from("content").delete().eq("key", f.key);
      if (error) return toast(error.message, true);
      delete saved[f.key]; delete dirty[f.key]; toast("Restored"); showPage(curPage);
      $("#savebar").hidden = !Object.keys(dirty).length;
    });
    return wrap;
  }
  function tools(onUp, onDown, onRemove) {
    const t = document.createElement("div"); t.className = "rep-tools";
    t.innerHTML = '<button type="button" title="Move up">↑</button><button type="button" title="Move down">↓</button><button type="button" title="Remove">Remove</button>';
    const [u, d, r] = $$("button", t); u.onclick = onUp; d.onclick = onDown; r.onclick = onRemove; return t;
  }
  function move(arr, i, d) { const j = i + d; if (j < 0 || j >= arr.length) return false; [arr[i], arr[j]] = [arr[j], arr[i]]; return true; }
  function pairsEditor(box, items, set, id) {
    const draw = () => {
      box.innerHTML = "";
      items.forEach((p, i) => {
        const it = document.createElement("div"); it.className = "rep-item";
        it.appendChild(tools(() => move(items, i, -1) && (set(clone(items)), draw()), () => move(items, i, 1) && (set(clone(items)), draw()),
          () => { items.splice(i, 1); set(clone(items)); draw(); }));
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
        it.appendChild(tools(() => move(items, i, -1) && (save(), draw()), () => move(items, i, 1) && (save(), draw()), () => {
          if (confirm(`Remove "${s.name}"?`)) { items.splice(i, 1); save(); draw(); } }));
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
  function imageEditor(box, v, set, key) {
    const draw = () => {
      box.innerHTML = `<div class="img-slot"><div class="preview${v.url ? " has" : ""}" style="${v.url ? `background-image:url('${esc(v.url)}')` : ""}">No photo yet</div>
        <div class="row-btns"><button type="button" class="btn ghost small up">${v.url ? "Replace photo" : "Upload photo"}</button>${v.url ? '<button type="button" class="link danger rm">Remove photo</button>' : ""}</div>
        <label>Photo description <small>(for screen readers and search engines)</small></label><input class="alt" value="${esc(v.alt || "")}"></div>`;
      $(".up", box).onclick = async () => { const url = await upload("pages/" + key.replace(/[^a-z0-9.-]/gi, "-")); if (url) { v.url = url; set(clone(v)); draw(); } };
      $(".rm", box) && ($(".rm", box).onclick = () => { v.url = ""; set(clone(v)); draw(); });
      $(".alt", box).oninput = (e) => { v.alt = e.target.value; set(clone(v)); };
    };
    draw();
  }
  $("#save").addEventListener("click", async () => {
    const rows = Object.entries(dirty).map(([key, value]) => ({ key, value, updated_by: me.email }));
    if (!rows.length) return;
    $("#save").disabled = true;
    const { error } = await db.from("content").upsert(rows);
    $("#save").disabled = false;
    if (error) return toast("Couldn't save: " + error.message, true);
    rows.forEach((r) => (saved[r.key] = r.value)); dirty = {};
    $("#savebar").hidden = true; showPage(curPage);
    toast("Saved. Your changes are live on the website.");
  });
  $("#discard").addEventListener("click", () => { dirty = {}; $("#savebar").hidden = true; showPage(curPage); });
  window.addEventListener("beforeunload", (e) => { if (Object.keys(dirty).length) { e.preventDefault(); e.returnValue = ""; } });

  // ------------------------------------------------------------ articles
  let articles = [], art = null, slugTouched = false;
  const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  async function loadArticles() {
    $("#art-editor").hidden = true; $("#art-index").hidden = false;
    $("#art-off-note").hidden = saved["settings.articles_enabled"] === true;
    const { data, error } = await db.from("articles").select("id,slug,title,published,published_at,updated_at").order("updated_at", { ascending: false });
    if (error) { $("#art-list").innerHTML = `<p class="hint">${esc(error.message)}</p>`; return; }
    articles = data;
    $("#art-list").innerHTML = data.length ? `<table class="art-table"><thead><tr><th>Title</th><th>Status</th><th>Last edited</th><th></th></tr></thead><tbody>${
      data.map((a) => `<tr><td>${esc(a.title)}</td><td><span class="status-pill${a.published ? " live" : ""}">${a.published ? "Published" : "Draft"}</span></td><td>${fmt(a.updated_at)}</td><td><button class="link" data-edit="${a.id}">Edit</button></td></tr>`).join("")
    }</tbody></table>` : '<div class="card"><p>No articles yet. Click “Write an article” to start your first one.</p></div>';
    $$("[data-edit]").forEach((b) => b.addEventListener("click", () => editArticle(b.dataset.edit)));
  }
  $("#art-new").addEventListener("click", () => editArticle(null));
  $("#art-back").addEventListener("click", () => loadArticles());
  async function editArticle(id) {
    if (id) {
      const { data, error } = await db.from("articles").select("*").eq("id", id).single();
      if (error) return toast(error.message, true);
      art = data; slugTouched = true;
    } else { art = { title: "", slug: "", excerpt: "", body: "", cover_url: "", published: false }; slugTouched = false; }
    $("#art-index").hidden = true; $("#art-editor").hidden = false;
    $("#a-title").value = art.title; $("#a-slug").value = art.slug; $("#a-excerpt").value = art.excerpt || ""; $("#a-body").value = art.body || "";
    setPreview(false); drawArtStatus(); drawCover(); $("#a-title").focus();
  }
  function drawArtStatus() {
    const s = $("#art-status");
    s.textContent = art.published ? "Published" : art.id ? "Draft" : "New article"; s.classList.toggle("live", !!art.published);
    $("#a-publish").textContent = art.published ? "Update published article" : "Publish";
    $("#a-unpublish").hidden = !art.published;
    $("#a-view").hidden = !art.published; $("#a-view").href = `../article.html?a=${encodeURIComponent(art.slug)}`;
    $("#a-delete").hidden = !art.id;
  }
  function drawCover() {
    const box = $("#a-cover");
    box.innerHTML = `<div class="preview${art.cover_url ? " has" : ""}" style="${art.cover_url ? `background-image:url('${esc(art.cover_url)}')` : ""}">No cover photo</div>
      <div class="row-btns"><button type="button" class="btn ghost small up">${art.cover_url ? "Replace" : "Upload"}</button>${art.cover_url ? '<button type="button" class="link danger rm">Remove</button>' : ""}</div>`;
    $(".up", box).onclick = async () => { const url = await upload("articles"); if (url) { art.cover_url = url; drawCover(); } };
    $(".rm", box) && ($(".rm", box).onclick = () => { art.cover_url = ""; drawCover(); });
  }
  $("#a-title").addEventListener("input", (e) => { if (!slugTouched) $("#a-slug").value = slugify(e.target.value); });
  $("#a-slug").addEventListener("input", () => { slugTouched = true; });
  async function saveArticle(publish) {
    const title = $("#a-title").value.trim();
    const slug = slugify($("#a-slug").value || title);
    if (!title) return toast("Add a title first.", true);
    if (!slug) return toast("Add a web address.", true);
    const row = { title, slug, excerpt: $("#a-excerpt").value.trim() || null, body: $("#a-body").value, cover_url: art.cover_url || null };
    if (publish === true) { row.published = true; row.published_at = art.published_at || new Date().toISOString(); }
    if (publish === false) { row.published = false; }
    const q = art.id ? db.from("articles").update(row).eq("id", art.id).select().single() : db.from("articles").insert(row).select().single();
    const { data, error } = await q;
    if (error) return toast(error.code === "23505" ? "Another article already uses that web address." : "Couldn't save: " + error.message, true);
    art = data; $("#a-slug").value = art.slug; slugTouched = true; drawArtStatus();
    toast(publish === true ? (saved["settings.articles_enabled"] === true ? "Published. It's live on the website." : "Published. Turn on the Articles section in Settings to show it.") : publish === false ? "Unpublished. It's now a draft." : "Draft saved");
  }
  $("#a-save").addEventListener("click", () => saveArticle(null));
  $("#a-publish").addEventListener("click", () => saveArticle(true));
  $("#a-unpublish").addEventListener("click", () => saveArticle(false));
  $("#a-delete").addEventListener("click", async () => {
    if (!art.id || !confirm(`Delete "${art.title}"? This can't be undone.`)) return;
    const { error } = await db.from("articles").delete().eq("id", art.id);
    if (error) return toast(error.message, true);
    toast("Article deleted"); loadArticles();
  });
  // markdown helpers
  function wrapSel(before, after = before, placeholder = "text") {
    const t = $("#a-body"), s = t.selectionStart, e = t.selectionEnd, sel = t.value.slice(s, e) || placeholder;
    t.setRangeText(before + sel + after, s, e, "select"); t.focus();
  }
  function linePrefix(prefix) {
    const t = $("#a-body"); let s = t.selectionStart; const e = t.selectionEnd;
    s = t.value.lastIndexOf("\n", s - 1) + 1;
    const lines = t.value.slice(s, e).split("\n");
    const out = lines.map((l, i) => (typeof prefix === "function" ? prefix(i) : prefix) + l.replace(/^(#{1,6} |> |- |\d+\. )/, "")).join("\n");
    t.setRangeText(out, s, e, "end"); t.focus();
  }
  $$(".md-tools [data-md]").forEach((b) => b.addEventListener("click", async () => {
    const m = b.dataset.md;
    if (m === "b") wrapSel("**"); else if (m === "i") wrapSel("_");
    else if (m === "h2") linePrefix("## "); else if (m === "h3") linePrefix("### ");
    else if (m === "ul") linePrefix("- "); else if (m === "ol") linePrefix((i) => `${i + 1}. `);
    else if (m === "quote") linePrefix("> ");
    else if (m === "link") { const url = prompt("Link address (https://…)"); if (url) wrapSel("[", `](${url})`, "link text"); }
    else if (m === "img") { const url = await upload("articles"); if (url) { const t = $("#a-body"); t.setRangeText(`\n![Photo description](${url})\n`, t.selectionStart, t.selectionEnd, "end"); t.focus(); } }
  }));
  function setPreview(on) {
    $("#md-preview").setAttribute("aria-pressed", on); $("#a-preview").hidden = !on; $("#a-body").hidden = on;
    if (on) $("#a-preview").innerHTML = DOMPurify.sanitize(marked.parse($("#a-body").value || "*Nothing written yet.*"));
  }
  $("#md-preview").addEventListener("click", () => setPreview($("#md-preview").getAttribute("aria-pressed") !== "true"));

  // ------------------------------------------------------------ settings
  async function loadSettings() {
    const { data } = await db.from("content").select("value").eq("key", "settings.articles_enabled").maybeSingle();
    const on = data?.value === true;
    $("#s-articles").checked = on; $("#s-articles-label").textContent = on ? "On" : "Off";
    loadAdmins();
  }
  $("#s-articles").addEventListener("change", async (e) => {
    const on = e.target.checked;
    const { error } = await db.from("content").upsert({ key: "settings.articles_enabled", value: on, updated_by: me.email });
    if (error) { e.target.checked = !on; return toast(error.message, true); }
    saved["settings.articles_enabled"] = on; $("#s-articles-label").textContent = on ? "On" : "Off";
    toast(on ? "Articles are now shown on the website" : "Articles are now hidden from the website");
  });
  async function loadAdmins() {
    const { data, error } = await db.from("site_admins").select("email").order("added_at");
    if (error) return;
    $("#admins").innerHTML = data.map((a) => `<li><span>${esc(a.email)}</span>${a.email === me.email.toLowerCase() ? "<small class='hint'>You</small>" : `<button class="link danger" data-rm="${esc(a.email)}">Remove</button>`}</li>`).join("");
    $$("[data-rm]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(`Remove admin access for ${b.dataset.rm}?`)) return;
      const { error } = await db.from("site_admins").delete().eq("email", b.dataset.rm);
      if (error) return toast(error.message, true); loadAdmins();
    }));
  }
  $("#admin-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#admin-email").value.trim().toLowerCase();
    const { error } = await db.from("site_admins").insert({ email });
    if (error) return toast(error.code === "23505" ? "That email already has access." : error.message, true);
    $("#admin-email").value = ""; toast("Admin added"); loadAdmins();
  });
  $("#pw-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("#pw-msg"); msg.className = "msg";
    if ($("#pw1").value !== $("#pw2").value) { msg.textContent = "The passwords don't match."; return; }
    const { error } = await db.auth.updateUser({ password: $("#pw1").value });
    if (error) { msg.textContent = error.message; return; }
    e.target.reset(); msg.classList.add("ok"); msg.textContent = "Password updated.";
  });

  start();
})();
