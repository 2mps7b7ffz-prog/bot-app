// بحث الاستراتيجيات: يختبر كل استراتيجية على كل سوق وإطار ببيانات حقيقية (تحقق متقدّم على فترتين)
// ويكتب النتائج في data/strategies.json — يعتمد عليها التطبيق والماسح الآلي.
import fs from "fs";
import { createRequire } from "module";
import { load } from "./mdata.mjs";
const require = createRequire(import.meta.url);
const SE = require("../scalp/engine.js");
const out = { updated: Date.now(), results: {} };
for (const m of Object.keys(SE.MARKETS)) for (const tf of ["5m", "15m", "30m"]) {
  const k = m + "|" + tf;
  try {
    const D = await load(m, tf, 5000); if (D.c.length < 1000) throw new Error("bars " + D.c.length);
    const P = SE.prepare(D, SE.cfgFor(m, SE.DEF, tf)), R = { bars: D.c.length, days: Math.round((D.t.at(-1) - D.t[0]) / 864e5), strategies: {} };
    for (const s of SE.STRATS) { const o = SE.optimize(P, SE.cfgFor(m, SE.DEF, tf, s));
      R.strategies[s] = o.best ? { approved: o.approved, rr: o.best.risk.reward_risk, sl: o.best.risk.atr_sl_mult, threshold: o.best.threshold, min_agree: o.best.min_agree,
        is: o.inSample, oos: o.oos } : { approved: false }; }
    R.approved = Object.keys(R.strategies).filter(s => R.strategies[s].approved).sort((a, b) => R.strategies[b].oos.expectancy_r - R.strategies[a].oos.expectancy_r);
    out.results[k] = R; console.log(k, R.bars, "bars", R.days, "days → approved:", R.approved.join(", ") || "none");
  } catch (e) { console.log(k, "ERROR", e.message); out.results[k] = { error: e.message }; }
}
fs.writeFileSync("data/strategies.json", JSON.stringify(out));
