// محرّك بوت السكالبينغ: 8 مدارس للأطر القصيرة + فلتر الإطار الأعلى + فلتر الجلسات + تكلفة السبريد + حدود يومية
"use strict";
const SE = (() => {
  const N = NaN, isn = Number.isNaN;
  const map = (n, f) => { const o = new Array(n); for (let i = 0; i < n; i++) o[i] = f(i); return o; };
  function ewm(a, al) { const o = new Array(a.length); let p = N; for (let i = 0; i < a.length; i++) { const x = a[i];
    if (isn(p)) p = x; else if (!isn(x)) p = al * x + (1 - al) * p; o[i] = p; } return o; }
  const ema = (a, n) => ewm(a, 2 / (n + 1)), rma = (a, n) => ewm(a, 1 / n);
  function roll(a, n, f) { return map(a.length, i => { if (i < n - 1) return N; const w = a.slice(i - n + 1, i + 1); return w.some(isn) ? N : f(w); }); }
  const sum = w => w.reduce((s, x) => s + x, 0), mean = w => sum(w) / w.length;
  const std = w => { const m = mean(w); return Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (w.length - 1)); };
  const sma = (a, n) => roll(a, n, mean), rmax = (a, n) => roll(a, n, w => Math.max(...w)), rmin = (a, n) => roll(a, n, w => Math.min(...w));
  const sign = x => isn(x) ? 0 : x > 0 ? 1 : x < 0 ? -1 : 0;
  const clip = a => a.map(x => isn(x) ? 0 : Math.max(-1, Math.min(1, x)));
  function quantile(w, q) { const s = [...w].sort((a, b) => a - b), p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); }
  function rsi(c, n) { const up = [], dn = []; for (let i = 0; i < c.length; i++) { const d = i ? c[i] - c[i - 1] : N; up.push(isn(d) ? N : Math.max(d, 0)); dn.push(isn(d) ? N : Math.max(-d, 0)); }
    const u = rma(up, n), d = rma(dn, n); return u.map((x, i) => (isn(x) || isn(d[i]) || d[i] === 0) ? 50 : 100 - 100 / (1 + x / d[i])); }
  function tr(D) { return map(D.c.length, i => { const hl = D.h[i] - D.l[i]; if (!i) return hl; const pc = D.c[i - 1]; return Math.max(hl, Math.abs(D.h[i] - pc), Math.abs(D.l[i] - pc)); }); }
  const atr = (D, n = 14) => rma(tr(D), n);
  function supertrend(D, n = 10, m = 3) { const a = atr(D, n), L = D.c.length, dir = new Array(L).fill(1);
    const up = map(L, i => (D.h[i] + D.l[i]) / 2 + m * a[i]), lo = map(L, i => (D.h[i] + D.l[i]) / 2 - m * a[i]), fu = [...up], fl = [...lo];
    for (let i = 1; i < L; i++) { fu[i] = (up[i] < fu[i - 1] || D.c[i - 1] > fu[i - 1]) ? up[i] : fu[i - 1]; fl[i] = (lo[i] > fl[i - 1] || D.c[i - 1] < fl[i - 1]) ? lo[i] : fl[i - 1];
      dir[i] = D.c[i] > fu[i - 1] ? 1 : D.c[i] < fl[i - 1] ? -1 : dir[i - 1]; } return dir; }

  const S = {
    // 1) شريط المتوسطات السريعة 9/21/50
    ema_ribbon(D) { const c = D.c, a = ema(c, 9), b = ema(c, 21), e = ema(c, 50);
      return clip(c.map((x, i) => (a[i] > b[i] && b[i] > e[i] && x > a[i]) ? 1 : (a[i] < b[i] && b[i] < e[i] && x < a[i]) ? -1 : a[i] > b[i] ? 0.4 : -0.4)); },
    // 2) VWAP اليومي: ارتداد منه أو تموضع فوقه/تحته
    vwap(D) { const L = D.c.length, v = new Array(L); let pv = 0, vv = 0, day = -1;
      for (let i = 0; i < L; i++) { const d = Math.floor(D.t[i] / 864e5); if (d !== day) { day = d; pv = 0; vv = 0; }
        const tp = (D.h[i] + D.l[i] + D.c[i]) / 3, w = D.v[i] || 1; pv += tp * w; vv += w; v[i] = pv / vv; }
      const A = D.atr;
      return clip(map(L, i => { if (i < 3) return 0; const near = Math.min(...D.l.slice(i - 2, i + 1)) <= v[i] + 0.15 * A[i], nearS = Math.max(...D.h.slice(i - 2, i + 1)) >= v[i] - 0.15 * A[i];
        if (D.c[i] > v[i] && near && D.c[i] > D.o[i]) return 1; if (D.c[i] < v[i] && nearS && D.c[i] < D.o[i]) return -1; return 0.4 * sign(D.c[i] - v[i]); })); },
    // 3) ارتداد RSI(7) مع الاتجاه
    rsi_pullback(D) { const r = rsi(D.c, 7), b = ema(D.c, 21), e = ema(D.c, 50);
      return clip(D.c.map((_, i) => { if (!i) return 0; if (b[i] > e[i] && r[i - 1] < 40 && r[i] >= 40) return 1; if (b[i] < e[i] && r[i - 1] > 60 && r[i] <= 60) return -1; return 0; })); },
    // 4) اختراق انضغاط بولنجر
    bb_squeeze(D) { const c = D.c, m = sma(c, 20), sd = roll(c, 20, std), bw = m.map((x, i) => 4 * sd[i] / x), lowBw = roll(bw, 100, w => quantile(w, 0.2));
      return clip(c.map((x, i) => { if (i < 5) return 0; let sq = false; for (let k = i - 5; k < i; k++) if (bw[k] <= lowBw[k]) sq = true; if (!sq) return 0;
        if (x > m[i] + 2 * sd[i]) return 1; if (x < m[i] - 2 * sd[i]) return -1; return 0; })); },
    // 5) Stoch RSI تقاطع من التشبع
    stoch_rsi(D) { const r = rsi(D.c, 14), lo = rmin(r, 14), hi = rmax(r, 14), k = sma(r.map((x, i) => hi[i] - lo[i] ? 100 * (x - lo[i]) / (hi[i] - lo[i]) : 50), 3), d = sma(k, 3);
      return clip(k.map((x, i) => { if (!i || isn(d[i]) || isn(d[i - 1])) return 0; if (k[i - 1] <= d[i - 1] && x > d[i] && x < 25) return 1; if (k[i - 1] >= d[i - 1] && x < d[i] && x > 75) return -1; return 0; })); },
    // 6) شمعة زخم بحجم استثنائي
    volume_spike(D) { const av = sma(D.v, 20);
      return clip(D.c.map((x, i) => { const rg = D.h[i] - D.l[i], body = x - D.o[i]; return (D.v[i] > 1.8 * av[i] && rg > 0 && Math.abs(body) > 0.55 * rg) ? sign(body) : 0; })); },
    // 7) حركة سعر عند قمم/قيعان قريبة
    price_action(D) { const { o, h, l, c } = D, lo = rmin(l, 10), hi = rmax(h, 10);
      return clip(c.map((_, i) => { if (i < 11) return 0; const body = Math.abs(c[i] - o[i]), rg = h[i] - l[i], lw = Math.min(o[i], c[i]) - l[i], uw = h[i] - Math.max(o[i], c[i]);
        const be = c[i] > o[i] && c[i - 1] < o[i - 1] && c[i] > o[i - 1] && o[i] < c[i - 1], se = c[i] < o[i] && c[i - 1] > o[i - 1] && c[i] < o[i - 1] && o[i] > c[i - 1];
        const bp = rg > 0 && lw > 2 * body && lw / rg > 0.6, sp = rg > 0 && uw > 2 * body && uw / rg > 0.6;
        if ((be || bp) && l[i] <= lo[i - 1] * 1.001) return 1; if ((se || sp) && h[i] >= hi[i - 1] * 0.999) return -1; return 0; })); },
    // 8) MACD سريع (5,13,4)
    macd_fast(D) { const f = ema(D.c, 5), s = ema(D.c, 13), l = f.map((x, i) => x - s[i]), g = ema(l, 4), h = l.map((x, i) => x - g[i]);
      return clip(h.map((x, i) => i && x > 0 && x > h[i - 1] ? 0.7 : i && x < 0 && x < h[i - 1] ? -0.7 : 0)); },
  };
  const NAMES = { ema_ribbon: "شريط المتوسطات 9/21/50", vwap: "VWAP اليومي", rsi_pullback: "ارتداد RSI(7)", bb_squeeze: "انضغاط بولنجر",
    stoch_rsi: "Stoch RSI", volume_spike: "شمعة زخم بحجم", price_action: "حركة السعر", macd_fast: "MACD سريع" };

  function htfTrend(D, f) { const L = D.c.length, G = Math.ceil(L / f), H = { h: [], l: [], c: [] };
    for (let g = 0; g < G; g++) { const a = g * f, b = Math.min(L, a + f); H.h.push(Math.max(...D.h.slice(a, b))); H.l.push(Math.min(...D.l.slice(a, b))); H.c.push(D.c[b - 1]); }
    const e = ema(H.c, 50), st = supertrend(H), t = H.c.map((x, i) => (x > e[i] && st[i] > 0) ? 1 : (x < e[i] && st[i] < 0) ? -1 : 0);
    return map(L, i => { const g = Math.floor(i / f); return g ? t[g - 1] : 0; }); }

  // session: "24/7" أو [ساعة البداية، ساعة النهاية] بتوقيت UTC (جلسات لندن ونيويورك للسلع)
  function prepare(D, cfg) {
    D.atr = atr(D); const votes = {}; for (const k in S) votes[k] = S[k](D);
    const L = D.c.length, ap = D.atr.map((x, i) => x / D.c[i]);
    const volOk = map(L, i => { if (i < 299) return false; const w = ap.slice(i - 299, i + 1); return ap[i] >= quantile(w, 0.2) && ap[i] <= quantile(w, 0.97); });
    const ses = cfg.session, sesOk = D.t.map(t => { if (!Array.isArray(ses)) return true; const h = new Date(t).getUTCHours(); return h >= ses[0] && h < ses[1]; });
    return { D, votes, atr: D.atr, volOk, sesOk, htf: htfTrend(D, cfg.htf_factor || 3) }; }

  function signals(P, cfg) {
    const ks = Object.keys(cfg.weights).filter(k => cfg.weights[k] > 0), W = sum(ks.map(k => cfg.weights[k])), L = P.D.c.length;
    const score = new Array(L), raw = new Array(L), sig = new Array(L).fill(0), al = [], as = [];
    for (let i = 0; i < L; i++) { let s = 0, a = 0, b = 0;
      for (const k of ks) { const v = P.votes[k][i]; s += v * cfg.weights[k]; if (v > 0.25) a++; if (v < -0.25) b++; }
      score[i] = W ? s / W : 0; al.push(a); as.push(b);
      const ok = P.volOk[i] && P.sesOk[i];
      let lg = ok && score[i] >= cfg.threshold && a >= cfg.min_agree && b <= cfg.max_opposing && P.htf[i] > 0;
      let sh = ok && score[i] <= -cfg.threshold && b >= cfg.min_agree && a <= cfg.max_opposing && P.htf[i] < 0;
      raw[i] = lg ? 1 : sh ? -1 : 0; sig[i] = (raw[i] && (i === 0 || raw[i - 1] !== raw[i])) ? raw[i] : 0; }
    return { score, sig, raw, agreeL: al, agreeS: as }; }

  function backtest(P, cfg, capital = 10000, from = 1) {
    const r = cfg.risk, D = P.D, { sig } = signals(P, cfg), cost = r.cost_pct / 100;
    let eq = capital, pos = null, day = null, dayPnl = 0, dayN = 0, streak = 0; const trades = [], curve = [];
    for (let i = Math.max(1, from); i < D.c.length; i++) {
      const dd = Math.floor(D.t[i] / 864e5); if (dd !== day) { day = dd; dayPnl = 0; dayN = 0; streak = 0; }
      if (pos) { const d = pos.dir;
        if (!pos.be && r.breakeven_at_r) { const tg = pos.entry + d * pos.risk * r.breakeven_at_r; if ((d > 0 && D.h[i] >= tg) || (d < 0 && D.l[i] <= tg)) { pos.sl = pos.entry; pos.be = true; } }
        let x = null, why;
        if (d > 0 ? D.l[i] <= pos.sl : D.h[i] >= pos.sl) { x = pos.sl; why = pos.be ? "BE" : "SL"; }
        else if (d > 0 ? D.h[i] >= pos.tp : D.l[i] <= pos.tp) { x = pos.tp; why = "TP"; }
        else if (i - pos.i >= r.max_bars_in_trade) { x = D.c[i]; why = "TIME"; }
        if (x !== null) { const pnl = d * (x - pos.entry) * pos.qty - cost * pos.qty * pos.entry; eq += pnl; dayPnl += pnl; streak = pnl > 0 ? 0 : streak + 1;
          trades.push({ t0: D.t[pos.i], t1: D.t[i], dir: d, entry: pos.entry, exit: x, pnl, r: pnl / pos.rc, why }); pos = null; } }
      const blocked = dayPnl <= -eq * r.max_daily_loss_pct / 100 || dayN >= r.max_trades_day || streak >= r.max_consec_losses;
      if (!pos && sig[i - 1] && !blocked && !isn(P.atr[i - 1])) { const d = sig[i - 1], en = D.o[i], sd = P.atr[i - 1] * r.atr_sl_mult,
        rc = eq * r.risk_per_trade_pct / 100, qty = Math.min(rc / sd, eq * r.max_leverage / en);
        pos = { dir: d, entry: en, sl: en - d * sd, tp: en + d * sd * r.reward_risk, qty, risk: sd, rc: qty * sd, i, be: false }; dayN++; }
      curve.push({ t: D.t[i], eq }); }
    return { trades, curve }; }

  function metrics(res, capital = 10000) { const T = res.trades; if (!T.length) return { trades: 0, win_rate: 0, profit_factor: 0, return_pct: 0, max_dd_pct: 0, expectancy_r: 0 };
    const w = T.filter(t => t.pnl > 0), lo = T.filter(t => t.pnl <= 0), gp = sum(w.map(t => t.pnl)), gl = -sum(lo.map(t => t.pnl));
    let pk = -Infinity, dd = 0; for (const p of res.curve) { pk = Math.max(pk, p.eq); dd = Math.min(dd, p.eq / pk - 1); }
    const rd = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
    return { trades: T.length, win_rate: rd(100 * w.length / T.length, 1), profit_factor: gl > 0 ? rd(gp / gl, 2) : Infinity, return_pct: rd(100 * (res.curve.at(-1).eq / capital - 1), 2),
      max_dd_pct: rd(dd * 100, 2), expectancy_r: rd(mean(T.map(t => t.r)), 3) }; }

  const GRID = { threshold: [0.25, 0.35, 0.45], min_agree: [3, 4], reward_risk: [1.2, 1.5, 2], atr_sl_mult: [1, 1.5] };
  function optimize(P, cfg, trainFrac = 0.7) {
    const L = P.D.c.length, split = Math.floor(L * trainFrac);
    const sub = (a, b) => { const D = {}; for (const k of ["t", "o", "h", "l", "c", "v"]) D[k] = P.D[k].slice(a, b);
      const Q = { D, atr: P.atr.slice(a, b), volOk: P.volOk.slice(a, b), sesOk: P.sesOk.slice(a, b), htf: P.htf.slice(a, b), votes: {} };
      for (const k in P.votes) Q.votes[k] = P.votes[k].slice(a, b); return Q; };
    const train = sub(0, split), test = sub(Math.max(0, split - 300), L), from = Math.min(300, split);
    const score = m => (m.trades < 30 || m.profit_factor < 1) ? -1e9 : m.expectancy_r * Math.sqrt(m.trades) + m.max_dd_pct / 20;
    let best = null, bs = -1e18, bm;
    for (const th of GRID.threshold) for (const ma of GRID.min_agree) for (const rr of GRID.reward_risk) for (const sl of GRID.atr_sl_mult) {
      const c = JSON.parse(JSON.stringify(cfg)); c.threshold = th; c.min_agree = ma; c.risk.reward_risk = rr; c.risk.atr_sl_mult = sl;
      const m = metrics(backtest(train, c)), s = score(m); if (s > bs) { bs = s; best = c; bm = m; } }
    if (bs <= -1e9) return { best: null };
    const oos = metrics(backtest(test, best, 10000, from));
    return { best, inSample: bm, oos, approved: oos.trades >= 10 && oos.profit_factor > 1.1 && oos.expectancy_r > 0 }; }

  // الإعداد الافتراضي + إعدادات كل سوق (تكلفة السبريد والعمولة ذهاباً وإياباً، وساعات التداول)
  const DEF = { threshold: 0.35, min_agree: 3, max_opposing: 1, htf_factor: 3, session: "24/7",
    weights: { ema_ribbon: 1.3, vwap: 1.2, rsi_pullback: 1, bb_squeeze: 1, stoch_rsi: 0.8, volume_spike: 0.9, price_action: 1, macd_fast: 1 },
    risk: { risk_per_trade_pct: 0.5, atr_sl_mult: 1.2, reward_risk: 1.5, breakeven_at_r: 0.8, max_bars_in_trade: 12, max_daily_loss_pct: 2,
      max_trades_day: 8, max_consec_losses: 3, max_leverage: 5, cost_pct: 0.03 } };
  const MARKETS = {
    XAU: { name: "الذهب", cost_pct: 0.02, session: [7, 20] },
    XAG: { name: "الفضة", cost_pct: 0.04, session: [7, 20] },
    OIL: { name: "النفط", cost_pct: 0.04, session: [7, 20] },
    BTC: { name: "بيتكوين", cost_pct: 0.05, session: "24/7" } };
  function cfgFor(m, base = DEF) { const c = JSON.parse(JSON.stringify(base)); c.session = MARKETS[m].session; c.risk.cost_pct = MARKETS[m].cost_pct; return c; }

  function synthetic(n = 6000, seed = 7, stepMin = 5) { let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()), D = { t: [], o: [], h: [], l: [], c: [], v: [] };
    let p = 2600, drift = 0, left = 0; const st = stepMin * 60e3, t0 = Math.floor((Date.now() - n * st) / st) * st;
    for (let i = 0; i < n; i++) { if (left-- <= 0) { left = 40 + Math.floor(rnd() * 200); drift = [0.0002, -0.0002, 0][Math.floor(rnd() * 3)]; }
      const vol = 0.0012 * (1 + 0.6 * Math.sin(i / 144)), ret = drift + vol * g(), o = p; p *= Math.exp(ret); const w = Math.abs(g()) * vol * p;
      D.t.push(t0 + i * st); D.o.push(o); D.c.push(p); D.h.push(Math.max(o, p) + w); D.l.push(Math.min(o, p) - w); D.v.push(Math.exp(8 + 0.5 * g()) * (1 + 300 * Math.abs(ret))); }
    return D; }

  return { prepare, signals, backtest, metrics, optimize, synthetic, cfgFor, DEF, MARKETS, NAMES, SCHOOLS: Object.keys(S) };
})();
if (typeof module !== "undefined") module.exports = SE;
