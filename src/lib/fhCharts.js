'use strict';

// SVG-grafieken voor de Finnhub-proef-aandeelpagina, in dezelfde stijl als src/lib/charts.js.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PALETTE = ['#14213d', '#d62839', '#e0a100', '#3b82f6', '#10b981', '#8b5cf6', '#64748b', '#f97316'];

function ticks(min, max, count = 4) {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => raw <= s) || raw;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

// Koerslijn met vlak, assen en markering van hoogste/laagste punt. points: [{t (ms), c}]
function priceLine(points, { width = 920, height = 300, fmt = (v) => String(v) } = {}) {
  const pts = points.filter((p) => p.c > 0);
  if (pts.length < 3) return '';
  const pad = { l: 56, r: 14, t: 18, b: 28 };
  const W = width - pad.l - pad.r;
  const H = height - pad.t - pad.b;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const lo = Math.min(...pts.map((p) => p.c));
  const hi = Math.max(...pts.map((p) => p.c));
  const tk = ticks(lo * 0.95, hi * 1.03, 4);
  const y0 = Math.min(lo * 0.95, tk[0]);
  const y1 = Math.max(hi * 1.03, tk[tk.length - 1]);
  const X = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * W;
  const Y = (v) => pad.t + H - ((v - y0) / (y1 - y0 || 1)) * H;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.c).toFixed(1)}`).join('');
  const area = `${line}L${X(t1).toFixed(1)},${pad.t + H}L${X(t0).toFixed(1)},${pad.t + H}Z`;
  const grid = tk.map((v) => `<line x1="${pad.l}" x2="${pad.l + W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="tl-grid"/><text x="${pad.l - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="tl-axis">${esc(fmt(v))}</text>`).join('');
  const yrs = [];
  for (let y = new Date(t0).getUTCFullYear() + 1; y <= new Date(t1).getUTCFullYear(); y++) yrs.push(y);
  const xl = yrs.map((y) => { const x = X(Date.UTC(y, 0, 1)); return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${pad.t}" y2="${pad.t + H}" class="tl-grid fh-vgrid"/><text x="${x.toFixed(1)}" y="${height - 8}" text-anchor="middle" class="tl-axis">${y}</text>`; }).join('');
  const iHi = pts.findIndex((p) => p.c === hi);
  const iLo = pts.findIndex((p) => p.c === lo);
  const mark = (i, cls, lbl, below) => { const x = X(pts[i].t); const y = Y(pts[i].c); const anchor = x > pad.l + W * 0.85 ? 'end' : x < pad.l + W * 0.15 ? 'start' : 'middle'; const ty = below && y + 18 < pad.t + H - 4 ? y + 18 : y - 9; return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" class="fh-dot ${cls}"/><text x="${x.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" class="col-v">${esc(lbl)}</text>`; };
  const last = pts[pts.length - 1];
  return `<svg viewBox="0 0 ${width} ${height}" class="fh-line" role="img" aria-label="Koersverloop">
    <defs><linearGradient id="fhg${width}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".22"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    ${grid}${xl}<path d="${area}" fill="url(#fhg${width})"/><path d="${line}" class="fh-path"/>
    ${mark(iHi, 'hi', 'hoogst ' + fmt(hi), false)}${iLo !== iHi ? mark(iLo, 'lo', 'laagst ' + fmt(lo), true) : ''}
    <circle cx="${X(last.t).toFixed(1)}" cy="${Y(last.c).toFixed(1)}" r="5" class="fh-dot now"/>
  </svg>`;
}

// Koersdoel-schaal: laagste en hoogste koersdoel, mediaan, gemiddelde en huidige koers op één lijn.
function targetRange(t, price, { width = 920, height = 132, fmt = (v) => String(v) } = {}) {
  if (!t || !(t.low > 0) || !(t.high > 0) || !(price > 0)) return '';
  const pad = { l: 24, r: 24 };
  const W = width - pad.l - pad.r;
  const lo = Math.min(t.low, price);
  const hi = Math.max(t.high, price);
  const span = hi - lo || 1;
  const X = (v) => pad.l + ((v - lo) / span) * W;
  const y = 64;
  const compact = width < 500;
  const lbl = (v, txt, cls, above) => {
    const x = X(v);
    const anchor = x > width - 70 ? 'end' : x < 70 ? 'start' : 'middle';
    return above
      ? `<text x="${x.toFixed(1)}" y="${y - 22}" text-anchor="${anchor}" class="tr-l ${cls}">${esc(txt)}</text><text x="${x.toFixed(1)}" y="${y - 38}" text-anchor="${anchor}" class="tr-k">${esc(fmt(v))}</text>`
      : `<text x="${x.toFixed(1)}" y="${y + 34}" text-anchor="${anchor}" class="tr-k">${esc(fmt(v))}</text><text x="${x.toFixed(1)}" y="${y + 50}" text-anchor="${anchor}" class="tr-l ${cls}">${esc(txt)}</text>`;
  };
  const gap = compact ? 70 : 90;
  const far = (a, b) => Math.abs(X(a) - X(b)) > gap;
  return `<svg viewBox="0 0 ${width} ${height}" class="fh-range" role="img" aria-label="Koersdoelen van laag tot hoog">
    <defs><linearGradient id="trg${width}" x1="0" x2="1"><stop offset="0" stop-color="#d62839" stop-opacity=".55"/><stop offset=".5" stop-color="#94a3b8" stop-opacity=".45"/><stop offset="1" stop-color="#10b981" stop-opacity=".6"/></linearGradient></defs>
    <rect x="${X(t.low).toFixed(1)}" y="${y - 6}" width="${Math.max(2, X(t.high) - X(t.low)).toFixed(1)}" height="12" rx="6" fill="url(#trg${width})"/>
    ${lbl(t.low, 'laagste', 'neg', false)}${lbl(t.high, 'hoogste', 'pos', false)}
    ${!compact && t.median > 0 && Math.abs(X(t.median) - X(t.mean)) > 8 ? `<line x1="${X(t.median).toFixed(1)}" x2="${X(t.median).toFixed(1)}" y1="${y - 10}" y2="${y + 10}" class="tr-med"><title>Mediaan ${esc(fmt(t.median))}</title></line>` : ''}
    <circle cx="${X(t.mean).toFixed(1)}" cy="${y}" r="9" class="tr-mean"><title>Gemiddeld koersdoel ${esc(fmt(t.mean))}</title></circle>
    ${lbl(t.mean, 'gemiddeld doel', 'mean', true)}
    <line x1="${X(price).toFixed(1)}" x2="${X(price).toFixed(1)}" y1="${y - 16}" y2="${y + 16}" class="tr-px"/>
    ${far(price, t.mean) ? lbl(price, 'koers nu', 'px', true) : far(price, t.low) && far(price, t.high) ? lbl(price, 'koers nu', 'px', false) : ''}
  </svg>`;
}

// Consensus-koersdoel door de tijd (band laag–hoog + gemiddelde) met de koers erdoorheen.
function targetChart(hist, prices, { width = 920, height = 320, fmt = (v) => String(v) } = {}) {
  if (!hist || hist.length < 4) return '';
  const t0 = hist[0].t;
  const px = (prices || []).filter((p) => p.t >= t0 && p.c > 0);
  const t1 = Math.max(hist[hist.length - 1].t, px.length ? px[px.length - 1].t : 0);
  const pad = { l: 56, r: 14, t: 16, b: 28 };
  const W = width - pad.l - pad.r;
  const H = height - pad.t - pad.b;
  const vals = [...hist.flatMap((h) => [h.low, h.high, h.mean]), ...px.map((p) => p.c)].filter((v) => v > 0);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const tk = ticks(lo * 0.95, hi * 1.03, 4);
  const y0 = Math.min(lo * 0.95, tk[0]);
  const y1 = Math.max(hi * 1.03, tk[tk.length - 1]);
  const X = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * W;
  const Y = (v) => pad.t + H - ((v - y0) / (y1 - y0 || 1)) * H;
  const path = (arr, k) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p[k]).toFixed(1)}`).join('');
  const hv = hist.filter((h) => h.low > 0 && h.high > 0);
  const band = hv.length > 1 ? path(hv, 'high') + hv.slice().reverse().map((p) => `L${X(p.t).toFixed(1)},${Y(p.low).toFixed(1)}`).join('') + 'Z' : '';
  const grid = tk.map((v) => `<line x1="${pad.l}" x2="${pad.l + W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="tl-grid"/><text x="${pad.l - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="tl-axis">${esc(fmt(v))}</text>`).join('');
  const yrs = [];
  for (let y = new Date(t0).getUTCFullYear() + 1; y <= new Date(t1).getUTCFullYear(); y++) yrs.push(y);
  const xl = yrs.map((y) => { const x = X(Date.UTC(y, 0, 1)); return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${pad.t}" y2="${pad.t + H}" class="tl-grid fh-vgrid"/><text x="${x.toFixed(1)}" y="${height - 8}" text-anchor="middle" class="tl-axis">${y}</text>`; }).join('');
  const lh = hist[hist.length - 1];
  const lp = px[px.length - 1];
  return `<svg viewBox="0 0 ${width} ${height}" class="fh-line fh-tchart" role="img" aria-label="Koersdoel door de tijd met koers">
    ${grid}${xl}
    ${band ? `<path d="${band}" class="tc-band"/>` : ''}
    <path d="${path(hist, 'mean')}" class="tc-mean"/>
    ${px.length > 1 ? `<path d="${path(px, 'c')}" class="tc-px"/>` : ''}
    <circle cx="${X(lh.t).toFixed(1)}" cy="${Y(lh.mean).toFixed(1)}" r="4.5" class="tc-dot-mean"/>
    ${lp ? `<circle cx="${X(lp.t).toFixed(1)}" cy="${Y(lp.c).toFixed(1)}" r="4.5" class="tc-dot-px"/>` : ''}
  </svg>`;
}

// Gestapelde kolommen per jaar. series: [{label, values[]}], years: [..]
function stackedCols(years, series, { width = 620, height = 280, fmt = (v) => String(v) } = {}) {
  if (!years.length || !series.length) return '';
  const pad = { l: 58, r: 8, t: 24, b: 28 };
  const W = width - pad.l - pad.r;
  const H = height - pad.t - pad.b;
  const totals = years.map((_, i) => series.reduce((s, x) => s + Math.max(0, x.values[i] || 0), 0));
  const max = Math.max(1, ...totals);
  const tk = ticks(0, max, 4);
  const top = Math.max(max, tk[tk.length - 1]);
  const Y = (v) => pad.t + H - (v / top) * H;
  const bw = W / years.length;
  const w = Math.min(64, bw * 0.62);
  const grid = tk.map((v) => `<line x1="${pad.l}" x2="${pad.l + W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="tl-grid ${v === 0 ? 'zero' : ''}"/><text x="${pad.l - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="tl-axis">${esc(fmt(v))}</text>`).join('');
  const cols = years.map((yr, i) => {
    const x = pad.l + i * bw + (bw - w) / 2;
    let acc = 0;
    const segs = series.map((s, j) => {
      const v = Math.max(0, s.values[i] || 0);
      if (!v) return '';
      const yTop = Y(acc + v);
      const yBot = Y(acc);
      acc += v;
      return `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0.5, yBot - yTop - 1).toFixed(1)}" rx="3" fill="${PALETTE[j % PALETTE.length]}"><title>${esc(s.label)} ${esc(yr)}: ${esc(fmt(v))}</title></rect>`;
    }).join('');
    const last = i === years.length - 1;
    return `<g>${segs}<text x="${(x + w / 2).toFixed(1)}" y="${(Y(totals[i]) - 7).toFixed(1)}" text-anchor="middle" class="col-v${last ? '' : ' fh-soft'}">${esc(fmt(totals[i]))}</text><text x="${(x + w / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" class="tl-axis${last ? ' strong-ax' : ''}">${esc(yr)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" class="fh-cols" role="img" aria-label="Omzet per segment">${grid}${cols}</svg>`;
}

// Historie (donker) en verwachting (licht, met spreiding laag–hoog). items: [{label, value, low, high, forecast}]
function estimateBars(items, { width = 560, height = 260, fmt = (v) => String(v) } = {}) {
  if (!items || items.length < 2) return '';
  // Smal (telefoon): alleen de laatste twee jaren historie en waarden bij laatste historie en laatste verwachting.
  const compact = width < 500;
  if (compact) { const firstFc = items.findIndex((x) => x.forecast); if (firstFc > 2) items = items.slice(firstFc - 2); }
  const lastAct = items.map((x) => x.forecast).lastIndexOf(false);
  const showVal = (i) => !compact || i === lastAct || i === items.length - 1 || (items.length <= 5);
  const pad = { l: 56, r: 8, t: 26, b: 28 };
  const W = width - pad.l - pad.r;
  const H = height - pad.t - pad.b;
  const vals = items.flatMap((x) => [x.value, x.high, x.low]).filter((v) => Number.isFinite(v));
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const tk = ticks(min, max, 4);
  const y0 = Math.min(min, tk[0]);
  const y1 = Math.max(max, tk[tk.length - 1]);
  const Y = (v) => pad.t + H - ((v - y0) / (y1 - y0 || 1)) * H;
  const bw = W / items.length;
  const w = Math.min(46, bw * 0.56);
  const grid = tk.map((v) => `<line x1="${pad.l}" x2="${pad.l + W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="tl-grid ${v === 0 ? 'zero' : ''}"/><text x="${pad.l - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="tl-axis">${esc(fmt(v))}</text>`).join('');
  const bars = items.map((x, i) => {
    const cx = pad.l + i * bw + bw / 2;
    const yv = Y(x.value);
    const yz = Y(0);
    const whisk = x.forecast && Number.isFinite(x.low) && Number.isFinite(x.high) && x.high > x.low
      ? `<line x1="${cx}" x2="${cx}" y1="${Y(x.high).toFixed(1)}" y2="${Y(x.low).toFixed(1)}" class="fh-whisk"/><line x1="${cx - 7}" x2="${cx + 7}" y1="${Y(x.high).toFixed(1)}" y2="${Y(x.high).toFixed(1)}" class="fh-whisk"/><line x1="${cx - 7}" x2="${cx + 7}" y1="${Y(x.low).toFixed(1)}" y2="${Y(x.low).toFixed(1)}" class="fh-whisk"/>` : '';
    const tip = `${x.label}: ${fmt(x.value)}${x.forecast ? ` verwacht${Number.isFinite(x.low) ? ` (${fmt(x.low)} – ${fmt(x.high)})` : ''}${x.n ? `, ${x.n} analisten` : ''}` : ''}`;
    return `<g><title>${esc(tip)}</title><rect x="${(cx - w / 2).toFixed(1)}" y="${Math.min(yv, yz).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1.5, Math.abs(yz - yv)).toFixed(1)}" rx="5" class="${x.forecast ? 'fh-fc' : 'fh-act'}${x.value < 0 ? ' neg' : ''}"/>${whisk}
      ${showVal(i) ? `<text x="${cx.toFixed(1)}" y="${(x.forecast && Number.isFinite(x.high) ? Math.min(Y(x.high), yv) : yv) - 7}" text-anchor="middle" class="col-v${x.forecast ? ' fh-soft' : ''}">${esc(fmt(x.value))}</text>` : ''}
      <text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" class="tl-axis">${esc(x.label)}${x.forecast ? '*' : ''}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" class="fh-est" role="img">${grid}${bars}</svg>`;
}

// Maandelijkse staafjes rond nul (MSPR -100..100). items: [{label 'YYYY-MM', v}]
function msprBars(items, { width = 920, height = 200 } = {}) {
  if (!items || !items.length) return '';
  const pad = { l: 36, r: 6, t: 14, b: 26 };
  const W = width - pad.l - pad.r;
  const H = height - pad.t - pad.b;
  const max = Math.max(10, ...items.map((x) => Math.abs(x.v || 0)));
  const Y = (v) => pad.t + H / 2 - (v / max) * (H / 2);
  const bw = W / items.length;
  const w = Math.max(3, Math.min(22, bw * 0.66));
  const M = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const step = Math.max(1, Math.ceil(items.length / 8));
  const grid = [max, 0, -max].map((v) => `<line x1="${pad.l}" x2="${pad.l + W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="tl-grid ${v === 0 ? 'zero' : ''}"/><text x="${pad.l - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="tl-axis">${v > 0 ? '+' : ''}${Math.round(v)}</text>`).join('');
  const bars = items.map((x, i) => {
    const v = x.v || 0;
    const cx = pad.l + i * bw + bw / 2;
    const [yy, mm] = x.label.split('-').map(Number);
    const lab = (items.length - 1 - i) % step === 0 ? `<text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" class="tl-axis">${M[mm - 1]} '${String(yy).slice(2)}</text>` : '';
    return `<g><title>${M[mm - 1]} ${yy}: ${v > 0 ? '+' : ''}${Math.round(v)}</title><rect x="${(cx - w / 2).toFixed(1)}" y="${Math.min(Y(v), Y(0)).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, Math.abs(Y(v) - Y(0))).toFixed(1)}" rx="3" class="${v >= 0 ? 'bar-pos' : 'bar-neg'}"/>${lab}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" class="fh-mspr" role="img" aria-label="Insidersentiment per maand">${grid}${bars}</svg>`;
}

// Desktop- en telefoonversie naast elkaar (CSS .rsp toont er één), zoals charts.both.
const MOBILE = { targetRange: { width: 380, height: 132 }, targetChart: { width: 380, height: 260 }, priceLine: { width: 380, height: 250 }, stackedCols: { width: 380, height: 260 }, estimateBars: { width: 380, height: 240 }, msprBars: { width: 380, height: 180 } };
const FNS = { targetRange, targetChart, priceLine, stackedCols, estimateBars, msprBars };
const both = Object.fromEntries(Object.entries(FNS).map(([name, fn]) => [name, (...args) => {
  const idx = fn.length;
  const d = fn(...args);
  if (!d) return d;
  const a2 = args.slice();
  a2[idx] = { ...(args[idx] || {}), ...MOBILE[name] };
  return `<div class="rsp"><div class="rsp-d">${d}</div><div class="rsp-m">${fn(...a2) || d}</div></div>`;
}]));

module.exports = { targetRange, targetChart, priceLine, stackedCols, estimateBars, msprBars, both, PALETTE };
