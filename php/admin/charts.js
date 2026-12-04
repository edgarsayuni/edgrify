/* Small SVG charts for the admin dashboard and analytics (no outside libraries). */
window.Charts = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nice = (max) => { if (max <= 4) return 4; const p = Math.pow(10, Math.floor(Math.log10(max))); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const fmtN = (n) => n >= 10000 ? (n / 1000).toFixed(0) + "k" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);

  /** Line/area chart. series: [{name, values, color}], labels: x labels (same length). */
  const width = (el) => Math.max(320, Math.min(1200, Math.round(el.clientWidth || 760)));
  function line(el, labels, series, opts = {}) {
    const W = width(el), H = opts.height || 240, L = 40, R = 12, T = 14, B = 30;
    const max = nice(Math.max(1, ...series.flatMap((s) => s.values)));
    const n = labels.length, x = (i) => L + (n <= 1 ? 0 : (i * (W - L - R)) / (n - 1)), y = (v) => T + (H - T - B) * (1 - v / max);
    let g = "";
    for (let k = 0; k <= 4; k++) { const v = (max * k) / 4, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="grid"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end" class="ax">${fmtN(v)}</text>`; }
    const step = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(W / 95))));
    labels.forEach((lb, i) => { if ((i % step === 0 && (n - 1 - i >= step * 0.6 || i === n - 1)) || i === n - 1) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="ax">${esc(lb)}</text>`; });
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
      if (si === 0) g += `<path d="M${pts[0]} L${pts.join(" L")} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="${s.color}" opacity=".10"/>`;
      g += `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    // hover targets
    const bw = (W - L - R) / Math.max(1, n - 1);
    labels.forEach((lb, i) => {
      const tip = series.map((s) => `${s.name}: ${s.values[i]}`).join(" · ");
      g += `<g class="hov"><rect x="${x(i) - bw / 2}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent"><title>${esc(lb)}: ${esc(tip)}</title></rect>`
        + series.map((s) => `<circle cx="${x(i)}" cy="${y(s.values[i])}" r="4" fill="#fff" stroke="${s.color}" stroke-width="2"/>`).join("") + "</g>";
    });
    const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
    el.innerHTML = `${legend}<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || "Chart")}">${g}</svg>`;
  }

  /** Vertical bar chart. */
  function bars(el, labels, values, opts = {}) {
    const W = width(el), H = opts.height || 220, L = 40, R = 12, T = 14, B = 30, color = opts.color || "#111827";
    const max = nice(Math.max(1, ...values)), n = labels.length, slot = (W - L - R) / Math.max(1, n), bw = Math.min(44, slot * 0.62);
    const y = (v) => T + (H - T - B) * (1 - v / max);
    let g = "";
    for (let k = 0; k <= 4; k++) { const v = (max * k) / 4, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="grid"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end" class="ax">${fmtN(v)}</text>`; }
    values.forEach((v, i) => {
      const cx = L + slot * i + slot / 2;
      g += `<rect x="${cx - bw / 2}" y="${y(v)}" width="${bw}" height="${Math.max(0, y(0) - y(v))}" rx="4" fill="${color}"><title>${esc(labels[i])}: ${v}</title></rect>`;
      if (v > 0 && n <= 14) g += `<text x="${cx}" y="${y(v) - 6}" text-anchor="middle" class="val">${v}</text>`;
      if (slot >= 26 || i % 2 === 0) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="ax">${esc(labels[i])}</text>`;
    });
    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || "Chart")}">${g}</svg>`;
  }

  /** Donut chart with a legend. items: [{label, value, color}] */
  function donut(el, items, opts = {}) {
    const total = items.reduce((a, b) => a + b.value, 0);
    if (!total) { el.innerHTML = `<p class="empty-chart">No data yet</p>`; return; }
    const R = 70, C = 2 * Math.PI * R; let off = 0, segs = "";
    items.forEach((it) => {
      const len = (it.value / total) * C;
      segs += `<circle r="${R}" cx="90" cy="90" fill="none" stroke="${it.color}" stroke-width="26" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"><title>${esc(it.label)}: ${it.value}</title></circle>`;
      off += len;
    });
    const legend = items.map((it) => `<li><i style="background:${it.color}"></i><span>${esc(it.label)}</span><b>${Math.round((it.value / total) * 100)}%</b></li>`).join("");
    el.innerHTML = `<div class="donut"><svg viewBox="0 0 180 180" role="img" aria-label="${esc(opts.label || "Chart")}">${segs}<text x="90" y="88" text-anchor="middle" class="big">${fmtN(total)}</text><text x="90" y="108" text-anchor="middle" class="ax">${esc(opts.unit || "total")}</text></svg><ul>${legend}</ul></div>`;
  }

  /** Horizontal bars as a list (top pages, countries…). rows: [{label, value, sub}] */
  function hbars(el, rows, opts = {}) {
    if (!rows.length) { el.innerHTML = `<p class="empty-chart">No data yet</p>`; return; }
    const max = Math.max(...rows.map((r) => r.value));
    el.innerHTML = `<ul class="hbars">${rows.map((r) => `<li><div class="hb-top"><span>${esc(r.label)}</span><b>${r.value}</b></div><div class="hb-track"><i style="width:${(r.value / max) * 100}%;background:${opts.color || "#4285D8"}"></i></div>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</li>`).join("")}</ul>`;
  }

  /** Tiny inline trend line for stat cards. */
  function spark(values, color = "#4285D8") {
    const W = 120, H = 34, max = Math.max(1, ...values), n = values.length;
    const pts = values.map((v, i) => `${((i * W) / Math.max(1, n - 1)).toFixed(1)},${(H - 3 - (v / max) * (H - 6)).toFixed(1)}`).join(" ");
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }
  return { line, bars, donut, hbars, spark };
})();
