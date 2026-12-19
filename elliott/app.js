// تطبيق موجات إليوت: يقرأ تحليل GitHub (data/ew.json) لكل الأسواق، ويحلل بيتكوين محلياً بشكل مباشر من Binance،
// ويعرض السعر الحقيقي المباشر من TradingView، والنموذج الحي للصفقة (الموجات + الدخول + الوقف + الأهداف).
const $ = id => document.getElementById(id);
const MK = ["XAU", "XAG", "OIL", "NAS", "DOW", "BTC"];
const store = { get(k, d) { try { const v = localStorage.getItem("ew:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem("ew:" + k, JSON.stringify(v)); } catch {} } };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmt = x => x == null || !isFinite(x) ? "—" : Math.abs(x) >= 1000 ? x.toFixed(1) : Math.abs(x) >= 10 ? x.toFixed(2) : x.toFixed(4);
const ago = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 60 ? `${m} د` : m < 1440 ? `${Math.round(m / 60)} س` : `${Math.round(m / 1440)} يوم`; };
let cur = MK.includes(location.hash.slice(1)) ? location.hash.slice(1) : store.get("cur", "XAU");
let EWD = null, btc = null;
const syms = () => { const o = {}; for (const m of MK) o[m] = (store.get("syms", {})[m] || EW.MARKETS[m].tv); return o; };
function toast(t, ms = 4000) { const el = $("toast"); el.textContent = t; el.style.display = "block"; clearTimeout(toast.h); toast.h = setTimeout(() => el.style.display = "none", ms); }

// ===== البيانات =====
async function loadEW() {
  try { const r = await fetch("../data/ew.json?t=" + Math.floor(Date.now() / 60e3)); if (!r.ok) throw new Error(r.status); EWD = await r.json(); }
  catch (e) { if (!EWD) $("status").textContent = "بانتظار أول تحليل من GitHub…"; }
  render(); checkAlerts();
}
// نفس تجهيز الماسح: آخر 500 شمعة للعرض مع الإشارات ونتائجها
function build(D, live) {
  const cfg = { ...EW.DEF, cost_pct: EW.MARKETS.BTC.cost_pct }, X = EW.prepare(D, cfg), sigs = EW.scan(X), n = D.c.length, s0 = Math.max(0, n - 500), sl = {};
  for (const k in D) sl[k] = D[k].slice(s0);
  const recent = sigs.filter(s => s.i >= s0).slice(-15).map(s => { const f = EW.follow(D, s, cfg.maxBars); return { ...s, ...f, i: s.i - s0, j: f.j - s0, waves: s.waves.map(w => ({ ...w, i: w.i - s0 })) }; });
  return { D: sl, live, price: live ? live.c : D.c[n - 1], last: D.t[n - 1], trend: X.htf[n - 1], above200: D.c[n - 1] > X.e200[n - 1], recent, active: recent.filter(s => s.open).at(-1) || null,
    pivots: EW.count(X).filter(p => p.i >= s0).map(p => ({ t: p.t, i: p.i - s0, p: p.p, open: !!p.open })), local: true };
}
async function loadBTC() {
  for (const h of ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com"]) {
    try { let rows = [], end = null;
      while (rows.length < 1500) { const r = await fetch(`${h}/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=1000` + (end ? `&endTime=${end}` : "")); if (!r.ok) throw new Error(r.status);
        const d = await r.json(); if (!d.length) break; rows = d.concat(rows); end = d[0][0] - 1; if (d.length < 1000) break; }
      const lv = rows.at(-1), live = { t: lv[0], o: +lv[1], h: +lv[2], l: +lv[3], c: +lv[4] }, D = { t: [], o: [], h: [], l: [], c: [], v: [] };
      for (const k of rows.slice(0, -1)) { D.t.push(k[0]); D.o.push(+k[1]); D.h.push(+k[2]); D.l.push(+k[3]); D.c.push(+k[4]); D.v.push(+k[5]); }
      if (!btc || btc.last !== D.t.at(-1)) btc = build(D, live); else { btc.live = live; btc.price = live.c; }
      btc.at = Date.now(); if (cur === "BTC") render(); checkAlerts(); return;
    } catch {} }
}
function M(m) { const g = EWD?.markets?.[m] || {}; if (m === "BTC" && btc) return { ...g, ...btc, stats: g.stats, by: g.by, proven: g.proven, days: g.days, name: EW.MARKETS.BTC.name, src: "BTCUSDT (Binance مباشر)" }; return { name: EW.MARKETS[m].name, ...g }; }

// ===== TradingView =====
function tv(el, script, cfg) { el.className = "tv tradingview-widget-container"; el.innerHTML = '<div class="tradingview-widget-container__widget"></div>';
  const s = document.createElement("script"); s.src = "https://s3.tradingview.com/external-embedding/" + script; s.async = true; s.textContent = JSON.stringify(cfg); el.appendChild(s); }
function tvTape() { const S = syms(); tv($("tape"), "embed-widget-ticker-tape.js", { symbols: MK.map(m => ({ proName: S[m], title: EW.MARKETS[m].name })), showSymbolLogo: true, colorTheme: "dark", isTransparent: true, displayMode: "adaptive", locale: "ar_AE" }); }
function tvQuote() { tv($("quote"), "embed-widget-symbol-info.js", { symbol: syms()[cur], width: "100%", locale: "ar_AE", colorTheme: "dark", isTransparent: true }); }
let tvShown = null;
function tvChart() { if (tvShown === cur + syms()[cur]) return; tvShown = cur + syms()[cur];
  tv($("tvchart"), "embed-widget-advanced-chart.js", { autosize: true, symbol: syms()[cur], interval: "60", timezone: "Etc/UTC", theme: "dark", style: "1", locale: "ar_AE", allow_symbol_change: true, calendar: false, studies: ["STD;RSI", "STD;MACD"], support_host: "https://www.tradingview.com" }); }

// ===== الصفقة =====
const ENDS = { sl: ["ضُرب وقف الخسارة", "sell"], be: ["تحقق الهدف 1 ثم خرجت على الدخول", "ok"], tp1s: ["تحقق الهدف 2 ثم خرجت على الهدف 1", "buy"], tp3: ["تحققت الأهداف الثلاثة", "buy"], time: ["أُغلقت بانتهاء المدة", "warn"] };
function liveR(T, px) { const r = Math.abs(T.en - T.sl); let R = 0; for (let k = 0; k < T.hit; k++) R += T.d * (T.tps[k] - T.en) / r / 3; return R + (3 - T.hit) / 3 * T.d * (px - T.en) / r; }
function planText(m, T) { return `${T.d > 0 ? "شراء" : "بيع"} ${EW.MARKETS[m].name} — ${T.name}\nالدخول: ${fmt(T.en)}\nوقف الخسارة: ${fmt(T.sl)}\n` + T.tps.map((x, k) => `الهدف ${k + 1}: ${fmt(x)}`).join("\n"); }
function renderTrade() {
  const x = M(cur), el = $("trade");
  if (!x.D) { el.innerHTML = `<h2><span>الصفقة</span></h2><p class="note">${x.error ? "تعذر جلب البيانات: " + esc(x.error) : '<span class="spin"></span> جاري تجهيز التحليل…'}</p>`; return; }
  const T = x.active || x.recent?.at(-1), px = x.price, tr = x.trend > 0 ? ["صاعد", "buy"] : x.trend < 0 ? ["هابط", "sell"] : ["محايد", ""];
  const head = `<div class="kv"><div><b class="${tr[1]}">${tr[0]}</b><span>اتجاه 4 ساعات</span></div><div><b>${fmt(px)}</b><span>آخر سعر (${x.live ? "مباشر" : ago(x.last + 3600e3)})</span></div><div><b>${x.stats?.n ? (x.proven ? "✅ " : "⚠️ ") + x.stats.pf : "—"}</b><span>معامل الربح التاريخي</span></div></div>`;
  if (!T || (!T.open && Date.now() - T.t > 72 * 3600e3)) { el.innerHTML = `<h2><span>لا توجد صفقة الآن — ${esc(x.name)}</span><span class="tag">ينتظر</span></h2>
    <p class="note" style="margin-top:-4px">البوت يراقب تكوّن نهاية الموجة 2 أو 4 أو التصحيح ABC في اتجاه ${tr[0] === "محايد" ? "السوق" : "السوق ال" + tr[0]}. سيصلك إشعار فور اكتمال إعداد قوي.</p>${head}`; return; }
  const r = Math.abs(T.en - T.sl), lr = T.open ? liveR(T, px) : T.R, st = T.open ? (T.hit ? [`الهدف ${T.hit} تحقق ✓ — الوقف ${T.hit === 1 ? "على الدخول" : "على الهدف 1"}`, "ok"] : ["مفتوحة — بانتظار الهدف 1", "warn"]) : ENDS[T.end] || ["مغلقة", ""];
  const rows = [["الهدف 3", T.tps[2], "var(--buy)", 3], ["الهدف 2", T.tps[1], "var(--buy)", 2], ["الهدف 1", T.tps[0], "var(--buy)", 1], ["الدخول", T.en, "var(--blue)", 0], ["وقف الخسارة", T.sl, "var(--sell)", -1]];
  if (T.d < 0) rows.reverse();
  el.innerHTML = `<div class="hero"><div><div class="ttl">${esc(x.name)} · ${esc(T.name)} · ${T.open ? "منذ " + ago(T.t + 3600e3) : new Date(T.t + 3600e3).toLocaleString("ar", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>
      <div class="dir ${T.d > 0 ? "buy" : "sell"}">${T.d > 0 ? "▲ شراء" : "▼ بيع"}</div><span class="tag ${st[1]}">${st[0]}</span></div>
      <div class="score" style="--s:${T.score}"><b>${T.score}<small>من 100</small></b></div></div>
    <div class="lv">${rows.map(([l, p, c, k]) => `<div class="row"><i style="background:${c}"></i><span>${l}${k > 0 && T.hit >= k ? ' <span class="ok-mark">✓</span>' : ""}</span><b>${fmt(p)}</b><em>${k === 0 ? "" : (k < 0 ? "−" : "+") + fmt(Math.abs(p - T.en)) + " · " + (k < 0 ? "1R" : (Math.abs(p - T.en) / r).toFixed(1) + "R")}</em></div>`).join("")}</div>
    <div class="kv"><div><b class="${lr >= 0 ? "buy" : "sell"}">${lr >= 0 ? "+" : ""}${lr.toFixed(2)}R</b><span>${T.open ? "الربح الحالي" : "النتيجة"}</span></div><div><b>${fmt(r)}</b><span>مسافة الوقف</span></div><div><b>${((T.tps[1] - T.en) / (T.en - T.sl)).toFixed(1)}</b><span>العائد : المخاطرة</span></div></div>
    <ul class="why">${T.why.map(w => `<li>✓ ${esc(w)}</li>`).join("")}</ul>
    ${x.proven ? "" : '<p class="note" style="color:var(--warn)">⚠️ أداء القواعد على هذا السوق تاريخياً غير مثبت — قلّل حجم الصفقة.</p>'}
    <p class="note">الإدارة: أغلق ثلث الصفقة عند كل هدف، وانقل الوقف إلى الدخول بعد الهدف 1. ${x.local ? "" : "الأسعار من العقود الآجلة؛ قد تختلف قليلاً عن سعر وسيطك في TradingView، فاعتمد المسافات."}</p>
    <div style="display:flex;gap:8px;margin-top:10px"><button id="copy" style="flex:1">نسخ الصفقة</button></div>${head}`;
  $("copy").onclick = () => navigator.clipboard?.writeText(planText(cur, T)).then(() => toast("تم نسخ الصفقة")).catch(() => toast(planText(cur, T), 9000));
}

// ===== النموذج الحي (Lightweight Charts من TradingView) =====
let chart, cs, zz, proj, lines = [], chartKey = "";
function initChart() {
  chart = LightweightCharts.createChart($("chart"), { autoSize: true, layout: { background: { color: "transparent" }, textColor: "#8aa0b4", fontFamily: "IBM Plex Sans Arabic, system-ui" },
    grid: { vertLines: { color: "#1e334755" }, horzLines: { color: "#1e334755" } }, rightPriceScale: { borderColor: "#1e3347" },
    timeScale: { borderColor: "#1e3347", timeVisible: true, rightOffset: 14 }, crosshair: { mode: 0 }, localization: { locale: "en-US" } });
  cs = chart.addCandlestickSeries({ upColor: "#16c784", downColor: "#ff5a5f", borderVisible: false, wickUpColor: "#16c784", wickDownColor: "#ff5a5f" });
  zz = chart.addLineSeries({ color: "#f5b941", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  proj = chart.addLineSeries({ color: "#ffffffaa", lineWidth: 2, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
}
function renderChart() {
  const x = M(cur); if (!x.D || !window.LightweightCharts) return; if (!chart) initChart();
  const D = x.D, s = t => Math.floor(t / 1000), bars = D.t.map((t, i) => ({ time: s(t), open: D.o[i], high: D.h[i], low: D.l[i], close: D.c[i] }));
  if (x.live && x.live.t > D.t.at(-1)) bars.push({ time: s(x.live.t), open: x.live.o, high: x.live.h, low: x.live.l, close: x.live.c });
  const key = cur + "|" + D.t.at(-1);
  cs.setData(bars);
  const T = x.active || x.recent?.at(-1), show = T && (T.open || Date.now() - T.t < 72 * 3600e3);
  // خط ZigZag لعدّ الموجات
  const pv = (x.pivots || []).filter(p => D.t[p.i] != null).map(p => ({ time: s(D.t[p.i]), value: p.p })).filter((p, k, a) => !k || p.time > a[k - 1].time);
  zz.setData(pv);
  // العلامات: أرقام الموجات + سهم الدخول
  const mk = [];
  if (show) { for (const w of T.waves) if (w.i >= 0 && w.l) mk.push({ time: s(D.t[w.i]), position: (T.d > 0) === (["1", "3", "B"].includes(w.l)) ? "aboveBar" : "belowBar", color: "#f5b941", shape: "circle", text: w.l, size: 0.6 });
    if (T.i >= 0) mk.push({ time: s(D.t[T.i]), position: T.d > 0 ? "belowBar" : "aboveBar", color: "#4c9bff", shape: T.d > 0 ? "arrowUp" : "arrowDown", text: T.d > 0 ? "شراء" : "بيع" }); }
  mk.sort((a, b) => a.time - b.time); cs.setMarkers(mk);
  // خطوط الدخول والوقف والأهداف
  lines.forEach(l => cs.removePriceLine(l)); lines = [];
  if (show) { const add = (price, color, title, style = 0) => lines.push(cs.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, axisLabelVisible: true, title }));
    add(T.en, "#4c9bff", "دخول"); add(T.sl, "#ff5a5f", "وقف"); T.tps.forEach((p, k) => add(p, "#16c784", "هدف " + (k + 1), T.hit > k ? 0 : 2)); }
  // المسار المتوقع للموجة
  if (show && T.open) { const w0 = T.waves[0], w1 = T.waves[1], dur = Math.min(80, Math.max(8, (w1.i - w0.i) || 12)) * 3600, t0 = s(T.t), last = bars.at(-1).time;
    const p = [{ time: Math.max(t0, last), value: x.price }, { time: Math.max(t0, last) + Math.round(dur * 0.5), value: T.tps[0] }, { time: Math.max(t0, last) + Math.round(dur * 0.75), value: (T.tps[0] + T.en) / 2 + (T.tps[0] - T.en) * 0.3 }, { time: Math.max(t0, last) + dur * 1.5, value: T.tps[1] }];
    proj.setData(T.hit ? p.slice(0, 1).concat(p.slice(-1)) : p); } else proj.setData([]);
  $("chartnote").textContent = show ? (T.open ? "صفقة مفتوحة" : "آخر صفقة") : "عدّ الموجات";
  if (key !== chartKey) { chartKey = key; const n = bars.length, from = show ? Math.max(0, Math.min(T.waves[0].i - 10, n - 120)) : n - 150; chart.timeScale().setVisibleLogicalRange({ from, to: n + 20 }); }
}

// ===== الرادار والأداء =====
function renderChips() { $("mk").innerHTML = MK.map(m => { const a = M(m).active; return `<button data-m="${m}" class="${m === cur ? "on" : ""}">${EW.MARKETS[m].name}${a ? `<i style="background:${a.d > 0 ? "var(--buy)" : "var(--sell)"}"></i>` : ""}</button>`; }).join(""); }
function renderRadar() {
  $("radar").innerHTML = MK.map(m => { const x = M(m), a = x.active, tr = x.trend > 0 ? '<span class="buy">▲ صاعد</span>' : x.trend < 0 ? '<span class="sell">▼ هابط</span>' : "محايد";
    return `<div class="mk" data-m="${m}"><b>${EW.MARKETS[m].name}</b><span>${a ? `<span class="tag ${a.d > 0 ? "buy" : "sell"}">${a.d > 0 ? "شراء" : "بيع"} · ${esc(a.name)}${a.hit ? " · الهدف " + a.hit + " ✓" : ""}</span>` : x.error ? '<span class="tag warn">خطأ بيانات</span>' : `<span style="font-size:14px">${tr} · ينتظر</span>`}</span><em>${fmt(x.price)}</em></div>`; }).join("");
}
function renderPerf() {
  const row = (l, s, ok) => !s?.n ? `<tr><td>${l}</td><td colspan="5" style="color:var(--mute)">لا صفقات بعد</td></tr>` :
    `<tr><td>${ok == null ? "" : ok ? "✅ " : "⚠️ "}${l}</td><td>${s.n}</td><td>${s.win}</td><td>${s.tp1}</td><td class="${s.pf >= 1 ? "buy" : "sell"}">${s.pf}</td><td>${s.avgR}</td></tr>`;
  const H = "<tr><th>السوق</th><th>صفقات</th><th>ربح%</th><th>هدف1%</th><th>معامل</th><th>R</th></tr>";
  $("perf").innerHTML = H + MK.map(m => { const x = EWD?.markets?.[m]; return row(EW.MARKETS[m].name + (x?.days ? ` <small style="color:var(--mute)">${x.days}ي</small>` : ""), x?.stats, x?.stats?.n ? !!x.proven : null); }).join("");
  const x = M(cur); $("bytitle").textContent = "حسب نوع الإعداد — " + x.name;
  $("by").innerHTML = H.replace("السوق", "الإعداد") + Object.keys(EW.NAMES).map(k => row(EW.NAMES[k], x.by?.[k])).join("");
  const R = (x.recent || []).slice().reverse();
  $("hist").innerHTML = "<tr><th>الوقت</th><th>الاتجاه</th><th>الإعداد</th><th>القوة</th><th>النتيجة</th></tr>" + (R.length ? R.map(t => `<tr><td>${new Date(t.t + 3600e3).toLocaleString("ar", { day: "numeric", month: "short", hour: "2-digit" })}</td><td class="${t.d > 0 ? "buy" : "sell"}">${t.d > 0 ? "شراء" : "بيع"}</td><td>${esc(t.name)}</td><td>${t.score}</td><td class="${(t.open ? t.live : t.R) >= 0 ? "buy" : "sell"}">${t.open ? "مفتوحة " : ""}${(t.open ? t.live : t.R) >= 0 ? "+" : ""}${(t.open ? t.live : t.R).toFixed(2)}R</td></tr>`).join("") : '<tr><td colspan="5" style="color:var(--mute)">لا فرص في آخر 500 ساعة</td></tr>');
}
function render() {
  renderChips(); renderTrade(); renderChart(); renderRadar(); if ($("v-perf").classList.contains("on")) renderPerf();
  if (EWD) $("status").innerHTML = `<span class="live"></span>تحليل GitHub قبل ${ago(EWD.updated)}`;
}

// ===== التنبيهات داخل التطبيق =====
async function notify(title, body) { toast(title + " — " + body.replace(/\n/g, " | "), 9000);
  try { if ("Notification" in window && Notification.permission === "granted") { const r = await navigator.serviceWorker?.ready; r ? r.showNotification(title, { body, icon: "icon-180.png" }) : new Notification(title, { body }); } } catch {}
  try { navigator.vibrate?.(200); } catch {} }
function checkAlerts() { if (!$("inapp").checked) return; const seen = store.get("seen", {});
  for (const m of MK) { const T = M(m).recent?.at(-1); if (!T || Date.now() - (T.t + 3600e3) > 3 * 3600e3) continue; const k = m + "|" + T.t; if (seen[k]) continue; seen[k] = Date.now();
    notify(`🌊 ${T.d > 0 ? "🟢 شراء" : "🔴 بيع"} ${EW.MARKETS[m].name} — ${T.name}`, planText(m, T).split("\n").slice(1).join("\n")); }
  for (const k in seen) if (Date.now() - seen[k] > 30 * 864e5) delete seen[k]; store.set("seen", seen); }

// ===== التنقل والإعدادات =====
const TABS = [["signal", "الصفقة", "M3 17l5-6 4 3 5-8 4 5"], ["tv", "TradingView", "M3 3v18h18M7 14l4-4 3 3 5-6"], ["perf", "الأداء", "M4 20V10M10 20V4M16 20v-7M22 20H2"], ["set", "الإعدادات", "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4v4M10 10v4M18 16v4"]];
$("nav").innerHTML = TABS.map(([id, l, d]) => `<button data-v="${id}" class="${id === "signal" ? "on" : ""}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>${l}</button>`).join("");
$("nav").onclick = e => { const b = e.target.closest("button"); if (!b) return; document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + b.dataset.v)); const v = b.dataset.v;
  if (v === "tv") tvChart(); if (v === "perf") renderPerf(); scrollTo(0, 0); };
function pick(m) { if (!MK.includes(m)) return; cur = m; store.set("cur", m); history.replaceState(null, "", "#" + m); chartKey = ""; tvQuote(); render(); if ($("v-tv").classList.contains("on")) tvChart(); }
$("mk").onclick = e => { const b = e.target.closest("button"); if (b) pick(b.dataset.m); };
$("radar").onclick = e => { const r = e.target.closest(".mk"); if (r) { pick(r.dataset.m); scrollTo({ top: 0, behavior: "smooth" }); } };
addEventListener("hashchange", () => pick(location.hash.slice(1)));
$("syms").innerHTML = MK.map(m => `<div class="field"><label for="s-${m}">${EW.MARKETS[m].name}</label><input id="s-${m}" value="${esc(syms()[m])}" autocapitalize="characters" spellcheck="false"></div>`).join("");
$("savesyms").onclick = () => { const o = {}; for (const m of MK) { const v = $("s-" + m).value.trim().toUpperCase(); if (v && v !== EW.MARKETS[m].tv) o[m] = v; } store.set("syms", o); tvShown = null; tvTape(); tvQuote(); toast("تم الحفظ"); };
$("inapp").checked = store.get("inapp", true); $("inapp").onchange = () => store.set("inapp", $("inapp").checked);
$("notif").onclick = async () => { try { const p = await Notification.requestPermission(); toast(p === "granted" ? "تم تفعيل التنبيهات" : "لم يُسمح بالتنبيهات — افتح التطبيق من أيقونته على الشاشة الرئيسية"); } catch { toast("افتح التطبيق من أيقونته على الشاشة الرئيسية لتفعيل التنبيهات"); } };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

tvTape(); tvQuote(); render(); loadEW(); loadBTC();
setInterval(loadEW, 90e3); setInterval(() => { if (!document.hidden) loadBTC(); }, 20e3);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { loadEW(); loadBTC(); } });
