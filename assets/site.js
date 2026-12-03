/* Fluxiovate site script: mobile menu and enquiry form (works without JavaScript too). */
(() => {
  const toggle = document.querySelector(".menu-toggle"), nav = document.getElementById("nav");
  toggle?.addEventListener("click", () => { const o = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", o); });
  document.querySelectorAll(".has-sub > button").forEach((b) => b.addEventListener("click", () => {
    const o = b.parentElement.classList.toggle("open"); b.setAttribute("aria-expanded", o);
  }));

  const form = document.getElementById("enquiry");
  if (!form) return;
  const ok = document.getElementById("form-ok"), err = document.getElementById("form-err");
  const errDefault = err.innerHTML;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    ok.classList.remove("show"); err.classList.remove("show");
    const fd = new FormData(form);
    if (!String(fd.get("name")).trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(fd.get("email")).trim())) {
      err.textContent = "Please enter your name and a valid email address."; err.classList.add("show"); return;
    }
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Sending…";
    try {
      const r = await fetch(form.action, { method: "POST", body: fd, headers: { Accept: "application/json" } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) { err.textContent = d.message || ""; if (!d.message) err.innerHTML = errDefault; err.classList.add("show"); return; }
      const ts = form.querySelector("[name=ts]").value;
      form.reset(); form.querySelector("[name=ts]").value = ts;
      ok.classList.add("show");
    } catch { err.innerHTML = errDefault; err.classList.add("show"); }
    finally { btn.disabled = false; btn.textContent = "Send enquiry"; }
  });
})();
