"use strict";
{
const $ = id => document.getElementById(id);
const store = { get(k, d) { try { const v = localStorage.getItem("sc_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sc_" + k, JSON.stringify(v)); } catch {} } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d) => { if (!isFinite(x)) return "—"; d ??= x >= 1000 ? 2 : x >= 10 ? 3 : 4; return x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: Math.min(d, 2) }); };
function toast(m, ms = 3500) { const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = "none", ms); }
const MK = Object.keys(SE.MARKETS), TFMS = { "1m": 60e3, "5m": 300e3, "15m": 900e3, "30m": 1800e3 };
let base = store.get("cfg", JSON.parse(JSON.stringify(SE.DEF)));
let paper = store.get("paper", { equity: 10000, pos: null, trades: [], lastT: 0, key: "" });
let cur = store.get("mk", "XAU");
const tf = () => $("tf").value, key = (m = cur) => m + "|" + tf();

// ===== تقرير الاستراتيجيات: من بحث GitHub على بيانات حقيقية، أو من بحث محلي على الهاتف (الأحدث يُعتمد) =====
let ghRep = {}, ghAt = 0, local = store.get("research", {});
fetch("../data/strategies.json?t=" + Math.floor(Date.now() / 600e3)).then(r => r.json()).then(j => { ghRep = j.results || {}; ghAt = j.updated; renderReport(); refresh(true); }).catch(() => {});
function rep(k = key()) { const g = ghRep[k], l = local[k]; if (l && (!g || g.error || l.at > ghAt)) return { ...l, src: "هاتفك" }; return g && !g.error ? { ...g, at: ghAt, src: "GitHub" } : null; }
const approvedOf = (k = key()) => rep(k)?.approved || [];
const nearOf = (k = key()) => $("near")?.checked === false ? [] : SE.nearOf(rep(k));
const autoOf = (k = key()) => [...approvedOf(k), ...nearOf(k)];
const isExp = (s, k = key()) => !approvedOf(k).includes(s) && SE.isNear(rep(k)?.strategies?.[s]);
function cfgOf(m, s) { const k = key(m), c = SE.cfgFor(m, base, tf(), s), r = rep(k)?.strategies?.[s || "combined"];
  if (r && (r.approved || SE.isNear(r))) { c.risk.reward_risk = r.rr; c.risk.atr_sl_mult = r.sl; if (!s || s === "combined") { c.threshold = r.threshold; c.min_agree = r.min_agree; } }
  return c; }

// ===== البيانات: بيتكوين من Binance Spot، والذهب والفضة والنفط من عقود Binance TradFi =====
const SPOT = ["https://data-api.binance.vision", "https://api.binance.com"], FUT = "https://fapi.binance.com";
const CAND = { XAU: ["XAUUSDT"], XAG: ["XAGUSDT"], OIL: ["CLUSDT", "WTIUSDT", "USOILUSDT", "BZUSDT"] };
let futSyms = store.get("futsyms", null);
async function resolveFut() {
  if (futSyms && Date.now() - futSyms.at < 864e5) return futSyms;
  try { const j = await (await fetch(FUT + "/fapi/v1/exchangeInfo")).json(), have = new Set(j.symbols.filter(s => s.status === "TRADING").map(s => s.symbol));
    futSyms = { at: Date.now() }; for (const m in CAND) futSyms[m] = CAND[m].find(s => have.has(s)) || null;
  } catch { futSyms = { at: 0, XAU: "XAUUSDT", XAG: "XAGUSDT", OIL: "CLUSDT" }; }
  store.set("futsyms", futSyms); return futSyms;
}
const toD = rows => { const D = { t: [], o: [], h: [], l: [], c: [], v: [] }; for (const k of rows) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); } return D; };
async function pull(hosts, path, sym, tf, total, lim) {
  let end = null, rows = [];
  while (rows.length < total) { let d, err;
    for (const h of hosts) { try { const r = await fetch(`${h}${path}?symbol=${sym}&interval=${tf}&limit=${lim}` + (end ? `&endTime=${end}` : "")); if (!r.ok) throw new Error(r.status); d = await r.json(); break; } catch (e) { err = e; } }
    if (!d) throw err; if (!d.length) break; rows = d.concat(rows); end = d[0][0] - 1; if (d.length < lim) break; }
  return rows.slice(-total);
}
async function candles(m, tf, total = 1500) {
  let rows, src;
  if (m === "BTC") { rows = await pull(SPOT, "/api/v3/klines", "BTCUSDT", tf, total + 1, 1000); src = "BTC/USDT"; }
  else { const fs = await resolveFut(), s = fs[m];
    try { if (!s) throw new Error("nosym"); rows = await pull([FUT], "/fapi/v1/klines", s, tf, total + 1, 1500); src = s; }
    catch (e) { if (m !== "XAU") throw e; rows = await pull(SPOT, "/api/v3/klines", "PAXGUSDT", tf, total + 1, 1000); src = "PAXG/USDT"; } }
  const live = rows.at(-1);
  return { D: toD(rows.slice(0, -1)), live: +live[4], openT: live[0], src };
}

// ===== التحليل حسب وضع الاستراتيجية =====
// auto: كل الاستراتيجيات المعتمدة لهذا السوق والإطار معاً — الإشارة من أي واحدة منها، والصفقة من آخر إشارة
function analyze(m, D, mode) {
  const P = SE.prepare(D, SE.cfgFor(m, base, tf())), i = D.c.length - 1, comb = SE.signals(P, cfgOf(m, "combined"));
  const list = mode === "auto" ? autoOf(key(m)) : [mode];
  const runs = list.map(s => { const c = cfgOf(m, s); return { s, c, S: SE.signals(P, c) }; });
  const L = D.c.length, sig = new Array(L).fill(0), raw = new Array(L).fill(0), who = new Array(L).fill(null);
  for (let j = 0; j < L; j++) for (const r of runs) { if (!raw[j] && r.S.raw[j]) raw[j] = r.S.raw[j]; if (!sig[j] && r.S.sig[j]) { sig[j] = r.S.sig[j]; who[j] = r; } }
  const act = runs.find(r => r.S.raw[i]) || runs[0];
  return { P, i, comb, runs, sig, raw, who, act, mode, price: D.c[i], atr: P.atr[i], htf: P.htf[i], ses: P.sesOk[i], vol: P.volOk[i],
    fresh: sig[i], firing: runs.filter(r => r.S.sig[i]) };
}

// ===== الصفقة: آخر إشارة مع الدخول والوقف والأهداف الثلاثة وحالتها =====
function tradeOf(P, sig, c, j, s) {
  const D = P.D, d = sig[j], en = D.c[j], sd = P.atr[j] * c.risk.atr_sl_mult, rr = c.risk.reward_risk;
  return { d, j, s, t: D.t[j], en, sd, sl: en - d * sd, tps: [en + d * sd, en + d * sd * rr, en + d * sd * (rr + 1)], rs: [1, rr, rr + 1], max: c.risk.max_bars_in_trade };
}
function lastTrade(A) {
  const D = A.P.D, L = D.c.length - 1; let j = -1;
  for (let i = L; i >= Math.max(0, L - 400); i--) if (A.sig[i]) { j = i; break; }
  if (j < 0) return null;
  const r = A.who[j], T = tradeOf(A.P, A.sig, r.c, j, r.s); let sl = T.sl, hit = 0, st = "open", bars = 0;
  for (let i = j + 1; i <= L; i++) { bars++;
    if (T.d > 0 ? D.l[i] <= sl : D.h[i] >= sl) { st = hit ? "be" : "sl"; break; }
    while (hit < 3 && (T.d > 0 ? D.h[i] >= T.tps[hit] : D.l[i] <= T.tps[hit])) { hit++; if (hit === 1) sl = T.en; }
    if (hit === 3) { st = "done"; break; } if (bars >= T.max) { st = "time"; break; } }
  T.hit = hit; T.st = st; T.sl2 = sl; T.age = L - j; return T;
}
const planText = (T, name) => `${T.d > 0 ? "🟢 شراء" : "🔴 بيع"} ${name} (${tf()}) — ${SE.NAMES[T.s]}\nالدخول: ${fmt(T.en)}\nوقف الخسارة: ${fmt(T.sl)} (${fmt(T.sd)})\n` +
  T.tps.map((x, k) => `الهدف ${k + 1}: ${fmt(x)} (${+T.rs[k].toFixed(2)}R)`).join("\n");
function renderTrade(T, name, live) {
  const el = $("trade");
  if (!T) { el.innerHTML = `<h2>الصفقة</h2><p class="note">لا توجد إشارة في آخر 400 شمعة${last?.A.mode === "auto" && !last.A.runs.length ? " — ولا توجد استراتيجية معتمدة لهذا السوق والإطار" : ""}. سيظهر هنا تفصيل الصفقة فور ظهور إشارة.</p>`; return; }
  const ST = { open: ["مفتوحة", "buy"], done: ["✅ تحققت الأهداف الثلاثة", "buy"], be: [`أُغلقت على الدخول بعد الهدف ${T.hit}`, "wait"], sl: ["❌ ضُرب وقف الخسارة", "sell"], time: ["انتهت مدتها", "wait"] }[T.st];
  const when = new Date(T.t).toLocaleString("ar", { weekday: "short", hour: "2-digit", minute: "2-digit" }), dist = x => fmt(Math.abs(x - T.en));
  const row = (lbl, px, sub, ok, cls) => `<div class="tp"><span>${ok ? "✓ " : ""}${lbl}</span><b class="${cls || ""}">${fmt(px)}</b><em>${sub}</em></div>`;
  el.innerHTML = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0;flex:1" class="${T.d > 0 ? "buy" : "sell"}">${T.d > 0 ? "صفقة شراء" : "صفقة بيع"} — ${esc(name)}</h2><span class="pill ${ST[1]}">${ST[0]}</span></div>
    <p class="note" style="margin:4px 0 8px">${SE.NAMES[T.s]} · ${when} · قبل ${T.age} شمعة${T.st === "open" && isFinite(live) ? ` · الآن ${((live - T.en) * T.d / T.sd).toFixed(2)}R` : ""}</p>
    ${row("الدخول", T.en, "")}${row("وقف الخسارة", T.sl, "−" + dist(T.sl), T.st === "sl", "sell")}
    ${T.tps.map((x, k) => row(`الهدف ${k + 1}`, x, `+${dist(x)} · ${+T.rs[k].toFixed(2)}R`, T.hit > k, "buy")).join("")}
    <p class="note">عند الهدف 1 خذ جزءاً من الربح وانقل الوقف إلى سعر الدخول. ${T.hit ? `الوقف الآن: ${fmt(T.sl2)}.` : ""}</p>
    <button class="ghost" id="tcopy" style="width:100%">نسخ الصفقة</button>`;
  $("tcopy").onclick = async () => { try { await navigator.clipboard.writeText(planText(T, name)); toast("تم نسخ الصفقة"); } catch { toast("تعذّر النسخ"); } };
}

// ===== التنبيهات =====
async function notify(title, body) {
  toast(title + " — " + body.replace(/\n/g, " | "), 8000);
  try { if ("Notification" in window && Notification.permission === "granted") { const r = await navigator.serviceWorker?.ready; r ? r.showNotification(title, { body, icon: "icon-180.png" }) : new Notification(title, { body }); } } catch {}
  try { navigator.vibrate?.(200); } catch {}
}
function alertCheck(m, A) {
  for (const r of A.firing) { const k = `al:${m}:${tf()}:${r.s}:${A.P.D.t[A.i]}`; if (store.get(k)) continue; store.set(k, 1);
    const T = tradeOf(A.P, r.S.sig, r.c, A.i, r.s);
    const ex = isExp(r.s, key(m));
    notify(`${ex ? "⚠️ تجريبية · " : "⚡ "}${T.d > 0 ? "🟢 شراء" : "🔴 بيع"} ${SE.MARKETS[m].name} (${tf()}) — ${SE.NAMES[r.s]}`, `${ex ? "غير مثبتة — قلّل الحجم أو جرّبها ورقياً\n" : ""}دخول ${fmt(T.en)} | وقف ${fmt(T.sl)}\nالأهداف: ${T.tps.map(x => fmt(x)).join(" / ")}`); }
}

// ===== شاشة الإشارة =====
let last = null, busy = false;
async function refresh(silent) {
  if (busy) return; busy = true; $("status").innerHTML = '<span class="spin"></span>';
  try { const m = cur, R = await candles(m, tf(), 1500), A = analyze(m, R.D, $("strat").value); last = { R, A, m };
    render(); alertCheck(m, A); paperStep(R, A);
    $("status").textContent = new Date().toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch (e) { $("status").textContent = "⚠️ لا اتصال"; console.error(e);
    if (!silent) toast(cur === "BTC" ? "تعذّر جلب الأسعار من Binance (قد تحتاج VPN)." : "تعذّر جلب عقود Binance للسلع. قد تكون محجوبة في بلدك — جرّب VPN."); }
  busy = false;
}
function render() {
  if (!last) return; const { R, A, m } = last, i = A.i, a = A.act, raw = A.raw[i];
  const v = raw > 0 ? ["شراء", "buy"] : raw < 0 ? ["بيع", "sell"] : ["انتظار", "wait"], sc = A.comb.score[i];
  $("price").textContent = `${SE.MARKETS[m].name} · ${R.src} · ${fmt(R.live)}`;
  $("verdict").textContent = v[0]; $("verdict").className = "verdict " + v[1];
  const nm = A.mode === "auto" ? (A.runs.length ? `${approvedOf(key(m)).length} معتمدة + ${A.runs.length - approvedOf(key(m)).length} تجريبية` : "لا توجد استراتيجية معتمدة أو قريبة") : SE.NAMES[A.mode];
  $("sub").textContent = !A.ses ? "خارج جلسة السيولة (لندن/نيويورك 7:00–20:00 UTC) — لا صفقات" : !A.vol ? "التقلب غير مناسب الآن (هادئ جداً أو عنيف جداً)" :
    raw ? `${A.fresh ? "⚡ إشارة جديدة الآن" : "الإشارة قائمة"} — ${SE.NAMES[(A.runs.find(r => r.S.raw[i]) || a).s]}${isExp((A.runs.find(r => r.S.raw[i]) || a).s, key(m)) ? " ⚠️ تجريبية غير مثبتة" : ""}` :
    A.mode === "auto" && !A.runs.length ? "لا توجد استراتيجية معتمدة أو قريبة من النجاح على هذا السوق والإطار — جرّب إطاراً آخر" : `لا توجد إشارة (${nm})`;
  $("needle").style.left = (50 - 50 * sc) + "%";
  const c = a?.c || cfgOf(m), sd = A.atr * c.risk.atr_sl_mult;
  $("plan").innerHTML = [["توافق المدارس", sc.toFixed(2)], ["اتجاه الإطار الأعلى", A.htf > 0 ? "صاعد" : A.htf < 0 ? "هابط" : "محايد"], ["مسافة الوقف", fmt(sd)]]
    .map(([x, y]) => `<div><b>${esc(y)}</b><span>${x}</span></div>`).join("");
  tick(); renderTrade(A.runs.length ? lastTrade(A) : null, SE.MARKETS[m].name, R.live);
  $("votes").innerHTML = SE.SCHOOLS.map(s => { const x = A.P.votes[s][i], col = x > 0 ? "var(--buy)" : "var(--sell)", ok = approvedOf().includes(s), nr = nearOf().includes(s);
    return `<div class="vote"><span>${ok ? "✓ " : nr ? "⚠️ " : ""}${SE.NAMES[s]}</span><div class="bar"><i style="background:${col};${x >= 0 ? "right:50%" : "left:50%"};width:${Math.abs(x) * 50}%"></i></div><em>${x > 0 ? "+" : ""}${x.toFixed(2)}</em></div>`; }).join("");
  const r = rep(); $("opt-note").textContent = !r ? "لم يُبحث هذا السوق والإطار بعد — اضغط «ابحث عن أفضل استراتيجية» في تبويب الاستراتيجيات." :
    (r.approved.length ? `المعتمدة هنا (${r.src}): ${r.approved.map(s => SE.NAMES[s]).join("، ")}.` : `بحث ${r.src}: لم تجتز أي استراتيجية الاختبار على ${SE.MARKETS[m].name} ${tf()}.`) +
    (nearOf().length ? ` ⚠️ تجريبية (الأقرب للنجاح، غير مثبتة): ${nearOf().map(s => SE.NAMES[s]).join("، ")}.` : "");
}
function tick() { if (!last) return; const ms = TFMS[tf()], left = Math.max(0, last.R.openT + ms - Date.now()), s = Math.ceil(left / 1000);
  $("info").innerHTML = [["إغلاق الشمعة بعد", `<span class="cd">${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</span>`],
    ["الجلسة", last.A.ses ? "مفتوحة" : "مغلقة"], ["صفقات اليوم (ورقي)", todayCount()]].map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("");
  if (left <= 0 && !busy) refresh(true); }
const todayCount = () => { const d = Math.floor(Date.now() / 864e5); return paper.trades.filter(t => Math.floor(t.t0 / 864e5) === d).length + (paper.pos ? 1 : 0); };

// ===== السكالبينغ الورقي =====
function paperStep(R, A) {
  if (!$("autopaper").checked) return; const D = R.D, k = key() + "|" + A.mode, L = D.c.length - 1;
  if (paper.key !== k) { if (paper.pos) return; paper.key = k; paper.lastT = D.t[L]; store.set("paper", paper); renderPaper(); return; }
  for (let i = 1; i <= L; i++) { if (D.t[i] <= paper.lastT) continue; const p = paper.pos;
    if (p) { const d = p.dir;
      if (!p.be && ((d > 0 && D.h[i] >= p.tp1) || (d < 0 && D.l[i] <= p.tp1))) { p.sl = p.entry; p.be = true; }
      let x = null, why;
      if (d > 0 ? D.l[i] <= p.sl : D.h[i] >= p.sl) { x = p.sl; why = p.be ? "تعادل" : "وقف"; } else if (d > 0 ? D.h[i] >= p.tp : D.l[i] <= p.tp) { x = p.tp; why = "هدف"; }
      else if (++p.bars >= p.max) { x = D.c[i]; why = "وقت"; }
      if (x !== null) { const pnl = d * (x - p.entry) * p.qty - p.cost / 100 * p.qty * p.entry; paper.equity += pnl;
        paper.trades.unshift({ ...p, exit: x, pnl, why, t1: D.t[i] }); paper.pos = null;
        notify(`${pnl > 0 ? "✅" : "❌"} إغلاق ${SE.MARKETS[p.m].name} (${why})`, `${fmt(pnl, 2)}$ | الرصيد ${fmt(paper.equity, 2)}$`); } }
    const r = (A.who[i]?.c || cfgOf(cur)).risk, today = Math.floor(D.t[i] / 864e5), td = paper.trades.filter(t => Math.floor(t.t0 / 864e5) === today);
    let streak = 0; for (const t of td) { if (t.pnl > 0) break; streak++; }
    const dayPnl = td.reduce((s, t) => s + t.pnl, 0), blocked = td.length >= r.max_trades_day || streak >= r.max_consec_losses || dayPnl <= -paper.equity * r.max_daily_loss_pct / 100;
    if (!paper.pos && A.sig[i] && i === L && !blocked) { const d = A.sig[i], en = R.live, sd = A.atr * r.atr_sl_mult, qty = Math.min(paper.equity * r.risk_per_trade_pct / 100 / sd, paper.equity * r.max_leverage / en);
      paper.pos = { m: cur, s: A.who[i].s, dir: d, entry: en, sl: en - d * sd, tp1: en + d * sd, tp: en + d * sd * r.reward_risk, qty, risk: sd, be: false, bars: 0, max: r.max_bars_in_trade, cost: r.cost_pct, t0: D.t[i] }; } }
  paper.lastT = D.t[L]; store.set("paper", paper); renderPaper();
}
function renderPaper() {
  const T = paper.trades, w = T.filter(t => t.pnl > 0).length;
  $("pstats").innerHTML = [["الرصيد", fmt(paper.equity, 2) + "$"], ["الصفقات", T.length], ["نسبة الربح", T.length ? Math.round(100 * w / T.length) + "%" : "—"]].map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("");
  const p = paper.pos; $("ppos").innerHTML = p ? `<p style="margin:12px 0 0"><b class="${p.dir > 0 ? "buy" : "sell"}">${p.dir > 0 ? "شراء" : "بيع"} ${SE.MARKETS[p.m].name}</b> · ${SE.NAMES[p.s] || ""} · دخول ${fmt(p.entry)} · وقف ${fmt(p.sl)} · هدف ${fmt(p.tp)}` +
    (last && last.m === p.m ? ` · الآن <b>${fmt(p.dir * (last.R.live - p.entry) * p.qty, 2)}$</b>` : "") + "</p>" :
    `<p class="note">${$("autopaper").checked ? "لا توجد صفقة مفتوحة — البوت ينتظر إشارة." : "فعّل الخيار ليبدأ السكالبينغ الورقي على السوق والاستراتيجية المعروضة."}</p>`;
  $("plog").innerHTML = T.length ? "<table><tr><th>السوق</th><th>الاتجاه</th><th>دخول</th><th>خروج</th><th>الربح</th></tr>" + T.slice(0, 60).map(t =>
    `<tr><td>${SE.MARKETS[t.m].name}</td><td class="${t.dir > 0 ? "buy" : "sell"}">${t.dir > 0 ? "شراء" : "بيع"}</td><td>${fmt(t.entry)}</td><td>${fmt(t.exit)} <small>${t.why}</small></td><td class="${t.pnl > 0 ? "buy" : "sell"}">${fmt(t.pnl, 2)}</td></tr>`).join("") + "</table>" : '<p class="note">لا توجد صفقات بعد.</p>';
}

// ===== تقرير الاستراتيجيات والبحث =====
function renderReport() {
  const r = rep(), el = $("report"); if (!el) return;
  if (!r) { el.innerHTML = `<h2>تقرير الاستراتيجيات — ${SE.MARKETS[cur].name} ${tf()}</h2><p class="note">لا يوجد بحث لهذا السوق والإطار بعد. اضغط «ابحث عن أفضل استراتيجية».</p>`; return; }
  const rows = SE.STRATS.map(s => ({ s, x: r.strategies[s] || {} })).sort((a, b) => (b.x.approved - a.x.approved) || ((b.x.oos?.expectancy_r ?? -9) - (a.x.oos?.expectancy_r ?? -9)));
  el.innerHTML = `<h2>تقرير الاستراتيجيات — ${SE.MARKETS[cur].name} ${tf()}</h2>
    <p class="note" style="margin-top:-6px">${r.bars} شمعة (${r.days} يوم) · المصدر: ${r.src} · ${new Date(r.at).toLocaleString("ar")}. النتائج على بيانات لم ترها الاستراتيجية (فترتان)، بعد السبريد.</p>
    <div class="scroll"><table><tr><th>الاستراتيجية</th><th>صفقات</th><th>ربح%</th><th>معامل</th><th>R</th></tr>${rows.map(({ s, x }) => !x.oos ? `<tr><td>${SE.NAMES[s]}</td><td colspan="4" class="note">صفقات غير كافية</td></tr>` :
      `<tr><td>${x.approved ? "✅ " : SE.isNear(x) ? "⚠️ " : ""}${SE.NAMES[s]}</td><td>${x.oos.trades_all}</td><td>${x.oos.win_rate}</td><td class="${x.oos.profit_factor > 1 ? "buy" : "sell"}">${isFinite(x.oos.profit_factor) ? x.oos.profit_factor : "∞"}</td><td>${x.oos.expectancy_r}</td></tr>`).join("")}</table></div>
    <p class="note">✅ = اجتازت الاختبار على الفترتين، ويستخدمها البوت تلقائياً ويرسل إشعاراتها. ⚠️ = الأقرب للنجاح: ربحت على الفترتين بهامش أصغر من معيار الاعتماد — تُرسل إشعاراتها مع تحذير «تجريبية» (يمكن إيقافها من الإعدادات). الباقي معروض للشفافية فقط.</p>`;
}
async function research() {
  const b = $("resbtn"), t = b.textContent; b.disabled = true; b.innerHTML = '<span class="spin"></span> جلب البيانات…';
  try { const m = cur, R = await candles(m, tf(), 3000), P = SE.prepare(R.D, SE.cfgFor(m, base, tf())), out = { at: Date.now(), bars: R.D.c.length, days: Math.round((R.D.t.at(-1) - R.D.t[0]) / 864e5), strategies: {} };
    for (const s of SE.STRATS) { b.innerHTML = `<span class="spin"></span> ${SE.NAMES[s]}`; await new Promise(r => setTimeout(r, 0));
      const o = SE.optimize(P, SE.cfgFor(m, base, tf(), s));
      out.strategies[s] = o.best ? { approved: o.approved, rr: o.best.risk.reward_risk, sl: o.best.risk.atr_sl_mult, threshold: o.best.threshold, min_agree: o.best.min_agree, is: o.inSample, oos: o.oos } : { approved: false }; }
    out.approved = SE.STRATS.filter(s => out.strategies[s].approved).sort((a, c) => out.strategies[c].oos.expectancy_r - out.strategies[a].oos.expectancy_r);
    local[key(m)] = out; store.set("research", local); renderReport();
    toast(out.approved.length ? `اجتازت ${out.approved.length} استراتيجية الاختبار` : "لم تجتز أي استراتيجية الاختبار على هذا السوق والإطار");
  } catch { toast("تعذّر جلب البيانات."); }
  b.disabled = false; b.textContent = t; refresh(true);
}

// ===== الإعدادات =====
const FE = [["threshold", "أقل قوة توافق (0-1)", 0.05], ["min_agree", "أقل عدد مدارس متفقة", 1], ["max_opposing", "أقصى مدارس معارضة", 1]];
const FR = [["risk_per_trade_pct", "المخاطرة لكل صفقة %", 0.1], ["atr_sl_mult", "الوقف × ATR", 0.1], ["reward_risk", "العائد : المخاطرة", 0.1],
  ["max_trades_day", "أقصى صفقات في اليوم", 1], ["max_consec_losses", "توقف بعد خسائر متتالية", 1], ["max_daily_loss_pct", "حد الخسارة اليومي %", 0.5]];
const field = (id, l, s, v) => `<div class="field"><label for="${id}">${l}</label><input type="number" id="${id}" step="${s}" value="${v}" inputmode="decimal"></div>`;
function renderSettings() { const c = SE.cfgFor(cur, base, tf()); $("f-engine").innerHTML = FE.map(([k, l, s]) => field("c-" + k, l, s, base[k])).join("");
  $("f-weights").innerHTML = SE.SCHOOLS.map(k => field("w-" + k, SE.NAMES[k], 0.1, c.weights[k])).join("");
  $("f-risk").innerHTML = FR.map(([k, l, s]) => field("r-" + k, l, s, base.risk[k])).join(""); }
function saveSettings() { FE.forEach(([k]) => base[k] = +$("c-" + k).value); base.weights = {}; SE.SCHOOLS.forEach(k => base.weights[k] = Math.max(0, +$("w-" + k).value)); base.customWeights = true;
  FR.forEach(([k]) => base.risk[k] = +$("r-" + k).value); store.set("cfg", base); toast("تم الحفظ. أعد البحث عن الاستراتيجيات لتطبيق الإعدادات."); refresh(true); }

// ===== مراقبة الأسواق الأربعة =====
async function watchAll() { if (!$("watch").checked || document.hidden) return;
  for (const m of MK) { if (m === cur || !autoOf(key(m)).length) continue; try { const R = await candles(m, tf(), 600); alertCheck(m, analyze(m, R.D, "auto")); } catch {} } }

// ===== التنقل =====
const TABS = [["signal", "الإشارة", "M13 2L4 14h7l-1 8 9-12h-7z"], ["test", "الاستراتيجيات", "M4 20V10M10 20V4M16 20v-7M22 20H2"],
  ["paper", "محفظتي", "M3 7h18v13H3zM3 7l3-4h12l3 4M16 13h2"], ["set", "الإعدادات", "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4"]];
$("nav").innerHTML = TABS.map(([id, l, d]) => `<button data-v="${id}" class="${id === "signal" ? "on" : ""}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>${l}</button>`).join("");
$("nav").onclick = e => { const b = e.target.closest("button"); if (!b) return; document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + b.dataset.v)); if (b.dataset.v === "paper") renderPaper(); if (b.dataset.v === "test") renderReport(); if (b.dataset.v === "set") renderSettings(); scrollTo(0, 0); };
const drawChips = () => $("mk").innerHTML = MK.map(m => `<button data-m="${m}" class="${m === cur ? "on" : ""}">${SE.MARKETS[m].name}</button>`).join("");
drawChips();
$("strat").innerHTML = `<option value="auto">تلقائي: المعتمدة + الأقرب للنجاح ⚠️</option>` + SE.STRATS.map(s => `<option value="${s}">${SE.NAMES[s]}</option>`).join("");
$("mk").onclick = e => { const b = e.target.closest("button"); if (!b) return; cur = b.dataset.m; store.set("mk", cur); drawChips(); last = null; renderReport(); refresh(); };
const ui = store.get("ui", {}); if (ui.tf) $("tf").value = ui.tf; if (ui.strat) $("strat").value = ui.strat; $("autopaper").checked = !!ui.autopaper; $("watch").checked = ui.watch !== false; if ($("near")) $("near").checked = ui.near !== false;
const saveUi = () => store.set("ui", { tf: tf(), strat: $("strat").value, autopaper: $("autopaper").checked, watch: $("watch").checked, near: $("near")?.checked !== false });
$("tf").onchange = () => { saveUi(); renderReport(); refresh(); }; $("strat").onchange = () => { saveUi(); refresh(); }; $("watch").onchange = saveUi; $("near").onchange = () => { saveUi(); refresh(true); };
$("autopaper").onchange = () => { saveUi(); if ($("autopaper").checked) paper.key = ""; refresh(true); renderPaper(); };
$("refresh").onclick = () => refresh(); $("resbtn").onclick = research;
$("save").onclick = saveSettings; $("reset").onclick = () => { base = JSON.parse(JSON.stringify(SE.DEF)); store.set("cfg", base); renderSettings(); toast("تمت الاستعادة"); refresh(true); };
$("preset").onclick = () => { if ($("preset").dataset.c) { paper = { equity: 10000, pos: null, trades: [], lastT: 0, key: "" }; store.set("paper", paper); renderPaper(); delete $("preset").dataset.c; $("preset").textContent = "تصفير المحفظة"; }
  else { $("preset").dataset.c = 1; $("preset").textContent = "اضغط مرة أخرى للتأكيد"; } };
$("notif").onclick = async () => { try { const p = await Notification.requestPermission(); toast(p === "granted" ? "تم تفعيل التنبيهات" : "لم يُسمح بالتنبيهات"); }
  catch { toast("التنبيهات تعمل بعد إضافة التطبيق للشاشة الرئيسية. ولإشعارات دائمة استخدم ntfy."); } };
fetch("../scanner/watchlist.json").then(r => r.json()).then(w => $("topic").textContent = w.ntfy_topic).catch(() => {});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
renderSettings(); renderPaper(); renderReport(); refresh();
setInterval(() => { if (!document.hidden) refresh(true); }, 15000);
setInterval(tick, 1000);
setTimeout(watchAll, 6000); setInterval(watchAll, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(true); });
}
