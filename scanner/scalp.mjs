// ماسح السكالبينغ الآلي: كل 5 دقائق على GitHub — الذهب والفضة والنفط وبيتكوين على أطر 5 و15 و30 دقيقة.
// يستخدم الاستراتيجيات التي اجتازت (ومعها «الأقرب للنجاح» بتحذير ⚠️ ما لم يكن scalp_near=false)
// أي التي اجتازت بحث الاستراتيجيات (data/strategies.json) لكل سوق وإطار،
// ويرسل إشعار ntfy عند إشارة جديدة على آخر شمعة مغلقة، ويتجاهل الإشارات القديمة إذا تأخر التشغيل.
import fs from "fs";
import { createRequire } from "module";
import { load, SRC, TFMS } from "./mdata.mjs";
const require = createRequire(import.meta.url);
const SE = require("../scalp/engine.js");
const W = JSON.parse(fs.readFileSync("scanner/watchlist.json", "utf8"));
const REP = fs.existsSync("data/strategies.json") ? JSON.parse(fs.readFileSync("data/strategies.json", "utf8")).results : {};
const STATE = ".scalp-state/state.json";
fs.mkdirSync(".scalp-state", { recursive: true });
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {};
const MAX_AGE = { "5m": 12 * 60e3, "15m": 15 * 60e3, "30m": 20 * 60e3 };
const fmt = x => x >= 1000 ? x.toFixed(2) : x >= 10 ? x.toFixed(3) : x.toFixed(4);
async function notify(title, body) { console.log("NOTIFY:", title, "|", body.replace(/\n/g, " | "));
  try { await fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: W.ntfy_topic, title, message: body, tags: ["zap"], priority: 5 }) }); } catch (e) { console.log("ntfy", e.message); }
  const tk = process.env.TELEGRAM_TOKEN, ch = process.env.TELEGRAM_CHAT_ID;
  if (tk && ch) { try { await fetch(`https://api.telegram.org/bot${tk}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: ch, text: title + "\n" + body }) }); } catch {} } }

for (const m of Object.keys(SRC)) for (const tf of ["5m", "15m", "30m"]) {
  const k = m + "|" + tf, rep = REP[k], approved = rep?.approved || [], near = W.scalp_near === false ? [] : SE.nearOf(rep);
  if (!approved.length && !near.length) { console.log(k, "no approved/near strategy — skip"); continue; }
  try {
    const D = await load(m, tf, 3000); if (D.c.length < 600) throw new Error("bars " + D.c.length);
    const i = D.c.length - 1, age = Date.now() - (D.t[i] + TFMS[tf]);
    if (age > MAX_AGE[tf]) { console.log(k, "last candle too old", Math.round(age / 60e3) + "m"); continue; }
    const P = SE.prepare(D, SE.cfgFor(m, SE.DEF, tf));
    for (const s of [...approved, ...near]) {
      const exp = !approved.includes(s);
      const r = rep.strategies[s], c = SE.cfgFor(m, SE.DEF, tf, s);
      c.risk.reward_risk = r.rr; c.risk.atr_sl_mult = r.sl; if (s === "combined") { c.threshold = r.threshold; c.min_agree = r.min_agree; }
      const S = SE.signals(P, c), d = S.sig[i], key = k + "|" + s;
      console.log(key, "sig", d);
      if (!d || state[key] === D.t[i]) continue;
      state[key] = D.t[i];
      const px = D.c[i], sd = P.atr[i] * c.risk.atr_sl_mult, rr = c.risk.reward_risk, o = r.oos;
      await notify(`${exp ? "⚠️ تجريبية · " : "⚡ "}${d > 0 ? "🟢 شراء" : "🔴 بيع"} ${SE.MARKETS[m].name} (${tf}) — ${SE.NAMES[s]}`,
        (exp ? "⚠️ استراتيجية غير مثبتة: ربحت على البيانات غير المرئية لكنها لم تجتز معيار الاعتماد. قلّل حجم الصفقة أو جرّبها ورقياً.\n" : "") +
        `الدخول: ${fmt(px)}\nوقف الخسارة: ${fmt(px - d * sd)}\nالهدف 1: ${fmt(px + d * sd)}\nالهدف 2: ${fmt(px + d * sd * rr)}\nالهدف 3: ${fmt(px + d * sd * (rr + 1))}\n` +
        `المسافات: وقف ${fmt(sd)} · أهداف ${fmt(sd)} / ${fmt(sd * rr)} / ${fmt(sd * (rr + 1))}\n` +
        `أداء الاستراتيجية على بيانات لم ترها: ${o.trades_all} صفقة، معامل ربح ${o.fold1.profit_factor} / ${o.profit_factor} (فترتان)` +
        (SRC[m].yahoo ? "\n(السعر من العقود الآجلة — طبّق المسافات على سعر وسيطك)" : ""));
    }
  } catch (e) { console.log(k, "ERROR", e.message); }
}
fs.writeFileSync(STATE, JSON.stringify(state));
