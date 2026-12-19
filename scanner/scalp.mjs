// ماسح السكالبينغ الآلي: كل 5 دقائق على GitHub — الذهب والفضة والنفط (Yahoo) وبيتكوين (Binance) على إطار 5 دقائق.
// يرسل إشعار ntfy فقط عند إشارة جديدة على آخر شمعة مغلقة، ويتجاهل الإشارات القديمة إذا تأخر التشغيل.
import fs from "fs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const SE = require("../scalp/engine.js");
const W = JSON.parse(fs.readFileSync("scanner/watchlist.json", "utf8"));
const STATE = ".scalp-state/state.json";
fs.mkdirSync(".scalp-state", { recursive: true });
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {};
const TF = 300e3, MAX_AGE = 12 * 60e3;
const SRC = { XAU: { yahoo: "GC=F" }, XAG: { yahoo: "SI=F" }, OIL: { yahoo: "CL=F" }, BTC: { binance: "BTCUSDT" } };

async function yahoo(sym) {
  for (const h of ["query1", "query2"]) { try {
    const r = await fetch(`https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=5m&range=60d`, { headers: { "User-Agent": "Mozilla/5.0 (compatible; signal-scanner/1.0)" } });
    if (!r.ok) throw new Error("HTTP " + r.status); const res = (await r.json()).chart.result[0], q = res.indicators.quote[0], D = { t: [], o: [], h: [], l: [], c: [], v: [] };
    res.timestamp.forEach((ts, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].some(x => x == null)) return;
      D.t.push(ts * 1000); D.o.push(q.open[i]); D.h.push(q.high[i]); D.l.push(q.low[i]); D.c.push(q.close[i]); D.v.push(q.volume[i] || 0); });
    return D; } catch (e) { console.log("yahoo", h, sym, e.message); } }
  throw new Error("yahoo failed");
}
async function binance(sym, total = 5000) { let end = null, rows = [];
  while (rows.length < total) { const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&limit=1000` + (end ? `&endTime=${end}` : ""));
    if (!r.ok) throw new Error("HTTP " + r.status); const d = await r.json(); if (!d.length) break; rows = d.concat(rows); end = d[0][0] - 1; if (d.length < 1000) break; }
  const D = { t: [], o: [], h: [], l: [], c: [], v: [] }; for (const k of rows.slice(-total)) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); } return D; }
function closed(D, n) { let L = D.t.length; while (L && D.t[L - 1] + TF > Date.now()) L--; const s = Math.max(0, L - n), o = {}; for (const k in D) o[k] = D[k].slice(s, L); return o; }
const fmt = x => x >= 1000 ? x.toFixed(2) : x >= 10 ? x.toFixed(3) : x.toFixed(4);
async function notify(title, body) { console.log("NOTIFY:", title, "|", body);
  try { await fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: W.ntfy_topic, title, message: body, tags: ["zap"], priority: 5 }) }); } catch (e) { console.log("ntfy", e.message); }
  const tk = process.env.TELEGRAM_TOKEN, ch = process.env.TELEGRAM_CHAT_ID;
  if (tk && ch) { try { await fetch(`https://api.telegram.org/bot${tk}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: ch, text: title + "\n" + body }) }); } catch {} } }

for (const m of Object.keys(SRC)) {
  try {
    const raw = SRC[m].yahoo ? await yahoo(SRC[m].yahoo) : await binance(SRC[m].binance), D = closed(raw, 5000);
    if (D.c.length < 600) throw new Error("not enough candles " + D.c.length);
    const st = state[m] || {};
    // إعادة الضبط مرة كل 6 ساعات (أسرع، وأثبت)
    if (!st.optAt || Date.now() - st.optAt > 6 * 3600e3) { const o = SE.optimize(SE.prepare(D, SE.cfgFor(m)), SE.cfgFor(m));
      st.optAt = Date.now(); st.approved = !!o.approved; st.p = o.best ? { threshold: o.best.threshold, min_agree: o.best.min_agree, rr: o.best.risk.reward_risk, sl: o.best.risk.atr_sl_mult } : null; }
    const c = SE.cfgFor(m); if (st.approved && st.p) { c.threshold = st.p.threshold; c.min_agree = st.p.min_agree; c.risk.reward_risk = st.p.rr; c.risk.atr_sl_mult = st.p.sl; }
    const P = SE.prepare(D, c), S = SE.signals(P, c), i = D.c.length - 1, age = Date.now() - (D.t[i] + TF), d = S.sig[i];
    console.log(m, "bars", D.c.length, "score", S.score[i].toFixed(2), "agree", S.agreeL[i], S.agreeS[i], "sig", d, "age", Math.round(age / 60e3) + "m", "approved", st.approved);
    if (d && st.sigT !== D.t[i] && age <= MAX_AGE) {
      const px = D.c[i], sd = P.atr[i] * c.risk.atr_sl_mult;
      await notify(`⚡ سكالبينغ ${d > 0 ? "🟢 شراء" : "🔴 بيع"} — ${SE.MARKETS[m].name} (5m)`,
        `دخول ${fmt(px)} | وقف ${fmt(px - d * sd)} | هدف ${fmt(px + d * sd * c.risk.reward_risk)}\nمسافة الوقف ${fmt(sd)} والهدف ${fmt(sd * c.risk.reward_risk)} — طبّقها على سعر وسيطك` +
        (SRC[m].yahoo ? "\n(السعر من العقود الآجلة وقد يختلف قليلاً عن سعر وسيطك)" : "") + (st.approved ? "" : "\n⚠️ هذا السوق لم يجتز الاختبار بعد السبريد"));
      st.sigT = D.t[i];
    }
    state[m] = st;
  } catch (e) { console.log(m, "ERROR", e.message); }
}
fs.writeFileSync(STATE, JSON.stringify(state));
