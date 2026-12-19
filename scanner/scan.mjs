// الماسح الآلي: يعمل على GitHub كل ساعة، يجلب الأسعار، يحسب أصوات المدارس، ويرسل إشعاراً عند الفرصة.
// يكتب أيضاً بيانات الذهب والمؤشرات والنفط في مجلد data ليقرأها تطبيق الآيفون.
import fs from "fs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const E = require("../engine.js");

const W = JSON.parse(fs.readFileSync("scanner/watchlist.json", "utf8"));
const DEF = { threshold: 0.35, min_agree: 4, max_opposing: 1, use_htf_filter: true, htf_factor: 4,
  weights: { classic_trend: 1.5, momentum: 1, mean_reversion: 0.7, smc_ict: 1.5, price_action: 1, ichimoku: 1, volume_flow: 0.8, supertrend: 1.2, dow_theory: 1 },
  risk: { risk_per_trade_pct: 1, atr_sl_mult: 2, reward_risk: 2, breakeven_at_r: 1, max_bars_in_trade: 72, max_daily_loss_pct: 3, max_leverage: 3, fee_pct: 0.05, slippage_pct: 0.02 } };
const STATE_F = "data/state.json";
const state = fs.existsSync(STATE_F) ? JSON.parse(fs.readFileSync(STATE_F, "utf8")) : {};
const UA = { "User-Agent": "Mozilla/5.0 (compatible; signal-scanner/1.0)" };
const TF_MS = { "1h": 3600e3, "1d": 86400e3 };
const r5 = x => +x.toPrecision(7);

async function yahoo(sym, tf) {
  const range = tf === "1h" ? "730d" : "10y";
  for (const host of ["query1", "query2"]) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${tf}&range=${range}`, { headers: UA });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json(), res = j.chart.result[0], q = res.indicators.quote[0], D = { t: [], o: [], h: [], l: [], c: [], v: [] };
      res.timestamp.forEach((ts, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].some(x => x == null)) return;
        D.t.push(ts * 1000); D.o.push(r5(q.open[i])); D.h.push(r5(q.high[i])); D.l.push(r5(q.low[i])); D.c.push(r5(q.close[i])); D.v.push(q.volume[i] || 0); });
      return D;
    } catch (e) { console.log(`yahoo ${host} ${sym} ${tf}: ${e.message}`); }
  }
  throw new Error("yahoo failed " + sym);
}
async function binance(sym, tf, total = 1500) {
  let end = null, rows = [];
  while (rows.length < total) {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=1000` + (end ? `&endTime=${end}` : ""));
    if (!r.ok) throw new Error("binance HTTP " + r.status);
    const d = await r.json(); if (!d.length) break; rows = d.concat(rows); end = d[0][0] - 1; if (d.length < 1000) break;
  }
  const D = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (const k of rows.slice(-total)) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); }
  return D;
}
// نحذف الشمعة غير المكتملة ونُبقي آخر n شمعة
function closed(D, tf, n) { const now = Date.now(); let L = D.t.length;
  while (L && D.t[L - 1] + TF_MS[tf] > now) L--;
  const s = Math.max(0, L - n), o = {}; for (const k in D) o[k] = D[k].slice(s, L); return o; }

async function notify(title, body, tags) {
  console.log("NOTIFY:", title, "|", body);
  if (W.ntfy_topic) { try { await fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: W.ntfy_topic, title, message: body, tags, priority: 4 }) }); } catch (e) { console.log("ntfy", e.message); } }
  const tk = process.env.TELEGRAM_TOKEN, ch = process.env.TELEGRAM_CHAT_ID;
  if (tk && ch) { try { await fetch(`https://api.telegram.org/bot${tk}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: ch, text: title + "\n" + body }) }); } catch (e) { console.log("telegram", e.message); } }
}
const fmt = x => x >= 1000 ? x.toFixed(1) : x >= 1 ? x.toFixed(3) : x.toFixed(5);

const status = { updated: Date.now(), timeframe: W.timeframe, alert_min_agree: W.alert_min_agree, markets: {} };
for (const m of W.markets) {
  try {
    let D;
    if (m.yahoo) {
      const h1 = await yahoo(m.yahoo, "1h"), d1 = await yahoo(m.yahoo, "1d");
      fs.writeFileSync(`data/${m.id}_1h.json`, JSON.stringify(closed(h1, "1h", 3000)));
      fs.writeFileSync(`data/${m.id}_1d.json`, JSON.stringify(closed(d1, "1d", 1500)));
      D = closed(W.timeframe === "1d" ? d1 : h1, W.timeframe, 3000);
    } else D = closed(await binance(m.binance, W.timeframe, 3000), W.timeframe, 3000);
    if (D.c.length < 400) throw new Error("not enough candles: " + D.c.length);

    // ضبط تلقائي ثم الإشارة بالإعداد المعتمد
    const P = E.prepare(D, DEF), o = E.optimize(P, DEF), c = o.approved ? o.best : DEF;
    const S = E.signals(P, c), i = D.c.length - 1, price = D.c[i], atr = P.atr[i];
    const aL = S.agreeL[i], aS = S.agreeS[i], dir = aL >= aS ? 1 : -1, agree = Math.max(aL, aS);
    const votes = {}; for (const k of E.SCHOOLS) votes[k] = +P.votes[k][i].toFixed(2);
    status.markets[m.id] = { name: m.name, t: D.t[i], price, score: +S.score[i].toFixed(3), raw: S.raw[i], fresh: S.sig[i], agreeL: aL, agreeS: aS,
      htf: P.htf[i], approved: !!o.approved, params: o.best ? { threshold: o.best.threshold, min_agree: o.best.min_agree, rr: o.best.risk.reward_risk, sl: o.best.risk.atr_sl_mult } : null,
      oos: o.oos || null, votes };

    const st = state[m.id] || {}, sd = atr * c.risk.atr_sl_mult;
    const rr = c.risk.reward_risk, plan = d => `الدخول: ${fmt(price)}\nوقف الخسارة: ${fmt(price - d * sd)}\nالهدف 1: ${fmt(price + d * sd)}\nالهدف 2: ${fmt(price + d * sd * rr)}\nالهدف 3: ${fmt(price + d * sd * (rr + 1))}`;
    // 1) فرصة دخول كاملة الشروط
    if (S.sig[i] && st.sigT !== D.t[i]) {
      const d = S.sig[i];
      await notify(`${d > 0 ? "🟢 فرصة شراء" : "🔴 فرصة بيع"} — ${m.name}`,
        `${plan(d)}\nتوافق ${S.score[i].toFixed(2)} | ${d > 0 ? aL : aS} مدارس متفقة${o.approved ? "" : "\n⚠️ هذا السوق لم يجتز الاختبار على بيانات جديدة"}`, [d > 0 ? "green_circle" : "red_circle"]);
      st.sigT = D.t[i];
    }
    // 2) توافق عدد كبير من المدارس (حتى لو لم تكتمل باقي الشروط)
    else if (agree >= W.alert_min_agree && !(st.agreeDir === dir && st.agreeOn)) {
      await notify(`📊 ${agree} مدارس تتفق على ${dir > 0 ? "الشراء" : "البيع"} — ${m.name}`,
        `السعر ${fmt(price)} | قوة التوافق ${S.score[i].toFixed(2)}\n${plan(dir)}${o.approved ? "" : "\n⚠️ تنبيه توافق فقط — هذا السوق لم يجتز الاختبار على بيانات جديدة"}`, ["bar_chart"]);
    }
    st.agreeOn = agree >= W.alert_min_agree; st.agreeDir = dir; state[m.id] = st;
    console.log(m.id, "ok", D.c.length, "bars, score", S.score[i].toFixed(2), "agree", aL, aS, "approved", !!o.approved);
  } catch (e) { console.log(m.id, "ERROR", e.message); status.markets[m.id] = { name: m.name, error: e.message }; }
}
fs.writeFileSync("data/status.json", JSON.stringify(status));
fs.writeFileSync(STATE_F, JSON.stringify(state));
if (process.argv.includes("--test-notify")) await notify("🤖 بوت التوافق", "الإشعارات تعمل ✅ — ستصلك الفرص تلقائياً", ["robot"]);
