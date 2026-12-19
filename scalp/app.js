"use strict";
{
const $ = id => document.getElementById(id);
const store = { get(k, d) { try { const v = localStorage.getItem("sc_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sc_" + k, JSON.stringify(v)); } catch {} } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d) => { if (!isFinite(x)) return "—"; d ??= x >= 1000 ? 2 : x >= 10 ? 3 : 4; return x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: Math.min(d, 2) }); };
function toast(m, ms = 3500) { const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = "none", ms); }
const MK = Object.keys(SE.MARKETS), TFMS = { "1m": 60e3, "5m": 300e3, "15m": 900e3 };
let base = store.get("cfg", JSON.parse(JSON.stringify(SE.DEF)));
let opt = store.get("opt", {}), paper = store.get("paper", { equity: 10000, pos: null, trades: [], lastT: 0, key: "" });
let cur = store.get("mk", "XAU");
const key = (m = cur) => m + "|" + $("tf").value;
function cfgOf(m) { const c = SE.cfgFor(m, base), p = opt[key(m)];
  if (p && p.approved) { c.threshold = p.threshold; c.min_agree = p.min_agree; c.risk.reward_risk = p.rr; c.risk.atr_sl_mult = p.sl; } return c; }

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
// يرجع الشموع المغلقة + السعر اللحظي من الشمعة الجارية
async function candles(m, tf, total = 1500) {
  let rows, src;
  if (m === "BTC") { rows = await pull(SPOT, "/api/v3/klines", "BTCUSDT", tf, total + 1, 1000); src = "BTC/USDT"; }
  else { const fs = await resolveFut(), s = fs[m];
    try { if (!s) throw new Error("nosym"); rows = await pull([FUT], "/fapi/v1/klines", s, tf, total + 1, 1500); src = s; }
    catch (e) { if (m !== "XAU") throw e; rows = await pull(SPOT, "/api/v3/klines", "PAXGUSDT", tf, total + 1, 1000); src = "PAXG/USDT"; } }
  const live = rows.at(-1), D = toD(rows.slice(0, -1));
  return { D, live: +live[4], openT: live[0], src };
}
function analyze(D, c) { const P = SE.prepare(D, c), S = SE.signals(P, c), i = D.c.length - 1;
  return { P, S, i, price: D.c[i], score: S.score[i], raw: S.raw[i], fresh: S.sig[i], atr: P.atr[i], htf: P.htf[i], aL: S.agreeL[i], aS: S.agreeS[i], ses: P.sesOk[i], vol: P.volOk[i] }; }

// ===== التنبيهات =====
async function notify(title, body) {
  toast(title + " — " + body, 7000);
  try { if ("Notification" in window && Notification.permission === "granted") { const r = await navigator.serviceWorker?.ready; r ? r.showNotification(title, { body, icon: "icon-180.png" }) : new Notification(title, { body }); } } catch {}
  try { navigator.vibrate?.(200); } catch {}
}
function alertCheck(m, D, A, c) {
  if (!A.fresh) return; const k = `al:${m}:${$("tf").value}:${D.t[A.i]}`; if (store.get(k)) return; store.set(k, 1);
  const d = A.fresh, sd = A.atr * c.risk.atr_sl_mult;
  notify(`⚡ ${d > 0 ? "🟢 شراء" : "🔴 بيع"} ${SE.MARKETS[m].name} (${$("tf").value})`,
    `دخول ${fmt(A.price)} | وقف ${fmt(A.price - d * sd)} (${fmt(sd)}) | هدف ${fmt(A.price + d * sd * c.risk.reward_risk)}`);
}

// ===== شاشة الإشارة =====
let last = null, busy = false;
async function refresh(silent) {
  if (busy) return; busy = true; $("status").innerHTML = '<span class="spin"></span>';
  try { const m = cur, c = cfgOf(m), R = await candles(m, $("tf").value, 1500), A = analyze(R.D, c); last = { R, A, c, m };
    render(); alertCheck(m, R.D, A, c); paperStep(R, A, c);
    $("status").textContent = new Date().toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch (e) { $("status").textContent = "⚠️ لا اتصال";
    if (!silent) toast(cur === "BTC" ? "تعذّر جلب الأسعار من Binance (قد تحتاج VPN)." : "تعذّر جلب عقود Binance للسلع. قد تكون محجوبة في بلدك — جرّب VPN."); }
  busy = false;
}
function render() {
  if (!last) return; const { R, A, c, m } = last, d = A.raw || (A.score >= 0 ? 1 : -1), sd = A.atr * c.risk.atr_sl_mult;
  const v = A.raw > 0 ? ["شراء", "buy"] : A.raw < 0 ? ["بيع", "sell"] : ["انتظار", "wait"];
  $("price").textContent = `${SE.MARKETS[m].name} · ${R.src} · ${fmt(R.live)}`;
  $("verdict").textContent = v[0]; $("verdict").className = "verdict " + v[1];
  $("sub").textContent = !A.ses ? "خارج جلسة السيولة (لندن/نيويورك 7:00–20:00 UTC) — لا صفقات" : !A.vol ? "التقلب غير مناسب الآن (هادئ جداً أو عنيف جداً)" :
    A.raw ? (A.fresh ? "⚡ إشارة جديدة على آخر شمعة مغلقة — ادخل الآن" : "التوافق قائم لكن الإشارة بدأت قبل شمعة أو أكثر") :
    `لا يوجد توافق كافٍ (${A.aL} تشتري، ${A.aS} تبيع، المطلوب ${c.min_agree})`;
  $("needle").style.left = (50 - 50 * A.score) + "%";
  $("plan").innerHTML = (A.raw ? [["الدخول", fmt(A.price)], ["الوقف", fmt(A.price - d * sd)], ["الهدف", fmt(A.price + d * sd * c.risk.reward_risk)]]
    : [["قوة التوافق", A.score.toFixed(2)], ["اتجاه الإطار الأعلى", A.htf > 0 ? "صاعد" : A.htf < 0 ? "هابط" : "محايد"], ["مسافة الوقف", fmt(sd)]])
    .map(([a, b]) => `<div><b>${esc(b)}</b><span>${a}</span></div>`).join("");
  tick();
  $("votes").innerHTML = SE.SCHOOLS.map(s => { const x = A.P.votes[s][A.i], col = x > 0 ? "var(--buy)" : "var(--sell)";
    return `<div class="vote" style="${c.weights[s] > 0 ? "" : "opacity:.4"}"><span>${SE.NAMES[s]}</span><div class="bar"><i style="background:${col};${x >= 0 ? "right:50%" : "left:50%"};width:${Math.abs(x) * 50}%"></i></div><em>${x > 0 ? "+" : ""}${x.toFixed(2)}</em></div>`; }).join("");
  const p = opt[key(m)];
  $("opt-note").textContent = !p ? "لم يُضبط هذا السوق على هذا الإطار بعد — اضغط «ضبط تلقائي» في تبويب الاختبار." :
    p.approved ? `يستخدم إعداداً مضبوطاً (${new Date(p.at).toLocaleDateString("ar")}): توافق ${p.threshold}، ${p.min_agree} مدارس، هدف ${p.rr}R، وقف ${p.sl}×ATR.` :
    "⛔ الضبط التلقائي لم يجد إعداداً مربحاً بعد السبريد على هذا السوق والإطار — الأفضل عدم السكالبينغ عليه الآن.";
}
function tick() { if (!last) return; const ms = TFMS[$("tf").value], left = Math.max(0, last.R.openT + ms - Date.now()), s = Math.ceil(left / 1000);
  $("info").innerHTML = [["إغلاق الشمعة بعد", `<span class="cd">${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</span>`],
    ["الجلسة", last.A.ses ? "مفتوحة" : "مغلقة"], ["صفقات اليوم (ورقي)", todayCount()]].map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("");
  if (left <= 0 && !busy) refresh(true); }
const todayCount = () => { const d = Math.floor(Date.now() / 864e5); return paper.trades.filter(t => Math.floor(t.t0 / 864e5) === d).length + (paper.pos ? 1 : 0); };

// ===== السكالبينغ الورقي =====
function paperStep(R, A, c) {
  if (!$("autopaper").checked) return; const D = R.D, k = key(); const r = c.risk, sig = A.S.sig, L = D.c.length - 1;
  if (paper.key !== k) { if (paper.pos) return; paper.key = k; paper.lastT = D.t[L]; store.set("paper", paper); renderPaper(); return; }
  for (let i = 1; i <= L; i++) { if (D.t[i] <= paper.lastT) continue; const p = paper.pos;
    if (p) { const d = p.dir;
      if (!p.be && ((d > 0 && D.h[i] >= p.entry + p.risk * r.breakeven_at_r) || (d < 0 && D.l[i] <= p.entry - p.risk * r.breakeven_at_r))) { p.sl = p.entry; p.be = true; }
      let x = null, why;
      if (d > 0 ? D.l[i] <= p.sl : D.h[i] >= p.sl) { x = p.sl; why = p.be ? "تعادل" : "وقف"; } else if (d > 0 ? D.h[i] >= p.tp : D.l[i] <= p.tp) { x = p.tp; why = "هدف"; }
      else if (++p.bars >= r.max_bars_in_trade) { x = D.c[i]; why = "وقت"; }
      if (x !== null) { const pnl = d * (x - p.entry) * p.qty - r.cost_pct / 100 * p.qty * p.entry; paper.equity += pnl;
        paper.trades.unshift({ ...p, exit: x, pnl, why, t1: D.t[i] }); paper.pos = null;
        notify(`${pnl > 0 ? "✅" : "❌"} إغلاق ${SE.MARKETS[p.m].name} (${why})`, `${fmt(pnl, 2)}$ | الرصيد ${fmt(paper.equity, 2)}$`); } }
    const today = Math.floor(D.t[i] / 864e5), td = paper.trades.filter(t => Math.floor(t.t0 / 864e5) === today);
    let streak = 0; for (const t of td) { if (t.pnl > 0) break; streak++; }
    const dayPnl = td.reduce((s, t) => s + t.pnl, 0), blocked = td.length >= r.max_trades_day || streak >= r.max_consec_losses || dayPnl <= -paper.equity * r.max_daily_loss_pct / 100;
    if (!paper.pos && sig[i] && i === L && !blocked) { const d = sig[i], en = R.live, sd = A.atr * r.atr_sl_mult, qty = Math.min(paper.equity * r.risk_per_trade_pct / 100 / sd, paper.equity * r.max_leverage / en);
      paper.pos = { m: cur, dir: d, entry: en, sl: en - d * sd, tp: en + d * sd * r.reward_risk, qty, risk: sd, be: false, bars: 0, t0: D.t[i] }; } }
  paper.lastT = D.t[L]; store.set("paper", paper); renderPaper();
}
function renderPaper() {
  const T = paper.trades, w = T.filter(t => t.pnl > 0).length;
  $("pstats").innerHTML = [["الرصيد", fmt(paper.equity, 2) + "$"], ["الصفقات", T.length], ["نسبة الربح", T.length ? Math.round(100 * w / T.length) + "%" : "—"]].map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("");
  const p = paper.pos; $("ppos").innerHTML = p ? `<p style="margin:12px 0 0"><b class="${p.dir > 0 ? "buy" : "sell"}">${p.dir > 0 ? "شراء" : "بيع"} ${SE.MARKETS[p.m].name}</b> · دخول ${fmt(p.entry)} · وقف ${fmt(p.sl)} · هدف ${fmt(p.tp)}` +
    (last && last.m === p.m ? ` · الآن <b>${fmt(p.dir * (last.R.live - p.entry) * p.qty, 2)}$</b>` : "") + "</p>" :
    `<p class="note">${$("autopaper").checked ? "لا توجد صفقة مفتوحة — البوت ينتظر إشارة." : "فعّل الخيار ليبدأ السكالبينغ الورقي على السوق المعروض."}</p>`;
  $("plog").innerHTML = T.length ? "<table><tr><th>السوق</th><th>الاتجاه</th><th>دخول</th><th>خروج</th><th>الربح</th></tr>" + T.slice(0, 60).map(t =>
    `<tr><td>${SE.MARKETS[t.m].name}</td><td class="${t.dir > 0 ? "buy" : "sell"}">${t.dir > 0 ? "شراء" : "بيع"}</td><td>${fmt(t.entry)}</td><td>${fmt(t.exit)} <small>${t.why}</small></td><td class="${t.pnl > 0 ? "buy" : "sell"}">${fmt(t.pnl, 2)}</td></tr>`).join("") + "</table>" : '<p class="note">لا توجد صفقات بعد.</p>';
}

// ===== الاختبار =====
function tiles(m) { return `<div class="kv">${[["الصفقات", m.trades], ["نسبة الربح", m.win_rate + "%"], ["معامل الربح", isFinite(m.profit_factor) ? m.profit_factor : "∞"],
  ["العائد", m.return_pct + "%"], ["أقصى تراجع", m.max_dd_pct + "%"], ["متوسط R", m.expectancy_r]].map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("")}</div>`; }
function equitySvg(curve) { const W = $("btout").clientWidth - 34 || 320, H = 150, ys = curve.map(p => p.eq), lo = Math.min(...ys), hi = Math.max(...ys);
  const pts = ys.map((y, i) => `${(i / (ys.length - 1) * W).toFixed(1)},${(H - 8 - (y - lo) / (hi - lo || 1) * (H - 16)).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" height="${H}" style="direction:ltr"><polyline points="${pts}" fill="none" stroke="${ys.at(-1) >= ys[0] ? "var(--buy)" : "var(--sell)"}" stroke-width="2"/></svg>`; }
async function runTest(doOpt) {
  const b = doOpt ? $("optbtn") : $("btbtn"), t = b.textContent; b.disabled = true; b.innerHTML = '<span class="spin"></span> جلب 3000 شمعة…';
  try { const m = cur, R = await candles(m, $("tf").value, 3000), k = key(m); b.innerHTML = '<span class="spin"></span> حساب…'; await new Promise(r => setTimeout(r, 30));
    const span = `${R.D.c.length} شمعة (${Math.round((R.D.t.at(-1) - R.D.t[0]) / 864e5)} يوم)`;
    if (doOpt) { const c0 = SE.cfgFor(m, base), P = SE.prepare(R.D, c0), o = SE.optimize(P, c0);
      if (!o.best) { opt[k] = { approved: false, at: Date.now() }; $("btout").innerHTML = `<div class="card"><h2>⛔ لا يوجد إعداد مربح</h2><p class="note">على ${span}، لم ينجح أي إعداد بعد حساب السبريد. لا تسكالب ${SE.MARKETS[m].name} على ${$("tf").value} الآن.</p></div>`; }
      else { const B = o.best; opt[k] = { approved: o.approved, threshold: B.threshold, min_agree: B.min_agree, rr: B.risk.reward_risk, sl: B.risk.atr_sl_mult, at: Date.now() };
        $("btout").innerHTML = `<div class="card"><h2>${o.approved ? "✅ إعداد معتمد" : "⛔ فشل على البيانات الجديدة"}</h2><p class="note">${span} · توافق ${B.threshold} · ${B.min_agree} مدارس · هدف ${B.risk.reward_risk}R · وقف ${B.risk.atr_sl_mult}×ATR</p>
          <h2 style="margin-top:14px">تدريب (70%)</h2>${tiles(o.inSample)}<h2 style="margin-top:14px">بيانات لم يرها (30%)</h2>${tiles(o.oos)}</div>`; }
      store.set("opt", opt); }
    else { const c = cfgOf(m), P = SE.prepare(R.D, c), X = SE.backtest(P, c), mm = SE.metrics(X);
      $("btout").innerHTML = `<div class="card"><h2>${SE.MARKETS[m].name} · ${$("tf").value} · ${span}</h2>${tiles(mm)}${X.curve.length ? equitySvg(X.curve) : ""}</div>`; }
  } catch { toast("تعذّر جلب البيانات."); }
  b.disabled = false; b.textContent = t; refresh(true);
}

// ===== الإعدادات =====
const FE = [["threshold", "أقل قوة توافق (0-1)", 0.05], ["min_agree", "أقل عدد مدارس متفقة", 1], ["max_opposing", "أقصى مدارس معارضة", 1]];
const FR = [["risk_per_trade_pct", "المخاطرة لكل صفقة %", 0.1], ["atr_sl_mult", "الوقف × ATR", 0.1], ["reward_risk", "العائد : المخاطرة", 0.1], ["breakeven_at_r", "نقل الوقف للدخول عند (R)", 0.1],
  ["max_bars_in_trade", "أقصى شموع للصفقة", 1], ["max_trades_day", "أقصى صفقات في اليوم", 1], ["max_consec_losses", "توقف بعد خسائر متتالية", 1], ["max_daily_loss_pct", "حد الخسارة اليومي %", 0.5]];
const field = (id, l, s, v) => `<div class="field"><label for="${id}">${l}</label><input type="number" id="${id}" step="${s}" value="${v}" inputmode="decimal"></div>`;
function renderSettings() { $("f-engine").innerHTML = FE.map(([k, l, s]) => field("c-" + k, l, s, base[k])).join("");
  $("f-weights").innerHTML = SE.SCHOOLS.map(k => field("w-" + k, SE.NAMES[k], 0.1, base.weights[k])).join("");
  $("f-risk").innerHTML = FR.map(([k, l, s]) => field("r-" + k, l, s, base.risk[k])).join(""); }
function saveSettings() { FE.forEach(([k]) => base[k] = +$("c-" + k).value); SE.SCHOOLS.forEach(k => base.weights[k] = Math.max(0, +$("w-" + k).value));
  FR.forEach(([k]) => base.risk[k] = +$("r-" + k).value); store.set("cfg", base); opt = {}; store.set("opt", opt); toast("تم الحفظ. أعد الضبط التلقائي."); refresh(true); }

// ===== مراقبة الأسواق الأربعة =====
async function watchAll() { if (!$("watch").checked || document.hidden) return;
  for (const m of MK) { if (m === cur) continue; try { const c = cfgOf(m), R = await candles(m, $("tf").value, 600); alertCheck(m, R.D, analyze(R.D, c), c); } catch {} } }

// ===== التنقل =====
const TABS = [["signal", "الإشارة", "M13 2L4 14h7l-1 8 9-12h-7z"], ["test", "الاختبار", "M4 20V10M10 20V4M16 20v-7M22 20H2"],
  ["paper", "محفظتي", "M3 7h18v13H3zM3 7l3-4h12l3 4M16 13h2"], ["set", "الإعدادات", "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4"]];
$("nav").innerHTML = TABS.map(([id, l, d]) => `<button data-v="${id}" class="${id === "signal" ? "on" : ""}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>${l}</button>`).join("");
$("nav").onclick = e => { const b = e.target.closest("button"); if (!b) return; document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + b.dataset.v)); if (b.dataset.v === "paper") renderPaper(); scrollTo(0, 0); };
const drawChips = () => $("mk").innerHTML = MK.map(m => `<button data-m="${m}" class="${m === cur ? "on" : ""}">${SE.MARKETS[m].name}</button>`).join("");
drawChips();
$("mk").onclick = e => { const b = e.target.closest("button"); if (!b) return; cur = b.dataset.m; store.set("mk", cur); drawChips(); last = null; refresh(); };
const ui = store.get("ui", {}); if (ui.tf) $("tf").value = ui.tf; $("autopaper").checked = !!ui.autopaper; $("watch").checked = ui.watch !== false;
const saveUi = () => store.set("ui", { tf: $("tf").value, autopaper: $("autopaper").checked, watch: $("watch").checked });
$("tf").onchange = () => { saveUi(); refresh(); }; $("watch").onchange = saveUi;
$("autopaper").onchange = () => { saveUi(); if ($("autopaper").checked) paper.key = ""; refresh(true); renderPaper(); };
$("refresh").onclick = () => refresh(); $("btbtn").onclick = () => runTest(false); $("optbtn").onclick = () => runTest(true);
$("save").onclick = saveSettings; $("reset").onclick = () => { base = JSON.parse(JSON.stringify(SE.DEF)); renderSettings(); saveSettings(); };
$("preset").onclick = () => { if ($("preset").dataset.c) { paper = { equity: 10000, pos: null, trades: [], lastT: 0, key: "" }; store.set("paper", paper); renderPaper(); delete $("preset").dataset.c; $("preset").textContent = "تصفير المحفظة"; }
  else { $("preset").dataset.c = 1; $("preset").textContent = "اضغط مرة أخرى للتأكيد"; } };
$("notif").onclick = async () => { try { const p = await Notification.requestPermission(); toast(p === "granted" ? "تم تفعيل التنبيهات" : "لم يُسمح بالتنبيهات"); }
  catch { toast("التنبيهات تعمل بعد إضافة التطبيق للشاشة الرئيسية. ولإشعارات دائمة استخدم ntfy."); } };
fetch("../scanner/watchlist.json").then(r => r.json()).then(w => $("topic").textContent = w.ntfy_topic).catch(() => {});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
renderSettings(); renderPaper(); refresh();
setInterval(() => { if (!document.hidden) refresh(true); }, 15000);   // تحديث كل 15 ثانية
setInterval(tick, 1000);
setTimeout(watchAll, 6000); setInterval(watchAll, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(true); });
}
