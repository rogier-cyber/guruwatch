'use strict';

// Test: kunnen we koersdoelen per bank zelf uit openbare MAR-overzichten halen?
// EU-banken moeten alle aanbevelingen van de laatste 12 maanden publiceren
// (Gedelegeerde Verordening (EU) 2016/958). Deze test haalt drie bronnen op,
// probeert ze te lezen en bewaart een samenvatting in probe_results ('banken').
const db = require('./db');

const UA = 'Mozilla/5.0 (compatible; GuruwatchResearch/0.1)';
const DB_PDF = 'https://www.deutsche-bank.de/dam/deutschebank/de/shared/pdf/empfehlungshistorie/history-of-recommendation-ib-research-en.pdf';
const DBR_COMPANY = 'https://research.db.com/Research/Disclosures/Company?ric=';
const DBR_RICS = ['ASML.AS', 'INGA.AS', 'ADYEN.AS', 'PHG.AS', 'SAPG.DE', 'SIEGn.DE', 'KBC.BR', 'SHEL.L', 'BAC.N', 'AAPL.OQ'];
const KEPLER = ['https://research.keplercheuvreux.com/app/disclosure', 'https://research.keplercheuvreux.com/disclosure/stock/'];
const ING = 'https://research.ing.com/portal/ING_mar.html';

const RATINGS = ['Buy', 'Hold', 'Sell', 'Neutral', 'Outperform', 'Underperform', 'Overweight', 'Underweight', 'Accumulate', 'Reduce', 'Restricted', 'Not Rated', 'Under Review'];
const RATING_RE = new RegExp(`\\b(${RATINGS.join('|')})\\b`, 'i');
const ISIN_RE = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/;
const DATE_RE = /\b(\d{1,2}-[A-Za-z]{3}-\d{2,4})\b/g;
const AMOUNT_RE = /\b(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?)\s*([A-Z]{3})\b/g;

async function get(url, asText = true) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(45000) });
  const body = asText ? await res.text() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get('content-type'), finalUrl: res.url, body };
}

const strip = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// Eén regel uit de Deutsche Bank-lijst:
// bedrijf ISIN analist rating ratingdatum koersdoel doeldatum slotkoers valuta.
// Het koersdoel staat zonder valuta; de valuta staat achter de slotkoers.
const ROW_TAIL_RE = /(\d{1,2}-[A-Za-z]{3}-\d{2,4})\s+([\d.,]+)\s+(\d{1,2}-[A-Za-z]{3}-\d{2,4})\s+([\d.,]+)\s+([A-Z]{3})\b/;
const num = (v) => {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
function parseDbLine(line) {
  const isin = line.match(ISIN_RE);
  if (!isin) return null;
  const company = line.slice(0, isin.index).trim();
  const rest = line.slice(isin.index + isin[0].length).trim();
  const rating = rest.match(RATING_RE);
  const tail = rest.match(ROW_TAIL_RE);
  if (tail) {
    return {
      company, isin: isin[1],
      analyst: rating && rating.index < tail.index ? rest.slice(0, rating.index).trim() : null,
      rating: rating && rating.index < tail.index ? rating[1] : null,
      ratingDate: tail[1], target: num(tail[2]), targetDate: tail[3], close: num(tail[4]), ccy: tail[5],
    };
  }
  const dates = [...rest.matchAll(DATE_RE)].map((m) => m[1]);
  const amounts = [...rest.matchAll(AMOUNT_RE)].map((m) => ({ value: m[1], ccy: m[2] }));
  return {
    company, isin: isin[1],
    analyst: rating ? rest.slice(0, rating.index).trim() : null,
    rating: rating ? rating[1] : null,
    ratingDate: dates[0] || null, targetDate: dates[1] || null,
    target: null, close: amounts[0] ? num(amounts[0].value) : null, ccy: amounts[0] ? amounts[0].ccy : null,
  };
}

// Hele PDF ophalen en alle regels teruggeven (ook gebruikt door de bronnentelling).
async function fetchDeutscheRows() {
  const r = await get(DB_PDF, false);
  if (r.status !== 200) throw new Error(`Deutsche Bank-PDF: HTTP ${r.status}`);
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: r.body });
  const res = await parser.getText();
  await parser.destroy();
  const lines = res.text.split('\n').map((l) => l.trim()).filter(Boolean);
  return { pages: res.total, lines, rows: lines.map(parseDbLine).filter(Boolean) };
}

async function probeDeutschePdf() {
  const out = { source: 'Deutsche Bank (private bank research) PDF', url: DB_PDF };
  try {
    const r = await get(DB_PDF, false);
    Object.assign(out, { status: r.status, type: r.type, bytes: r.body.length });
    if (r.status !== 200) return out;
    const { PDFParse } = require('pdf-parse');
    const parser = new PDFParse({ data: r.body });
    const res = await parser.getText();
    await parser.destroy();
    const lines = res.text.split('\n').map((l) => l.trim()).filter(Boolean);
    const rows = lines.map(parseDbLine).filter(Boolean);
    const complete = rows.filter((x) => x.rating && x.target && x.targetDate);
    const target = (x) => (x.targetDate || '').slice(-2);
    out.pages = res.total;
    out.lines = lines.length;
    out.rows = rows.length;
    out.complete = complete.length;
    out.companies = new Set(rows.map((x) => x.isin)).size;
    out.analysts = new Set(rows.map((x) => x.analyst).filter(Boolean)).size;
    out.nlBe = rows.filter((x) => /^(NL|BE)/.test(x.isin)).length;
    out.countries = rows.reduce((a, x) => ((a[x.isin.slice(0, 2)] = (a[x.isin.slice(0, 2)] || 0) + 1), a), {});
    out.targetYears = rows.reduce((a, x) => ((a[target(x)] = (a[target(x)] || 0) + 1), a), {});
    out.sampleRows = complete.slice(0, 15);
    out.badRows = rows.filter((x) => !(x.rating && x.target && x.targetDate)).slice(0, 10);
    out.rawLines = lines.slice(0, 60);
  } catch (err) {
    out.error = String(err.message).slice(0, 300);
  }
  return out;
}

async function probeDbResearch() {
  const out = { source: 'Deutsche Bank Research per bedrijf', items: [] };
  for (const ric of DBR_RICS) {
    const item = { ric };
    try {
      const r = await get(DBR_COMPANY + encodeURIComponent(ric));
      const text = strip(r.body);
      const rating = text.match(/Rating[^A-Za-z0-9]{0,10}([A-Z][A-Za-z ]{2,20}?)\s*(?:as of|,|\()\s*(\d{4}-[A-Za-z]{3}-\d{1,2})/);
      const tp = text.match(/Target Price[^0-9]{0,40}([\d.,]+)\s*([A-Z]{3})/i);
      const i = text.search(/Target Price/i);
      Object.assign(item, {
        status: r.status, bytes: r.body.length,
        rating: rating ? rating[1].trim() : null, ratingDate: rating ? rating[2] : null,
        target: tp ? `${tp[1]} ${tp[2]}` : null,
        historyRows: (text.match(/\d{4}-[A-Za-z]{3}-\d{1,2}/g) || []).length,
        snippet: i >= 0 ? text.slice(Math.max(0, i - 400), i + 800) : text.slice(0, 800),
      });
    } catch (err) {
      item.error = String(err.message).slice(0, 200);
    }
    out.items.push(item);
  }
  return out;
}

async function probeKepler() {
  const out = { source: 'Kepler Cheuvreux disclosure', pages: [] };
  for (const url of KEPLER) {
    const page = { url };
    try {
      const r = await get(url);
      const scripts = [...r.body.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => new URL(m[1], r.finalUrl).href);
      Object.assign(page, { status: r.status, finalUrl: r.finalUrl, bytes: r.body.length, title: (r.body.match(/<title>([^<]*)/i) || [])[1] || null, scripts, text: strip(r.body).slice(0, 1500) });
      // API-paden uit de JS-bundels vissen.
      const found = new Set();
      for (const src of scripts.slice(0, 4)) {
        try {
          const js = (await get(src)).body;
          for (const m of js.matchAll(/["'`]((?:https?:\/\/[a-z0-9.-]*keplercheuvreux\.com)?\/(?:api|app\/api|rest|services?)\/[^"'`\s]{2,100})["'`]/gi)) found.add(m[1]);
          for (const m of js.matchAll(/["'`]([^"'`\s]*disclosure[^"'`\s]{0,80})["'`]/gi)) found.add(m[1]);
        } catch { /* volgende bundel */ }
      }
      page.apiPaths = [...found].slice(0, 80);
    } catch (err) {
      page.error = String(err.message).slice(0, 200);
    }
    out.pages.push(page);
  }
  return out;
}

async function probeIng() {
  const out = { source: 'ING Research MAR', url: ING };
  try {
    const r = await get(ING);
    out.status = r.status;
    out.mentionsOnRequest = /on request|upon request|email/i.test(r.body);
    out.text = strip(r.body).slice(0, 1200);
  } catch (err) {
    out.error = String(err.message).slice(0, 200);
  }
  return out;
}

async function runBankProbe() {
  const result = {
    deutschePdf: await probeDeutschePdf(),
    dbResearch: await probeDbResearch(),
    kepler: await probeKepler(),
    ing: await probeIng(),
  };
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['banken', JSON.stringify(result)]);
  return { pdfRows: result.deutschePdf.rows || 0, dbrTargets: result.dbResearch.items.filter((x) => x.target).length };
}

async function maybeRunBankProbe() {
  const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'banken' AND ran_at > now() - interval '20 hours'`);
  if (recent) return { skipped: true };
  return runBankProbe();
}

module.exports = { runBankProbe, maybeRunBankProbe, parseDbLine, fetchDeutscheRows, get, strip, UA };
