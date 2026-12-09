'use strict';

// Rekent de ruwe Finnhub-antwoorden om naar een overzichtelijk model voor de proef-aandeelpagina
// (/finnhub/aandeel/:symbol). De template doet alleen nog opmaak.

const DAY = 86400000;
const nl = (o) => new Intl.NumberFormat('nl-NL', o);
const n0 = nl({ maximumFractionDigits: 0 });
const n1 = nl({ maximumFractionDigits: 1 });
const n2 = nl({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const today = () => new Date().toISOString().slice(0, 10);

const CUR = { USD: '$', EUR: '€', GBP: '£', GBp: 'p', CHF: 'CHF ', JPY: '¥' };

function makeFmt(cur) {
  const s = CUR[cur] != null ? CUR[cur] : (cur ? cur + ' ' : '$');
  const pence = cur === 'GBp' || cur === 'GBX';
  const price = (v) => (isNum(v) ? (pence ? `${n2.format(v)}p` : `${v < 0 ? '−' : ''}${s}${n2.format(Math.abs(v))}`) : '–');
  const money = (v) => {
    if (!isNum(v)) return '–';
    const a = Math.abs(v);
    const sign = v < 0 ? '−' : '';
    const ss = pence ? '£' : s;
    if (a >= 1e12) return `${sign}${ss}${n2.format(a / 1e12)} bln`;
    if (a >= 1e9) return `${sign}${ss}${n1.format(a / 1e9)} mld`;
    if (a >= 1e6) return `${sign}${ss}${n0.format(a / 1e6)} mln`;
    return `${sign}${ss}${n0.format(a)}`;
  };
  const count = (v) => {
    if (!isNum(v)) return '–';
    const a = Math.abs(v);
    if (a >= 1e9) return `${n1.format(v / 1e9)} mld`;
    if (a >= 1e6) return `${n1.format(v / 1e6)} mln`;
    if (a >= 1e4) return `${n0.format(v / 1e3)}k`;
    return n0.format(v);
  };
  const pct = (v, signed = true) => (isNum(v) ? `${signed && v > 0 ? '+' : ''}${n1.format(v * 100)}%` : '–');
  const num = (v, d = 1) => (isNum(v) ? nl({ maximumFractionDigits: d }).format(v) : '–');
  const date = (v) => {
    if (!v) return '–';
    const d = typeof v === 'number' ? new Date(v * 1000) : new Date(String(v).slice(0, 10) + 'T12:00:00Z');
    return Number.isNaN(d.getTime()) ? '–' : d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  };
  return { price, money, count, pct, num, date, sym: s };
}

const tone = (v) => (!isNum(v) || v === 0 ? '' : v > 0 ? 'pos' : 'neg');

function verdict(score) {
  if (!isNum(score)) return { label: 'Geen oordeel', cls: 'na' };
  if (score >= 4.3) return { label: 'Sterk kopen', cls: 'sb' };
  if (score >= 3.6) return { label: 'Kopen', cls: 'b' };
  if (score >= 2.6) return { label: 'Houden', cls: 'h' };
  if (score >= 1.9) return { label: 'Verkopen', cls: 's' };
  return { label: 'Sterk verkopen', cls: 'ss' };
}

const recoCounts = (r) => {
  if (!r) return null;
  const c = { strong_buy: r.strongBuy || 0, buy: r.buy || 0, hold: r.hold || 0, sell: r.sell || 0, strong_sell: r.strongSell || 0 };
  c.total = c.strong_buy + c.buy + c.hold + c.sell + c.strong_sell;
  if (!c.total) return null;
  c.score = (5 * c.strong_buy + 4 * c.buy + 3 * c.hold + 2 * c.sell + c.strong_sell) / c.total;
  return c;
};

// Revenue breakdown: elke categorie is een lijst van "versies" (rapportage-indelingen).
// Kies de versie met de meest recente periode.
function pickGroup(groups) {
  let best = null;
  let bestMax = '';
  for (const g of arr(groups)) {
    const series = arr(g).filter((s) => s && Array.isArray(s.data) && s.data.length);
    const mx = series.reduce((m, s) => s.data.reduce((mm, d) => (d.period > mm ? d.period : mm), m), '');
    if (series.length && (mx > bestMax || (mx === bestMax && series.length > (best ? best.length : 0)))) { best = series; bestMax = mx; }
  }
  return best;
}

const ACTIONS = { up: ['Upgrade', 'pos'], down: ['Downgrade', 'neg'], init: ['Nieuw', ''], main: ['Herhaald', ''], reit: ['Herhaald', ''] };
const GRADE_NL = {
  'strong buy': 'Sterk kopen', buy: 'Kopen', outperform: 'Outperform', overweight: 'Overweight', 'market outperform': 'Outperform', 'sector outperform': 'Outperform', accumulate: 'Kopen',
  hold: 'Houden', neutral: 'Neutraal', 'equal-weight': 'Neutraal', 'equal weight': 'Neutraal', 'market perform': 'Neutraal', 'sector perform': 'Neutraal', 'in-line': 'Neutraal', 'peer perform': 'Neutraal',
  sell: 'Verkopen', underperform: 'Underperform', underweight: 'Underweight', reduce: 'Afbouwen', 'strong sell': 'Sterk verkopen',
};
const gradeNl = (g) => (g ? GRADE_NL[String(g).toLowerCase()] || g : '');
const gradeTone = (g) => {
  const x = String(g || '').toLowerCase();
  if (/buy|outperform|overweight|accumulate|positive/.test(x)) return 'pos';
  if (/sell|underperform|underweight|reduce|negative/.test(x)) return 'neg';
  return '';
};

function build(D, symbol) {
  const d = (k) => (D && D[k] != null ? D[k] : null);
  const p = d('profile') || d('profile2') || {};
  const p2 = d('profile2') || {};
  const cur = p.currency || p2.currency || 'USD';
  const f = makeFmt(cur);
  const now = Date.now();
  const q = d('quote') || {};
  const m = (d('metric') && d('metric').metric) || {};
  const isEtf = !!(d('etf_profile') && d('etf_profile').profile);

  const M = { symbol, f, tone, isEtf, cur };
  M.name = (p.name || p2.name) ? require('./format').company(p.name || p2.name) : (isEtf && d('etf_profile').profile.name) || symbol;
  M.logo = p.logo || p2.logo || '';
  M.web = p.weburl || p2.weburl || '';
  M.subtitle = [p.exchange && p.exchange.replace(/ - .*/, ''), p.gsector || p2.finnhubIndustry, p.gind].filter(Boolean).join(' · ');
  M.description = p.description || (isEtf ? d('etf_profile').profile.description : '') || '';
  M.facts = [
    p.city ? ['Hoofdkantoor', [p.city, p.state, p.country].filter(Boolean).join(', ').replace(/\b([A-Z])([A-Z]{2,})\b/g, (a, x, y) => x + y.toLowerCase())] : null,
    isNum(p.employeeTotal) ? ['Medewerkers', n0.format(p.employeeTotal)] : null,
    p.ipo ? ['Beursgang', f.date(p.ipo)] : null,
    p.isin ? ['ISIN', p.isin] : null,
    isNum(p.insiderOwnership) ? ['Bezit insiders', `${n1.format(p.insiderOwnership)}%`] : null,
    isNum(p.institutionOwnership) ? ['Bezit instellingen', `${n1.format(p.institutionOwnership)}%`] : null,
  ].filter(Boolean);

  // Koers
  M.price = q.c || null;
  M.change = isNum(q.dp) ? q.dp / 100 : null;
  M.quoteTime = q.t ? f.date(q.t) : '';
  M.marketCap = isNum(p.marketCapitalization) ? p.marketCapitalization * 1e6 : isNum(m.marketCapitalization) ? m.marketCapitalization * 1e6 : null;

  // Koersgrafiek: weekslot laatste 5 jaar, rendementen.
  const cd = d('candle');
  M.prices = [];
  M.returns = [];
  if (cd && Array.isArray(cd.t) && cd.t.length) {
    const t = cd.t;
    const c = cd.c;
    const from = now / 1000 - 5 * 365.25 * 86400;
    for (let i = 0; i < t.length; i++) if (t[i] >= from && (i % 5 === 0 || i === t.length - 1)) M.prices.push({ t: t[i] * 1000, c: c[i] });
    const last = c[c.length - 1];
    const back = (days) => { const target = t[t.length - 1] - days * 86400; let i = t.length - 1; while (i > 0 && t[i] > target) i--; return t[i] <= target ? c[i] : null; };
    M.returns = [['1 maand', 30], ['1 jaar', 365], ['3 jaar', 1096], ['5 jaar', 1826], ['10 jaar', 3652]]
      .map(([l, n]) => { const b = back(n); return b ? { label: l, value: last / b - 1 } : null; }).filter(Boolean);
    M.since = new Date(t[0] * 1000).getUTCFullYear();
  }
  M.hi52 = m['52WeekHigh'];
  M.lo52 = m['52WeekLow'];

  // Analisten: adviestrend
  const reco = arr(d('reco')).slice().sort((a, b) => (a.period < b.period ? 1 : -1));
  M.counts = recoCounts(reco[0]);
  M.recoPeriod = reco[0] ? reco[0].period : null;
  M.verdict = verdict(M.counts && M.counts.score);
  M.recoMonths = reco.slice(0, 24).reverse().map((r) => { const c = recoCounts(r); return c ? { month: r.period.slice(0, 7), ratings: c } : null; }).filter(Boolean);
  const prev = reco.find((r) => r.period <= new Date(now - 90 * DAY).toISOString().slice(0, 10));
  const pc = recoCounts(prev);
  M.recoShift = M.counts && pc ? M.counts.score - pc.score : null;

  // Consensus koersdoel (alleen als recent: laatste 6 maanden)
  const pt = d('pt');
  M.target = null;
  if (pt && isNum(pt.targetMean) && pt.targetMean > 0 && (!pt.lastUpdated || Date.parse(pt.lastUpdated.slice(0, 10)) > now - 183 * DAY)) {
    M.target = { mean: pt.targetMean, median: pt.targetMedian, low: pt.targetLow, high: pt.targetHigh, n: pt.numberAnalysts, updated: pt.lastUpdated, upside: M.price ? pt.targetMean / M.price - 1 : null };
  }
  if (M.target && M.price) {
    const up = (v) => (isNum(v) && v > 0 ? v / M.price - 1 : null);
    M.target.lowUp = up(M.target.low);
    M.target.highUp = up(M.target.high);
    M.target.medianUp = up(M.target.median);
  }

  // Koersdoel door de tijd (consensus), laatste 3 jaar, één punt per week.
  M.targetHist = [];
  const phRaw = d('pt_hist');
  const ph = arr(Array.isArray(phRaw) ? phRaw : phRaw && phRaw.data)
    .map((x) => ({ t: Date.parse(String(x.lastUpdated || '').slice(0, 10)), mean: x.targetMean, low: x.targetLow, high: x.targetHigh, median: x.targetMedian, n: x.numberAnalysts }))
    .filter((x) => x.t > now - 3 * 365.25 * DAY && isNum(x.mean) && x.mean > 0)
    .sort((a, b) => a.t - b.t);
  let lastWeek = -1;
  ph.forEach((x, i) => {
    const wk = Math.floor(x.t / (7 * DAY));
    if (wk !== lastWeek || i === ph.length - 1) { if (wk === lastWeek) M.targetHist.pop(); M.targetHist.push(x); lastWeek = wk; }
  });
  // Alleen tonen als de reeks tot recent loopt.
  if (M.targetHist.length < 4 || M.targetHist[M.targetHist.length - 1].t < now - 183 * DAY) M.targetHist = [];
  if (M.targetHist.length) {
    const first = M.targetHist[0];
    const lastT = M.targetHist[M.targetHist.length - 1];
    M.targetTrend = { from: first.mean, to: lastT.mean, change: lastT.mean / first.mean - 1, since: first.t };
    const yearAgo = M.targetHist.find((x) => x.t >= now - 365 * DAY);
    if (yearAgo) M.targetTrend.year = lastT.mean / yearAgo.mean - 1;
  }

  // Up- en downgrades (laatste 12 maanden)
  const ud = arr(d('updown')).filter((x) => x.gradeTime * 1000 > now - 365 * DAY).sort((a, b) => b.gradeTime - a.gradeTime);
  M.actions = ud.slice(0, 14).map((x) => ({ date: f.date(x.gradeTime), firm: x.company, action: ACTIONS[x.action] || [x.action, ''], from: gradeNl(x.fromGrade), to: gradeNl(x.toGrade), toTone: gradeTone(x.toGrade) }));
  M.actionStats = { total: ud.length, up: ud.filter((x) => x.action === 'up').length, down: ud.filter((x) => x.action === 'down').length, firms: new Set(ud.map((x) => x.company)).size };

  // Jaarcijfers (bedragen in miljoenen bij Finnhub)
  const byYear = (k) => { const o = {}; for (const r of arr(d(k) && d(k).financials)) if (r && r.year) o[r.year] = r; return o; };
  const ic = byYear('fin_ic');
  const cf = byYear('fin_cf');
  const bs = byYear('fin_bs');
  const years = Object.keys(ic).map(Number).sort((a, b) => a - b).slice(-6);
  const mil = (v) => (isNum(v) ? v * 1e6 : null);
  M.years = years;
  const row = (label, fn, kind = 'money') => ({ label, kind, values: years.map(fn) });
  M.finRows = years.length ? [
    row('Omzet', (y) => mil(ic[y].revenue)),
    row('Brutowinst', (y) => mil(ic[y].grossIncome)),
    row('Bedrijfsresultaat (EBIT)', (y) => mil(ic[y].ebit)),
    row('Nettowinst', (y) => mil(ic[y].netIncome)),
    row('Winst per aandeel', (y) => ic[y].dilutedEPS, 'price'),
    row('Vrije kasstroom', (y) => (cf[y] ? mil(cf[y].fcf) : null)),
    row('Brutomarge', (y) => (ic[y].revenue ? ic[y].grossIncome / ic[y].revenue : null), 'pct'),
    row('Nettomarge', (y) => (ic[y].revenue ? ic[y].netIncome / ic[y].revenue : null), 'pct'),
    row('Nettoschuld', (y) => (bs[y] ? mil(bs[y].netDebt) : null)),
  ].filter((r) => r.values.some(isNum)) : [];
  const lastY = years[years.length - 1];
  M.lastYear = lastY;
  M.revGrowth = lastY && ic[lastY - 1] && ic[lastY - 1].revenue ? ic[lastY].revenue / ic[lastY - 1].revenue - 1 : null;

  // Kengetallen
  const k = (label, v, kind, hint) => (isNum(v) ? { label, v, kind, hint } : null);
  M.ratios = [
    k('K/w (12 mnd)', m.peTTM, 'x', 'Koers gedeeld door de winst per aandeel'),
    k('Verwachte k/w', m.forwardPE, 'x', 'Op basis van de winstverwachting'),
    k('Koers/boekwaarde', m.pb || m.pbAnnual, 'x'),
    k('Koers/omzet', m.psTTM, 'x'),
    k('EV/EBITDA', m.evEbitdaTTM, 'x'),
    k('Rendement eigen vermogen', isNum(m.roeTTM) ? m.roeTTM / 100 : null, 'pct'),
    k('Brutomarge', isNum(m.grossMarginTTM) ? m.grossMarginTTM / 100 : null, 'pct'),
    k('Operationele marge', isNum(m.operatingMarginTTM) ? m.operatingMarginTTM / 100 : null, 'pct'),
    k('Omzetgroei (5 jaar, p.j.)', isNum(m.revenueGrowth5Y) ? m.revenueGrowth5Y / 100 : null, 'pct'),
    k('Winstgroei (5 jaar, p.j.)', isNum(m.epsGrowth5Y) ? m.epsGrowth5Y / 100 : null, 'pct'),
    k('Schuld/eigen vermogen', m['totalDebt/totalEquityQuarterly'], 'x'),
    k('Beta', m.beta, 'x', 'Beweeglijkheid ten opzichte van de markt'),
  ].filter(Boolean);
  M.divYield = isNum(m.currentDividendYieldTTM) && m.currentDividendYieldTTM > 0 ? m.currentDividendYieldTTM / 100 : null;

  // Omzet per segment, per regio en KPI's
  const rb = d('revbreak2') && d('revbreak2').data;
  M.segments = null;
  M.regions = null;
  M.kpis = [];
  if (rb && rb.annual) {
    const prod = pickGroup(rb.annual.revenue_by_product);
    if (prod) {
      const ys = [...new Set(prod.flatMap((s) => s.data.map((x) => x.period.slice(0, 4))))].sort().slice(-6);
      const series = prod.map((s) => ({ label: s.label, values: ys.map((y) => { const x = s.data.find((z) => z.period.slice(0, 4) === y); return x && isNum(x.value) ? x.value : 0; }) }))
        .filter((s) => s.values.some((v) => v > 0))
        .sort((a, b) => b.values[b.values.length - 1] - a.values[a.values.length - 1]);
      if (series.length) {
        const lastTotal = series.reduce((s, x) => s + x.values[x.values.length - 1], 0);
        M.segments = { years: ys, series, latest: series.map((s) => ({ label: s.label, value: s.values[s.values.length - 1], share: lastTotal ? s.values[s.values.length - 1] / lastTotal : 0, growth: s.values.length > 1 && s.values[s.values.length - 2] > 0 ? s.values[s.values.length - 1] / s.values[s.values.length - 2] - 1 : null })) };
      }
    }
    const geo = pickGroup(rb.annual.revenue_by_geography);
    if (geo) {
      const lastP = geo.reduce((mx, s) => s.data.reduce((mm, x) => (x.period > mm ? x.period : mm), mx), '');
      const items = geo.map((s) => { const x = s.data.find((z) => z.period === lastP); return { label: s.label, value: x && isNum(x.value) ? x.value : 0 }; }).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
      const tot = items.reduce((s, x) => s + x.value, 0);
      if (items.length) M.regions = { year: lastP.slice(0, 4), items: items.map((x) => ({ ...x, share: x.value / tot })) };
    }
    const src = (rb.quarterly && pickGroup(rb.quarterly.other)) || pickGroup(rb.annual.other);
    if (src) {
      M.kpiFreq = rb.quarterly && pickGroup(rb.quarterly.other) ? 'kwartaal' : 'jaar';
      M.kpis = src.map((s) => {
        const pts = s.data.filter((x) => isNum(x.value)).sort((a, b) => (a.period < b.period ? -1 : 1)).slice(-12);
        if (!pts.length) return null;
        const last = pts[pts.length - 1];
        const yoyIdx = pts.length - (M.kpiFreq === 'kwartaal' ? 5 : 2);
        const yoy = yoyIdx >= 0 && pts[yoyIdx].value ? last.value / pts[yoyIdx].value - 1 : null;
        return { label: s.label, last: last.value, period: last.period, values: pts.map((x) => x.value), yoy };
      }).filter((x) => x && x.period > new Date(now - 550 * DAY).toISOString().slice(0, 10)).slice(0, 8);
    }
  }

  // Earnings quality score
  const eqs = arr(d('eqs') && d('eqs').data).slice().sort((a, b) => (a.period < b.period ? 1 : -1));
  M.quality = eqs[0] && isNum(eqs[0].score) ? {
    score: eqs[0].score, letter: eqs[0].letterScore, period: eqs[0].period,
    parts: [['Groei', eqs[0].growth], ['Winstgevendheid', eqs[0].profitability], ['Kasstroom en kapitaalinzet', eqs[0].cashGenerationCapitalAllocation], ['Financiële gezondheid', eqs[0].leverage]].filter((x) => isNum(x[1])),
    history: eqs.slice(0, 12).reverse().map((x) => ({ year: x.period.slice(0, 4), score: x.score, letter: x.letterScore })),
  } : null;

  // Insidersentiment (MSPR, -100 tot 100) per maand
  const ins = arr(d('insent') && d('insent').data).slice().sort((a, b) => (a.year - b.year) || (a.month - b.month));
  const nowYm = new Date().toISOString().slice(0, 7);
  const insP = ins.filter((x) => `${x.year}-${String(x.month).padStart(2, '0')}` <= nowYm).slice(-24);
  M.sentiment = insP.length ? {
    months: insP.map((x) => ({ label: `${x.year}-${String(x.month).padStart(2, '0')}`, v: x.mspr, change: x.change })),
    recent: insP.slice(-6).reduce((s, x) => s + (x.mspr || 0), 0) / Math.min(6, insP.length),
  } : null;

  // Insidertransacties: echte aan- en verkopen op de beurs
  const tx = arr(d('insiders') && d('insiders').data)
    .filter((x) => !x.isDerivative && (x.transactionCode === 'P' || x.transactionCode === 'S' || (!x.transactionCode && x.change && x.transactionPrice > 0)))
    .filter((x) => Date.parse(x.transactionDate) > now - 365 * DAY)
    .sort((a, b) => (a.transactionDate < b.transactionDate ? 1 : -1));
  const val = (x) => Math.abs(x.change || 0) * (x.transactionPrice || 0);
  M.insiderTx = tx.slice(0, 12).map((x) => ({ name: x.name, buy: x.change > 0, shares: Math.abs(x.change), price: x.transactionPrice, value: val(x), date: f.date(x.transactionDate) }));
  M.insiderTotals = { bought: tx.filter((x) => x.change > 0).reduce((s, x) => s + val(x), 0), sold: tx.filter((x) => x.change < 0).reduce((s, x) => s + val(x), 0), n: tx.length };

  // Eigendom
  const sharesOut = isNum(p.shareOutstanding) ? p.shareOutstanding * 1e6 : null;
  M.holders = arr(d('ownership') && d('ownership').ownership).slice(0, 10).map((x) => ({ name: x.name, share: x.share, change: x.change, pct: sharesOut ? x.share / sharesOut : null, date: x.filingDate }));
  M.funds = arr(d('fundown') && d('fundown').ownership).slice(0, 8).map((x) => ({ name: x.name, share: x.share, change: x.change, pct: sharesOut ? x.share / sharesOut : null, weight: x.portfolioPercent }));

  // Bestuur
  M.execs = arr(d('executive') && d('executive').executive).slice(0, 8).map((x) => ({ name: String(x.name || '').replace(/^(Mr|Ms|Mrs|Dr)\.?\s+/i, ''), role: x.position, since: x.since, age: x.age, pay: isNum(x.compensation) && x.compensation > 0 ? x.compensation : null, cur: x.currency }));

  // Vergelijkbaar
  M.peers = arr(d('peers')).filter((x) => x && x !== symbol).slice(0, 10);

  // Nieuws
  M.news = arr(d('news')).slice().sort((a, b) => b.datetime - a.datetime).slice(0, 8).map((x) => ({ title: x.headline, source: x.source, url: x.url, image: x.image, date: f.date(x.datetime), summary: x.summary && x.summary.length > 220 ? x.summary.slice(0, 218) + '…' : x.summary }));

  // Earnings calls
  M.calls = arr(d('transcripts') && d('transcripts').transcripts).filter((x) => x.quarter > 0).slice(0, 6).map((x) => ({ title: `Q${x.quarter} ${x.year}`, date: f.date(x.time), sub: x.title }));
  M.callCount = arr(d('transcripts') && d('transcripts').transcripts).length;

  // Verwachtingen: omzet en winst per aandeel, historie + toekomst
  const y0 = new Date().getUTCFullYear();
  const est = (key, avg, lo, hi, actual) => {
    const rows = arr(d(key) && d(key).data).filter((x) => x.year >= y0 && x.year <= y0 + 4).sort((a, b) => a.year - b.year);
    const items = [];
    for (const y of years.slice(-4)) if (y < y0 && isNum(actual(y))) items.push({ label: String(y), value: actual(y), forecast: false });
    for (const r of rows) if (isNum(r[avg]) && !items.find((x) => x.label === String(r.year))) items.push({ label: String(r.year), value: r[avg], low: r[lo], high: r[hi], n: r.numberAnalysts, forecast: true });
    return items.length > 1 ? items : null;
  };
  M.estRevenue = est('rev_a', 'revenueAvg', 'revenueLow', 'revenueHigh', (y) => mil(ic[y] && ic[y].revenue));
  M.estEps = est('eps_a', 'epsAvg', 'epsLow', 'epsHigh', (y) => ic[y] && ic[y].dilutedEPS);

  // Winstverrassingen (laatste 8 kwartalen)
  M.surprises = arr(d('surprise')).filter((x) => isNum(x.actual) && isNum(x.estimate)).sort((a, b) => (a.period < b.period ? 1 : -1)).slice(0, 8).reverse()
    .map((x) => ({ label: `Q${x.quarter} '${String(x.year).slice(2)}`, value: isNum(x.surprisePercent) ? x.surprisePercent / 100 : null, sub: `${f.price(x.actual)} vs ${f.price(x.estimate)}` }));
  M.beats = M.surprises.filter((x) => x.value > 0).length;

  // Volgende cijfers
  const cal = arr(d('cal') && d('cal').earningsCalendar).filter((x) => x.date >= today()).sort((a, b) => (a.date < b.date ? -1 : 1));
  M.nextEarnings = cal[0] ? { date: f.date(cal[0].date), eps: cal[0].epsEstimate, revenue: cal[0].revenueEstimate, q: `Q${cal[0].quarter} ${cal[0].year}`, hour: cal[0].hour === 'amc' ? 'na slot' : cal[0].hour === 'bmo' ? 'voor opening' : '' } : null;

  // Dividend per jaar (laatste 10 jaar)
  const divs = arr(d('dividend'));
  const perYear = {};
  for (const x of divs) { const y = String(x.date || x.payDate || '').slice(0, 4); if (y && isNum(x.adjustedAmount || x.amount)) perYear[y] = (perYear[y] || 0) + (x.adjustedAmount || x.amount); }
  const dy = Object.keys(perYear).sort().filter((y) => Number(y) < y0).slice(-10);
  M.dividends = dy.length >= 2 ? dy.map((y) => ({ label: y, value: perYear[y] })) : null;

  // ETF
  if (isEtf) {
    const ep = d('etf_profile').profile;
    M.etf = {
      facts: [['Beheerder', ep.etfCompany], ['Kosten per jaar', isNum(ep.expenseRatio) ? `${n2.format(ep.expenseRatio)}%` : null], ['Vermogen', f.money(ep.aum)], ['Dividendrendement', isNum(ep.dividendYield) ? `${n2.format(ep.dividendYield)}%` : null], ['Start', f.date(ep.inceptionDate)], ['Segment', ep.investmentSegment], ['Aantal posities', d('etf_hold') ? d('etf_hold').numberOfHoldings : null]].filter((x) => x[1] && x[1] !== '–'),
      holdings: arr(d('etf_hold') && d('etf_hold').holdings).slice(0, 15),
      sectors: arr(d('etf_sector') && d('etf_sector').sectorExposure).filter((x) => x.exposure > 0).sort((a, b) => b.exposure - a.exposure),
      countries: arr(d('etf_country') && d('etf_country').countryExposure).filter((x) => x.exposure > 0).sort((a, b) => b.exposure - a.exposure).slice(0, 8),
      style: d('etf_alloc') && d('etf_alloc').data,
    };
  }

  // Wat je moet weten: korte feiten uit de data
  const kp = [];
  if (M.counts) kp.push(`${M.counts.total} analisten volgen ${M.name}. Hun gemiddelde oordeel is ${M.verdict.label.toLowerCase()}${M.recoShift && Math.abs(M.recoShift) >= 0.1 ? `, ${M.recoShift > 0 ? 'positiever' : 'negatiever'} dan drie maanden geleden` : ''}.`);
  if (M.target && isNum(M.target.upside)) kp.push(`Het gemiddelde koersdoel is ${f.price(M.target.mean)}. Dat ligt ${n0.format(Math.abs(M.target.upside * 100))}% ${M.target.upside >= 0 ? 'boven' : 'onder'} de huidige koers.`);
  if (isNum(M.revGrowth)) kp.push(`De omzet ${M.revGrowth >= 0 ? 'groeide' : 'daalde'} in ${lastY} met ${n1.format(Math.abs(M.revGrowth * 100))}% naar ${f.money(mil(ic[lastY].revenue))}.`);
  if (M.quality) kp.push(`De kwaliteit van de winst krijgt een ${M.quality.letter} (${n0.format(M.quality.score)} van 100), vooral door ${M.quality.parts.slice().sort((a, b) => b[1] - a[1])[0][0].toLowerCase()}.`);
  if (M.insiderTotals.n) kp.push(`Insiders ${M.insiderTotals.bought > M.insiderTotals.sold ? 'kochten' : 'verkochten'} het afgelopen jaar per saldo voor ${f.money(Math.abs(M.insiderTotals.bought - M.insiderTotals.sold))} aan aandelen.`);
  if (M.nextEarnings) kp.push(`De volgende cijfers (${M.nextEarnings.q}) komen op ${M.nextEarnings.date}${isNum(M.nextEarnings.eps) ? `. Analisten rekenen op ${f.price(M.nextEarnings.eps)} winst per aandeel` : ''}.`);
  M.keyPoints = kp.slice(0, 6);

  return M;
}

module.exports = { build, makeFmt, pickGroup, verdict };
