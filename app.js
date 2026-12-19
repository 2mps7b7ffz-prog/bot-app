"use strict";
{
const $ = id => document.getElementById(id);
// أسواق "gh": يجلبها الماسح الآلي على GitHub كل ساعة (الذهب والمؤشرات والنفط). الباقي من Binance مباشرة.
const GH = { XAUUSD: "الذهب XAU/USD", US30: "داو جونز US30", NAS100: "ناسداك NAS100", WTI: "النفط WTI" };
const SYMS = [...Object.keys(GH), "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT", "ADAUSDT", "AVAXUSDT", "LINKUSDT"];
const SYMNAME = s => GH[s] || s.replace("USDT", "/USDT");
const DEF = { threshold: 0.35, min_agree: 4, max_opposing: 1, use_htf_filter: true, htf_factor: 4,
  weights: { classic_trend: 1.5, momentum: 1, mean_reversion: 0.7, smc_ict: 1.5, price_action: 1, ichimoku: 1, volume_flow: 0.8, supertrend: 1.2, dow_theory: 1 },
  risk: { risk_per_trade_pct: 1, atr_sl_mult: 2, reward_risk: 2, breakeven_at_r: 1, max_bars_in_trade: 72, max_daily_loss_pct: 3, max_leverage: 3, fee_pct: 0.05, slippage_pct: 0.02 } };
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let cfg = store.get("cfg", JSON.parse(JSON.stringify(DEF)));
let opt = store.get("opt", {});           // نتائج الضبط التلقائي لكل زوج/إطار
let paper = store.get("paper", { equity: 10000, pos: null, trades: [], lastT: 0, key: "" });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (x, d) => { if (!isFinite(x)) return "—"; d ??= x >= 1000 ? 1 : x >= 1 ? 3 : 5; return x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: Math.min(d, 2) }); };
const key = () => $("sym").value + "|" + $("tf").value;
function toast(m, ms = 3000) { const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = "none", ms); }

// ===== البيانات من Binance (بدون مفاتيح) =====
const HOSTS = ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com"];
// بيانات الذهب والمؤشرات والنفط من ملفات الماسح على نفس الموقع. 4h تُبنى من 1h، و15m غير متاحة
async function ghKlines(sym, tf, total) {
  const src = tf === "1d" ? "1d" : "1h", r = await fetch(`data/${sym}_${src}.json?t=${Math.floor(Date.now() / 300000)}`);
  if (!r.ok) throw new Error("nodata");
  let D = await r.json();
  if (tf === "4h") { const G = { t: [], o: [], h: [], l: [], c: [], v: [] }; let g = null;
    D.t.forEach((t, i) => { const b = Math.floor(t / 144e5);
      if (b !== g) { g = b; G.t.push(b * 144e5); G.o.push(D.o[i]); G.h.push(D.h[i]); G.l.push(D.l[i]); G.c.push(D.c[i]); G.v.push(D.v[i]); }
      else { const k = G.t.length - 1; G.h[k] = Math.max(G.h[k], D.h[i]); G.l[k] = Math.min(G.l[k], D.l[i]); G.c[k] = D.c[i]; G.v[k] += D.v[i]; } });
    if (G.t.length && G.t.at(-1) + 144e5 > Date.now()) for (const k in G) G[k].pop();
    D = G; }
  const s = Math.max(0, D.t.length - total), o = {}; for (const k in D) o[k] = D[k].slice(s); return o;
}
async function klines(sym, tf, total = 1500) {
  if (GH[sym]) return ghKlines(sym, tf === "15m" ? "1h" : tf, total);
  let end = null, rows = [];
  while (rows.length < total) {
    const q = `/api/v3/klines?symbol=${sym}&interval=${tf}&limit=1000` + (end ? `&endTime=${end}` : "");
    let data, err;
    for (const h of HOSTS) { try { const r = await fetch(h + q); if (!r.ok) throw new Error(r.status); data = await r.json(); break; } catch (e) { err = e; } }
    if (!data) throw err || new Error("network");
    if (!data.length) break;
    rows = data.concat(rows); end = data[0][0] - 1; if (data.length < 1000) break;
  }
  rows = rows.slice(-total, -1); // نحذف الشمعة غير المكتملة
  const D = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (const k of rows) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); }
  return D;
}
function effCfg(k) { const c = JSON.parse(JSON.stringify(cfg)), p = opt[k];
  if (p && p.approved) { c.threshold = p.threshold; c.min_agree = p.min_agree; c.risk.reward_risk = p.rr; c.risk.atr_sl_mult = p.sl; } return c; }
function analyze(D, c) { const P = E.prepare(D, c), S = E.signals(P, c), i = D.c.length - 1;
  return { P, S, i, price: D.c[i], score: S.score[i], raw: S.raw[i], fresh: S.sig[i], atr: P.atr[i], htf: P.htf[i], aL: S.agreeL[i], aS: S.agreeS[i] }; }


// ===== الصفقة: آخر إشارة مع الدخول والوقف والأهداف الثلاثة وحالتها =====
// الهدف 1 = 1R (خذ جزءاً وانقل الوقف للدخول)، الهدف 2 = الهدف الرئيسي، الهدف 3 = هدف ممتد
function tradeOf(P, S, c, j) {
  const D = P.D, d = S.sig[j], en = D.c[j], sd = P.atr[j] * c.risk.atr_sl_mult, rr = c.risk.reward_risk;
  return { d, j, t: D.t[j], en, sd, sl: en - d * sd, tps: [en + d * sd, en + d * sd * rr, en + d * sd * (rr + 1)], rs: [1, rr, rr + 1] };
}
function lastTrade(P, S, c) {
  const D = P.D, L = D.c.length - 1; let j = -1;
  for (let i = L; i >= Math.max(0, L - 400); i--) if (S.sig[i]) { j = i; break; }
  if (j < 0) return null;
  const T = tradeOf(P, S, c, j); let sl = T.sl, hit = 0, st = "open", bars = 0;
  for (let i = j + 1; i <= L; i++) { bars++;
    if (T.d > 0 ? D.l[i] <= sl : D.h[i] >= sl) { st = hit ? "be" : "sl"; break; }
    while (hit < 3 && (T.d > 0 ? D.h[i] >= T.tps[hit] : D.l[i] <= T.tps[hit])) { hit++; if (hit === 1) sl = T.en; }
    if (hit === 3) { st = "done"; break; }
    if (bars >= c.risk.max_bars_in_trade) { st = "time"; break; } }
  T.hit = hit; T.st = st; T.sl2 = sl; T.age = L - j; return T;
}
const planText = (T, name) => `${T.d > 0 ? "🟢 شراء" : "🔴 بيع"} ${name}\nالدخول: ${fmt(T.en)}\nوقف الخسارة: ${fmt(T.sl)} (${fmt(T.sd)})\n` +
  T.tps.map((x, k) => `الهدف ${k + 1}: ${fmt(x)} (${+T.rs[k].toFixed(2)}R)`).join("\n");
function renderTrade(T, name, live) {
  const el = document.getElementById("trade"); if (!el) return;
  if (!T) { el.innerHTML = `<h2>الصفقة</h2><p class="note">لا توجد إشارة دخول في آخر 400 شمعة على هذا الإطار. سيظهر هنا تفصيل الصفقة فور ظهور إشارة.</p>`; return; }
  const ST = { open: ["مفتوحة", "buy"], done: ["✅ تحققت الأهداف الثلاثة", "buy"], be: [`أُغلقت على الدخول بعد الهدف ${T.hit}`, "wait"], sl: ["❌ ضُرب وقف الخسارة", "sell"], time: ["انتهت مدتها", "wait"] }[T.st];
  const when = new Date(T.t).toLocaleString("ar", { weekday: "short", hour: "2-digit", minute: "2-digit" }), dist = x => fmt(Math.abs(x - T.en));
  const row = (lbl, px, sub, ok, cls) => `<div class="tp"><span>${ok ? "✓ " : ""}${lbl}</span><b class="${cls || ""}">${fmt(px)}</b><em>${sub}</em></div>`;
  el.innerHTML = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0;flex:1" class="${T.d > 0 ? "buy" : "sell"}">${T.d > 0 ? "صفقة شراء" : "صفقة بيع"} — ${esc(name)}</h2><span class="pill ${ST[1]}">${ST[0]}</span></div>
    <p class="note" style="margin:4px 0 8px">الإشارة: ${when} · قبل ${T.age} شمعة${T.st === "open" && isFinite(live) ? ` · الربح الحالي ${((live - T.en) * T.d / T.sd).toFixed(2)}R` : ""}</p>
    ${row("الدخول", T.en, "")}
    ${row("وقف الخسارة", T.sl, "−" + dist(T.sl), T.st === "sl", "sell")}
    ${T.tps.map((x, k) => row(`الهدف ${k + 1}`, x, `+${dist(x)} · ${+T.rs[k].toFixed(2)}R`, T.hit > k, "buy")).join("")}
    <p class="note">عند الهدف 1 خذ جزءاً من الربح وانقل الوقف إلى سعر الدخول. ${T.hit ? `الوقف الآن: ${fmt(T.sl2)}.` : ""}</p>
    <button class="ghost" id="tcopy" style="width:100%">نسخ الصفقة</button>`;
  document.getElementById("tcopy").onclick = async () => { try { await navigator.clipboard.writeText(planText(T, name)); toast("تم نسخ الصفقة"); } catch { toast("تعذّر النسخ"); } };
}

// ===== التنبيهات =====
async function notify(title, body) {
  toast(title + " — " + body, 6000);
  try { if ("Notification" in window && Notification.permission === "granted") { const r = await navigator.serviceWorker?.ready; r ? r.showNotification(title, { body, icon: "icon-180.png" }) : new Notification(title, { body }); } } catch {}
  const tg = store.get("tg", {}); if (tg.token && tg.chat) {
    try { await fetch(`https://api.telegram.org/bot${encodeURIComponent(tg.token)}/sendMessage?chat_id=${encodeURIComponent(tg.chat)}&text=${encodeURIComponent(title + "\n" + body)}`, { mode: "no-cors" }); } catch {} }
}

// تنبيه عند فرصة كاملة الشروط، أو عند توافق عدد كبير من المدارس (مرة واحدة لكل شمعة واتجاه)
function alertCheck(sym, D, A, c) {
  const n = store.get("alertN", 5), t = D.t[A.i], sd = A.atr * c.risk.atr_sl_mult, rr = c.risk.reward_risk;
  const plan = d => `الدخول ${fmt(A.price)} | الوقف ${fmt(A.price - d * sd)}\nالأهداف: ${fmt(A.price + d * sd)} / ${fmt(A.price + d * sd * rr)} / ${fmt(A.price + d * sd * (rr + 1))}`;
  if (A.fresh) { const k = `al:${sym}:${t}:s`; if (!store.get(k)) { store.set(k, 1);
    notify(`${A.fresh > 0 ? "🟢 فرصة شراء" : "🔴 فرصة بيع"} — ${SYMNAME(sym)}`, plan(A.fresh)); } return; }
  const ag = Math.max(A.aL, A.aS), d = A.aL >= A.aS ? 1 : -1;
  if (ag >= n) { const k = `al:${sym}:${t}:${d}`; if (!store.get(k)) { store.set(k, 1);
    notify(`📊 ${ag} مدارس تتفق على ${d > 0 ? "الشراء" : "البيع"} — ${SYMNAME(sym)}`, `قوة التوافق ${A.score.toFixed(2)} | ${plan(d)}`); } }
}
// مراقبة كل الأسواق في الخلفية والتطبيق مفتوح (كل 5 دقائق)
async function watchAll() {
  for (const s of SYMS) { if (s === $("sym").value) continue;
    try { const c = effCfg(s + "|" + $("tf").value), D = await klines(s, $("tf").value, 1000); alertCheck(s, D, analyze(D, c), c); } catch {} }
}

// ===== شاشة الإشارة =====
let lastA = null, busy = false;
async function refresh(silent) {
  if (busy) return; busy = true; $("status").innerHTML = '<span class="spin"></span>';
  try {
    const k = key(), c = effCfg(k), D = await klines($("sym").value, $("tf").value, 1500), A = analyze(D, c); lastA = A;
    renderSignal(A, c, D);
    paperStep(D, A, c);
    alertCheck($("sym").value, D, A, c);
    $("status").textContent = new Date().toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" });
  } catch (e) { $("status").textContent = "⚠️ لا اتصال"; if (!silent) toast(GH[$("sym").value] ? "بيانات هذا السوق لم تجهز بعد — الماسح الآلي يحدّثها كل ساعة." : "تعذّر جلب الأسعار من Binance. تحقق من الإنترنت (قد تحتاج VPN في بعض الدول)."); }
  busy = false;
}
function renderSignal(A, c) {
  const v = A.raw > 0 ? ["شراء", "buy"] : A.raw < 0 ? ["بيع", "sell"] : ["انتظار", "wait"];
  const tl = new Date(A.P.D.t[A.i]).toLocaleString("ar", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  $("price").textContent = `${SYMNAME($("sym").value)} · ${fmt(A.price)}` + (GH[$("sym").value] ? ` · شمعة ${tl}` : "");
  $("verdict").textContent = v[0]; $("verdict").className = "verdict " + v[1];
  $("sub").textContent = A.raw ? (A.fresh ? "إشارة جديدة على آخر شمعة مغلقة" : "التوافق ما زال قائماً — راقب الدخول") :
    `لا يوجد توافق كافٍ (${A.aL} مدارس تشتري، ${A.aS} تبيع، المطلوب ${c.min_agree})`;
  $("needle").style.left = (50 - 50 * A.score) + "%";
  const d = A.raw || (A.score >= 0 ? 1 : -1), sd = A.atr * c.risk.atr_sl_mult;
  const plan = A.raw ? [["الدخول", fmt(A.price)], ["وقف الخسارة", fmt(A.price - d * sd)], ["الهدف", fmt(A.price + d * sd * c.risk.reward_risk)]]
    : [["قوة التوافق", A.score.toFixed(2)], ["الإطار الأعلى", A.htf > 0 ? "صاعد" : A.htf < 0 ? "هابط" : "محايد"], ["التقلب ATR", fmt(A.atr)]];
  $("plan").innerHTML = plan.map(([a, b]) => `<div><b>${esc(b)}</b><span>${a}</span></div>`).join("");
  renderTrade(lastTrade(A.P, A.S, c), SYMNAME($("sym").value), A.price);
  $("votes").innerHTML = E.SCHOOLS.map(s => { const x = A.P.votes[s][A.i], w = c.weights[s] > 0, col = x > 0 ? "var(--buy)" : "var(--sell)";
    return `<div class="vote" style="${w ? "" : "opacity:.4"}"><span>${E.NAMES[s]}</span><div class="bar"><i style="background:${col};${x >= 0 ? "right:50%" : "left:50%"};width:${Math.abs(x) * 50}%"></i></div><em>${x > 0 ? "+" : ""}${x.toFixed(2)}</em></div>`; }).join("");
  const p = opt[key()];
  $("opt-note").textContent = !p ? "لم يُضبط هذا الزوج بعد — اضغط «ضبط تلقائي» في تبويب الاختبار ليختار البوت أفضل إعداد." :
    p.approved ? `يستخدم إعداداً مضبوطاً تلقائياً (${new Date(p.at).toLocaleDateString("ar")}): توافق ${p.threshold}، ${p.min_agree} مدارس، هدف ${p.rr}R.` :
    "⛔ الضبط التلقائي لم يجد إعداداً مربحاً بثبات لهذا الزوج — يُنصح بعدم التداول عليه الآن.";
}

// ===== التداول الورقي =====
function paperStep(D, A, c) {
  if (!$("autopaper").checked) return;
  const k = key(); if (paper.key !== k) { if (paper.pos) return; paper.key = k; paper.lastT = D.t.at(-1); store.set("paper", paper); return; }
  const r = c.risk, sig = A.S.sig;
  for (let i = 1; i < D.c.length; i++) { if (D.t[i] <= paper.lastT) continue;
    const p = paper.pos;
    if (p) { const d = p.dir;
      if (!p.be && ((d > 0 && D.h[i] >= p.entry + p.risk) || (d < 0 && D.l[i] <= p.entry - p.risk))) { p.sl = p.entry; p.be = true; }
      let x = null, why;
      if (d > 0 ? D.l[i] <= p.sl : D.h[i] >= p.sl) { x = p.sl; why = p.be ? "تعادل" : "وقف"; }
      else if (d > 0 ? D.h[i] >= p.tp : D.l[i] <= p.tp) { x = p.tp; why = "هدف"; }
      else if (++p.bars >= r.max_bars_in_trade) { x = D.c[i]; why = "وقت"; }
      if (x !== null) { const pnl = d * (x - p.entry) * p.qty - r.fee_pct / 100 * p.qty * (x + p.entry);
        paper.equity += pnl; paper.trades.unshift({ ...p, exit: x, pnl, why, t1: D.t[i] }); paper.pos = null;
        notify(`${pnl > 0 ? "✅" : "❌"} إغلاق ${SYMNAME(p.sym)} (${why})`, `الربح ${fmt(pnl, 2)}$ | الرصيد ${fmt(paper.equity, 2)}$`); } }
    if (!paper.pos && sig[i - 1] && i < D.c.length) { const d = sig[i - 1], en = D.o[i], sd = A.P.atr[i - 1] * r.atr_sl_mult,
      qty = Math.min(paper.equity * r.risk_per_trade_pct / 100 / sd, paper.equity * r.max_leverage / en);
      paper.pos = { sym: $("sym").value, dir: d, entry: en, sl: en - d * sd, tp: en + d * sd * r.reward_risk, qty, risk: sd, be: false, bars: 0, t0: D.t[i] };
      notify(`${d > 0 ? "🟢 فتح شراء" : "🔴 فتح بيع"} ${SYMNAME(paper.pos.sym)}`, `دخول ${fmt(en)} | وقف ${fmt(paper.pos.sl)} | هدف ${fmt(paper.pos.tp)}`); }
  }
  // إشارة على آخر شمعة مغلقة → دخول بسعرها الحالي
  const L = D.c.length - 1;
  if (!paper.pos && sig[L] && D.t[L] > paper.lastT) { const d = sig[L], en = D.c[L], sd = A.atr * r.atr_sl_mult,
    qty = Math.min(paper.equity * r.risk_per_trade_pct / 100 / sd, paper.equity * r.max_leverage / en);
    paper.pos = { sym: $("sym").value, dir: d, entry: en, sl: en - d * sd, tp: en + d * sd * r.reward_risk, qty, risk: sd, be: false, bars: 0, t0: D.t[L] }; }
  paper.lastT = D.t[L]; store.set("paper", paper); renderPaper();
}
function renderPaper() {
  const T = paper.trades, w = T.filter(t => t.pnl > 0).length;
  $("pstats").innerHTML = [["الرصيد", fmt(paper.equity, 2) + "$"], ["الصفقات", T.length], ["نسبة النجاح", T.length ? Math.round(100 * w / T.length) + "%" : "—"]]
    .map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("");
  const p = paper.pos, cur = lastA && p && p.sym === $("sym").value ? lastA.price : null;
  $("ppos").innerHTML = p ? `<p style="margin:12px 0 0"><b class="${p.dir > 0 ? "buy" : "sell"}">${p.dir > 0 ? "شراء" : "بيع"} ${SYMNAME(p.sym)}</b> · دخول ${fmt(p.entry)} · وقف ${fmt(p.sl)} · هدف ${fmt(p.tp)}` +
    (cur ? ` · الربح الحالي <b>${fmt(p.dir * (cur - p.entry) * p.qty, 2)}$</b>` : "") + `</p>` :
    `<p class="note">${$("autopaper").checked ? "لا توجد صفقة مفتوحة — البوت ينتظر توافقاً." : "فعّل الخيار أعلاه ليبدأ البوت التداول الورقي."}</p>`;
  $("plog").innerHTML = T.length ? `<table><tr><th>الزوج</th><th>الاتجاه</th><th>دخول</th><th>خروج</th><th>الربح</th></tr>` +
    T.slice(0, 50).map(t => `<tr><td>${SYMNAME(t.sym)}</td><td class="${t.dir > 0 ? "buy" : "sell"}">${t.dir > 0 ? "شراء" : "بيع"}</td><td>${fmt(t.entry)}</td><td>${fmt(t.exit)} <small>${t.why}</small></td><td class="${t.pnl > 0 ? "buy" : "sell"}">${fmt(t.pnl, 2)}</td></tr>`).join("") + "</table>"
    : '<p class="note">لا توجد صفقات بعد.</p>';
}

// ===== الماسح =====
async function scan() {
  const b = $("scanbtn"); b.disabled = true; const out = [];
  for (const s of SYMS) { b.innerHTML = `<span class="spin"></span> ${SYMNAME(s)}`;
    try { const D = await klines(s, $("tf").value, 1000), A = analyze(D, effCfg(s + "|" + $("tf").value)); out.push({ s, A }); } catch { out.push({ s, A: null }); }
    out.sort((a, b) => Math.abs(b.A?.score ?? 0) - Math.abs(a.A?.score ?? 0));
    $("scanlist").innerHTML = out.map(({ s, A }) => { if (!A) return `<div class="scan"><b>${SYMNAME(s)}</b><span class="note">تعذّر</span></div>`;
      const v = A.raw > 0 ? ["شراء", "buy"] : A.raw < 0 ? ["بيع", "sell"] : ["انتظار", "wait"];
      return `<div class="scan" data-s="${s}"><b>${SYMNAME(s)}</b><span class="note">${A.score >= 0 ? "+" : ""}${A.score.toFixed(2)}</span><span class="pill ${v[1]}">${v[0]}${A.fresh ? " •جديد" : ""}</span></div>`; }).join(""); }
  b.disabled = false; b.textContent = "فحص الكل";
}

// ===== الاختبار والضبط =====
function equitySvg(curve) { const W = $("btout").clientWidth - 34 || 320, H = 160, ys = curve.map(p => p.eq), lo = Math.min(...ys), hi = Math.max(...ys);
  const pts = ys.map((y, i) => `${(i / (ys.length - 1) * W).toFixed(1)},${(H - 8 - (y - lo) / (hi - lo || 1) * (H - 16)).toFixed(1)}`).join(" ");
  const col = ys.at(-1) >= ys[0] ? "var(--buy)" : "var(--sell)";
  return `<svg viewBox="0 0 ${W} ${H}" height="${H}" style="direction:ltr"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2"/></svg>`; }
function tiles(m) { return `<div class="kv">${[["الصفقات", m.trades], ["نسبة النجاح", m.win_rate + "%"], ["معامل الربح", isFinite(m.profit_factor) ? m.profit_factor : "∞"],
  ["العائد", m.return_pct + "%"], ["أقصى تراجع", m.max_dd_pct + "%"], ["متوسط R", m.expectancy_r]].map(([a, b]) => `<div><b>${b}</b><span>${a}</span></div>`).join("")}</div>`; }
async function runTest(doOpt) {
  const b = doOpt ? $("optbtn") : $("btbtn"), t = b.textContent; b.disabled = true; b.innerHTML = '<span class="spin"></span> جلب 3000 شمعة…';
  try { const D = await klines($("sym").value, $("tf").value, 3000), k = key();
    b.innerHTML = '<span class="spin"></span> حساب…'; await new Promise(r => setTimeout(r, 30));
    if (doOpt) { const P = E.prepare(D, cfg), o = E.optimize(P, cfg);
      if (!o.best) { opt[k] = { approved: false, at: Date.now() }; $("btout").innerHTML = `<div class="card"><h2>⛔ لا يوجد إعداد مربح</h2><p class="note">لم يحقق أي إعداد شروط الثبات على بيانات التدريب. لا تتداول هذا الزوج على هذا الإطار الآن.</p></div>`; }
      else { const B = o.best; opt[k] = { approved: o.approved, threshold: B.threshold, min_agree: B.min_agree, rr: B.risk.reward_risk, sl: B.risk.atr_sl_mult, at: Date.now() };
        $("btout").innerHTML = `<div class="card"><h2>${o.approved ? "✅ إعداد معتمد" : "⛔ فشل على البيانات الجديدة"}</h2>
          <p class="note">توافق ${B.threshold} · ${B.min_agree} مدارس · هدف ${B.risk.reward_risk}R · وقف ${B.risk.atr_sl_mult}×ATR</p>
          <h2 style="margin-top:14px">داخل العينة (تدريب 70%)</h2>${tiles(o.inSample)}<h2 style="margin-top:14px">خارج العينة (بيانات لم يرها 30%)</h2>${tiles(o.oos)}
          <p class="note">${o.approved ? "سيستخدم البوت هذا الإعداد تلقائياً لهذا الزوج." : "النتيجة على البيانات الجديدة ضعيفة، لذا لن يُعتمد."}</p></div>`; }
      store.set("opt", opt); }
    else { const c = effCfg(k), P = E.prepare(D, c), R = E.backtest(P, c), m = E.metrics(R);
      $("btout").innerHTML = `<div class="card"><h2>النتائج على ${D.c.length} شمعة</h2>${tiles(m)}${R.curve.length ? `<h2 style="margin-top:14px">منحنى الرصيد</h2>` + equitySvg(R.curve) : ""}</div>` +
        (R.trades.length ? `<div class="card"><h2>آخر الصفقات</h2><div class="scroll"><table><tr><th>التاريخ</th><th>الاتجاه</th><th>R</th><th>النتيجة</th></tr>` +
        R.trades.slice(-20).reverse().map(t => `<tr><td>${new Date(t.t0).toLocaleDateString("ar")}</td><td class="${t.dir > 0 ? "buy" : "sell"}">${t.dir > 0 ? "شراء" : "بيع"}</td><td>${t.r.toFixed(2)}</td><td>${t.why}</td></tr>`).join("") + "</table></div></div>" : ""); }
  } catch (e) { toast("تعذّر جلب البيانات."); }
  b.disabled = false; b.textContent = t; refresh(true);
}

// ===== الإعدادات =====
const F_ENGINE = [["threshold", "أقل قوة توافق (0-1)", 0.05], ["min_agree", "أقل عدد مدارس متفقة", 1], ["max_opposing", "أقصى مدارس معارضة", 1]];
const F_RISK = [["risk_per_trade_pct", "المخاطرة لكل صفقة %", 0.1], ["atr_sl_mult", "الوقف × ATR", 0.1], ["reward_risk", "العائد : المخاطرة", 0.1],
  ["max_daily_loss_pct", "حد الخسارة اليومي %", 0.5], ["max_bars_in_trade", "أقصى شموع للصفقة", 1], ["max_leverage", "أقصى رافعة", 1]];
const field = (id, label, step, val) => `<div class="field"><label for="${id}">${label}</label><input type="number" id="${id}" step="${step}" value="${val}" inputmode="decimal"></div>`;
function renderSettings() {
  $("f-engine").innerHTML = F_ENGINE.map(([k, l, s]) => field("c-" + k, l, s, cfg[k])).join("") +
    `<div class="sw"><label for="c-htf">الالتزام باتجاه الإطار الأعلى</label><input type="checkbox" id="c-htf" ${cfg.use_htf_filter ? "checked" : ""}></div>`;
  $("f-weights").innerHTML = E.SCHOOLS.map(k => field("w-" + k, E.NAMES[k], 0.1, cfg.weights[k])).join("");
  $("f-risk").innerHTML = F_RISK.map(([k, l, s]) => field("r-" + k, l, s, cfg.risk[k])).join("");
  const tg = store.get("tg", {}); $("tg-token").value = tg.token || ""; $("tg-chat").value = tg.chat || "";
  $("alertN").value = store.get("alertN", 5);
}
function saveSettings() {
  F_ENGINE.forEach(([k]) => cfg[k] = +$("c-" + k).value); cfg.use_htf_filter = $("c-htf").checked;
  E.SCHOOLS.forEach(k => cfg.weights[k] = Math.max(0, +$("w-" + k).value));
  F_RISK.forEach(([k]) => cfg.risk[k] = +$("r-" + k).value);
  store.set("alertN", Math.max(1, Math.min(9, +$("alertN").value || 5)));
  store.set("cfg", cfg); store.set("tg", { token: $("tg-token").value.trim(), chat: $("tg-chat").value.trim() });
  opt = {}; store.set("opt", opt); toast("تم الحفظ. أعد الضبط التلقائي لتطبيق الإعدادات الجديدة."); refresh(true);
}

// ===== التنقل =====
const TABS = [["signal", "الإشارة", "M3 12h4l3-8 4 16 3-8h4"], ["scan", "الماسح", "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5"],
  ["test", "الاختبار", "M4 20V10M10 20V4M16 20v-7M22 20H2"], ["paper", "محفظتي", "M3 7h18v13H3zM3 7l3-4h12l3 4M16 13h2"], ["set", "الإعدادات", "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4"]];
$("nav").innerHTML = TABS.map(([id, l, d]) => `<button data-v="${id}" class="${id === "signal" ? "on" : ""}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>${l}</button>`).join("");
$("nav").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return;
  document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + b.dataset.v));
  if (b.dataset.v === "paper") renderPaper(); scrollTo(0, 0); });

$("sym").innerHTML = SYMS.map(s => `<option value="${s}">${SYMNAME(s)}</option>`).join("");
const ui = store.get("ui", {}); if (ui.sym) $("sym").value = ui.sym; if (ui.tf) $("tf").value = ui.tf;
$("autopaper").checked = !!ui.autopaper; $("autorefresh").checked = ui.autorefresh !== false;
const saveUi = () => store.set("ui", { sym: $("sym").value, tf: $("tf").value, autopaper: $("autopaper").checked, autorefresh: $("autorefresh").checked });
$("sym").onchange = $("tf").onchange = () => { saveUi(); refresh(); };
$("autopaper").onchange = () => { saveUi(); if ($("autopaper").checked) { paper.key = ""; refresh(true); } renderPaper(); };
$("autorefresh").onchange = saveUi;
$("refresh").onclick = () => refresh();
$("scanbtn").onclick = scan;
$("scanlist").onclick = e => { const r = e.target.closest("[data-s]"); if (r) { $("sym").value = r.dataset.s; saveUi(); document.querySelector('nav [data-v="signal"]').click(); refresh(); } };
$("btbtn").onclick = () => runTest(false); $("optbtn").onclick = () => runTest(true);
$("save").onclick = saveSettings;
$("reset").onclick = () => { cfg = JSON.parse(JSON.stringify(DEF)); renderSettings(); saveSettings(); };
$("preset").onclick = () => { if ($("preset").dataset.c) { paper = { equity: 10000, pos: null, trades: [], lastT: 0, key: "" }; store.set("paper", paper); renderPaper(); delete $("preset").dataset.c; $("preset").textContent = "تصفير المحفظة"; }
  else { $("preset").dataset.c = 1; $("preset").textContent = "اضغط مرة أخرى للتأكيد"; } };
$("tgtest").onclick = async () => { saveSettings(); await notify("🤖 بوت التوافق", "رسالة تجربة — التنبيهات تعمل"); };
$("notif").onclick = async () => { try { const p = await Notification.requestPermission(); toast(p === "granted" ? "تم تفعيل التنبيهات" : "لم يُسمح بالتنبيهات"); }
  catch { toast("التنبيهات تعمل فقط بعد إضافة التطبيق للشاشة الرئيسية (iOS 16.4+). يمكنك استخدام تيليجرام بدلاً منها."); } };

// موضوع إشعارات ntfy من إعدادات الماسح
fetch("scanner/watchlist.json").then(r => r.json()).then(w => { $("ntfy-topic").textContent = w.ntfy_topic; $("ntfy-link").href = "https://ntfy.sh/" + w.ntfy_topic; }).catch(() => {});
$("ntfy-copy").onclick = async () => { try { await navigator.clipboard.writeText($("ntfy-topic").textContent); toast("تم النسخ"); } catch { toast("انسخ الاسم يدوياً"); } };
fetch("data/status.json?t=" + Date.now()).then(r => r.json()).then(s => { $("scan-upd").textContent = "آخر فحص آلي: " + new Date(s.updated).toLocaleString("ar"); }).catch(() => { $("scan-upd").textContent = "الماسح الآلي لم يعمل بعد."; });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
renderSettings(); renderPaper(); refresh();
setInterval(() => { if ($("autorefresh").checked && !document.hidden) refresh(true); }, 60000);
setTimeout(watchAll, 8000); setInterval(() => { if (!document.hidden) watchAll(); }, 300000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(true); });
}
