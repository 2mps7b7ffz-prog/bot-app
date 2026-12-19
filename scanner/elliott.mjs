// ماسح موجات إليوت: يعمل على GitHub كل 15 دقيقة على إطار الساعة للأسواق الستة.
// يحسب عدّ الموجات والفرص، ويختبر نفس القواعد على سنتين من البيانات الحقيقية (بلا أي تحسين للمعاملات)،
// ويرسل إشعار ntfy فور ظهور فرصة جديدة مع الدخول والوقف والأهداف، ويكتب data/ew.json ليقرأه التطبيق.
import fs from "fs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const EW = require("../elliott/engine.js");
const W = JSON.parse(fs.readFileSync("scanner/watchlist.json", "utf8"));
const SRC = { XAU: { yahoo: "GC=F" }, XAG: { yahoo: "SI=F" }, OIL: { yahoo: "CL=F" }, NAS: { yahoo: "NQ=F" }, DOW: { yahoo: "YM=F" }, BTC: { binance: "BTCUSDT" } };
const HOUR = 3600e3, KEEP = 500, OUT = "data/ew.json", APP = "https://2mps7b7ffz-prog.github.io/bot-app/elliott/";
const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
const sent = prev.sent || {};
const r7 = x => +(+x).toPrecision(7);
const fmt = x => x >= 1000 ? x.toFixed(1) : x >= 10 ? x.toFixed(2) : x.toFixed(4);

async function yahoo(sym) {
  for (const h of ["query1", "query2"]) { try {
    const r = await fetch(`https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1h&range=730d`, { headers: { "User-Agent": "Mozilla/5.0 (compatible; signal-scanner/1.0)" } });
    if (!r.ok) throw new Error("HTTP " + r.status); const res = (await r.json()).chart.result[0], q = res.indicators.quote[0], D = { t: [], o: [], h: [], l: [], c: [], v: [] };
    res.timestamp.forEach((ts, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].some(x => x == null)) return;
      D.t.push(ts * 1000); D.o.push(q.open[i]); D.h.push(q.high[i]); D.l.push(q.low[i]); D.c.push(q.close[i]); D.v.push(q.volume[i] || 0); });
    return D; } catch (e) { console.log("yahoo", h, sym, e.message); } }
  throw new Error("yahoo failed " + sym);
}
async function binance(sym, total = 17000) { let end = null, rows = [];
  while (rows.length < total) { const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=1h&limit=1000` + (end ? `&endTime=${end}` : ""));
    if (!r.ok) throw new Error("HTTP " + r.status); const d = await r.json(); if (!d.length) break; rows = d.concat(rows); end = d[0][0] - 1; if (d.length < 1000) break; }
  const D = { t: [], o: [], h: [], l: [], c: [], v: [] }; for (const k of rows.slice(-total)) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); } return D; }
const slice = (D, a, b) => { const o = {}; for (const k in D) o[k] = D[k].slice(a, b); return o; };

async function notify(title, body, click) {
  console.log("NOTIFY:", title, "|", body.replace(/\n/g, " | "));
  if (process.argv.includes("--dry")) return;
  try { await fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: W.ntfy_topic, title, message: body, tags: ["ocean"], priority: 5, click }) }); } catch (e) { console.log("ntfy", e.message); }
  const tk = process.env.TELEGRAM_TOKEN, ch = process.env.TELEGRAM_CHAT_ID;
  if (tk && ch) { try { await fetch(`https://api.telegram.org/bot${tk}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: ch, text: title + "\n" + body + "\n" + click }) }); } catch {} }
}

const out = { updated: Date.now(), tf: "1h", markets: {}, sent };
let changed = false;
for (const m of Object.keys(SRC)) {
  try {
    const raw = SRC[m].yahoo ? await yahoo(SRC[m].yahoo) : await binance(SRC[m].binance);
    let L = raw.t.length; while (L && raw.t[L - 1] + HOUR > Date.now()) L--;          // شموع مكتملة فقط
    const D = slice(raw, 0, L), live = L < raw.t.length ? { t: raw.t.at(-1), c: raw.c.at(-1), h: raw.h.at(-1), l: raw.l.at(-1), o: raw.o.at(-1) } : null;
    if (D.c.length < 1000) throw new Error("bars " + D.c.length);
    const cfg = { ...EW.DEF, cost_pct: EW.MARKETS[m].cost_pct }, X = EW.prepare(D, cfg), sigs = EW.scan(X), T = EW.backtest(X, sigs);
    const by = {}; for (const k of Object.keys(EW.NAMES)) by[k] = EW.stats(T.filter(t => t.type === k));
    const st = EW.stats(T), n = D.c.length, s0 = Math.max(0, n - KEEP), i = n - 1;
    const proven = st.n >= 20 && st.pf >= 1.2 && st.avgR > 0.05;
    // آخر الإشارات (داخل نافذة العرض) مع نتيجتها
    const recent = sigs.filter(s => s.i >= s0).slice(-15).map(s => { const f = EW.follow(D, s, cfg.maxBars); return { ...s, ...f, i: s.i - s0, j: f.j - s0, waves: s.waves.map(w => ({ ...w, i: w.i - s0 })) }; });
    const act = recent.filter(s => s.open).at(-1) || null;
    const lastSig = sigs.at(-1), age = lastSig ? Date.now() - (lastSig.t + HOUR) : Infinity;
    out.markets[m] = { name: EW.MARKETS[m].name, src: SRC[m].yahoo || SRC[m].binance, last: D.t[i], price: live ? live.c : D.c[i], live, bars: n,
      days: Math.round((D.t[i] - D.t[0]) / 864e5), trend: X.htf[i], above200: D.c[i] > X.e200[i],
      stats: st, by, proven, recent, active: act,
      pivots: EW.count(X).filter(p => p.i >= s0).map(p => ({ t: p.t, i: p.i - s0, p: p.p, open: !!p.open })),
      D: { t: D.t.slice(s0), o: D.o.slice(s0).map(r7), h: D.h.slice(s0).map(r7), l: D.l.slice(s0).map(r7), c: D.c.slice(s0).map(r7), v: D.v.slice(s0) } };
    if (prev.markets?.[m]?.last !== D.t[i]) changed = true;
    console.log(m, n, "bars", out.markets[m].days, "days | trend", X.htf[i], "| backtest", JSON.stringify(st), "| active", act ? act.type + " " + (act.d > 0 ? "buy" : "sell") : "-");
    // إشعار فوري: فرصة جديدة على آخر شمعة مغلقة (أو تأخر التشغيل حتى 3 ساعات)
    const key = m + "|" + (lastSig && lastSig.t);
    if (lastSig && age < 3 * HOUR && !sent[key]) {
      sent[key] = Date.now(); changed = true; const s = lastSig, r = Math.abs(s.en - s.sl), b = by[s.type];
      await notify(`🌊 ${proven ? "" : "⚠️ "}${s.d > 0 ? "🟢 شراء" : "🔴 بيع"} ${EW.MARKETS[m].name} — ${s.name} (ساعة)`,
        `الدخول: ${fmt(s.en)}\nوقف الخسارة: ${fmt(s.sl)} (${fmt(r)})\n` + s.tps.map((x, k) => `الهدف ${k + 1}: ${fmt(x)} (${(Math.abs(x - s.en) / r).toFixed(1)}R)`).join("\n") +
        `\nقوة الإعداد: ${s.score}/100 — ${s.why.slice(1, 4).join("، ")}` +
        `\nأداء القواعد على ${out.markets[m].days} يوم: ${st.n} صفقة، نجاح ${st.win}%، معامل ربح ${st.pf}` + (b.n ? ` (${s.name}: ${b.n} صفقة، معامل ${b.pf})` : "") +
        (proven ? "" : "\n⚠️ أداء هذا السوق تاريخياً غير مثبت — قلّل الحجم") +
        `\nعند الهدف 1: أغلق الثلث وانقل الوقف للدخول` + (SRC[m].yahoo ? "\n(أسعار العقود الآجلة — طبّق المسافات على سعر وسيطك)" : ""), APP + "#" + m);
    }
  } catch (e) { console.log(m, "ERROR", e.message); out.markets[m] = prev.markets?.[m] ? { ...prev.markets[m], error: e.message } : { name: EW.MARKETS[m].name, error: e.message }; }
}
for (const k in sent) if (Date.now() - sent[k] > 30 * 864e5) delete sent[k];
if (process.argv.includes("--test-notify")) await notify("🌊 بوت إليوت | الإشعارات تعمل ✅", "ستصلك هنا فرص موجات إليوت مع الدخول والوقف والأهداف.", APP);
if (changed || !fs.existsSync(OUT)) { fs.writeFileSync(OUT, JSON.stringify(out)); console.log("wrote", OUT); } else console.log("no new closed candle — not writing");
