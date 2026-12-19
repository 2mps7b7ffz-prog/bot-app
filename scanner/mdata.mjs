// جلب الشموع: Yahoo (عقود الذهب والفضة والنفط الآجلة) و Binance (بيتكوين)
export const TFMS = { "5m": 300e3, "15m": 900e3, "30m": 1800e3 };
export const SRC = { XAU: { yahoo: "GC=F" }, XAG: { yahoo: "SI=F" }, OIL: { yahoo: "CL=F" }, BTC: { binance: "BTCUSDT" } };
export async function yahoo(sym, tf) {
  for (const h of ["query1", "query2"]) { try {
    const r = await fetch(`https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${tf}&range=60d`, { headers: { "User-Agent": "Mozilla/5.0 (compatible; signal-scanner/1.0)" } });
    if (!r.ok) throw new Error("HTTP " + r.status); const res = (await r.json()).chart.result[0], q = res.indicators.quote[0], D = { t: [], o: [], h: [], l: [], c: [], v: [] };
    res.timestamp.forEach((ts, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].some(x => x == null)) return;
      D.t.push(ts * 1000); D.o.push(q.open[i]); D.h.push(q.high[i]); D.l.push(q.low[i]); D.c.push(q.close[i]); D.v.push(q.volume[i] || 0); });
    return D; } catch (e) { console.log("yahoo", h, sym, tf, e.message); } }
  throw new Error("yahoo failed " + sym);
}
export async function binance(sym, tf, total = 5000) { let end = null, rows = [];
  while (rows.length < total) { const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=1000` + (end ? `&endTime=${end}` : ""));
    if (!r.ok) throw new Error("HTTP " + r.status); const d = await r.json(); if (!d.length) break; rows = d.concat(rows); end = d[0][0] - 1; if (d.length < 1000) break; }
  const D = { t: [], o: [], h: [], l: [], c: [], v: [] }; for (const k of rows.slice(-total)) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); } return D; }
export function closed(D, tf, n) { let L = D.t.length; while (L && D.t[L - 1] + TFMS[tf] > Date.now()) L--; const s = Math.max(0, L - n), o = {}; for (const k in D) o[k] = D[k].slice(s, L); return o; }
export const load = async (m, tf, n = 5000) => closed(SRC[m].yahoo ? await yahoo(SRC[m].yahoo, tf) : await binance(SRC[m].binance, tf, n + 1), tf, n);
