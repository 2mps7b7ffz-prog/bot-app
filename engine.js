// محرّك البوت (نسخة JavaScript مطابقة لنسخة Python): مؤشرات + 9 مدارس + توافق + باكتست + تحسين
"use strict";
const E = (() => {
  const N = NaN, isn = Number.isNaN;
  const map = (n, f) => { const o = new Array(n); for (let i = 0; i < n; i++) o[i] = f(i); return o; };

  // ===== مؤشرات =====
  function ewm(a, alpha) { const o = new Array(a.length); let p = N;
    for (let i = 0; i < a.length; i++) { const x = a[i];
      if (isn(p)) p = x; else if (!isn(x)) p = alpha * x + (1 - alpha) * p; o[i] = p; } return o; }
  const ema = (a, n) => ewm(a, 2 / (n + 1));
  const rma = (a, n) => ewm(a, 1 / n);
  function roll(a, n, f) { return map(a.length, i => { if (i < n - 1) return N;
    const w = a.slice(i - n + 1, i + 1); return w.some(isn) ? N : f(w); }); }
  const sum = w => w.reduce((s, x) => s + x, 0);
  const mean = w => sum(w) / w.length;
  const std = w => { const m = mean(w); return Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (w.length - 1)); };
  const max = w => Math.max(...w), min = w => Math.min(...w);
  const sma = (a, n) => roll(a, n, mean);
  const rmax = (a, n) => roll(a, n, max), rmin = (a, n) => roll(a, n, min);
  const shift = (a, k) => map(a.length, i => (i - k >= 0 && i - k < a.length) ? a[i - k] : N);
  const ffill = a => { let p = N; return a.map(x => (isn(x) ? p : (p = x))); };
  const sign = x => isn(x) ? N : (x > 0 ? 1 : x < 0 ? -1 : 0);
  const clip = a => a.map(x => isn(x) ? 0 : Math.max(-1, Math.min(1, x)));
  function quantile(w, q) { const s = [...w].sort((a, b) => a - b), p = (s.length - 1) * q,
    lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); }

  function rsi(c, n = 14) { const up = [], dn = [];
    for (let i = 0; i < c.length; i++) { const d = i ? c[i] - c[i - 1] : N;
      up.push(isn(d) ? N : Math.max(d, 0)); dn.push(isn(d) ? N : Math.max(-d, 0)); }
    const u = rma(up, n), d = rma(dn, n);
    return u.map((x, i) => { if (isn(x) || isn(d[i]) || d[i] === 0) return 50; return 100 - 100 / (1 + x / d[i]); }); }
  function macdHist(c) { const f = ema(c, 12), s = ema(c, 26), l = f.map((x, i) => x - s[i]), g = ema(l, 9);
    return l.map((x, i) => x - g[i]); }
  function tr(D) { return map(D.c.length, i => { const hl = D.h[i] - D.l[i]; if (!i) return hl;
    const pc = D.c[i - 1]; return Math.max(hl, Math.abs(D.h[i] - pc), Math.abs(D.l[i] - pc)); }); }
  const atr = (D, n = 14) => rma(tr(D), n);
  function adx(D, n = 14) {
    const pdm = [], mdm = [];
    for (let i = 0; i < D.c.length; i++) { const up = i ? D.h[i] - D.h[i - 1] : N, dn = i ? D.l[i - 1] - D.l[i] : N;
      pdm.push(up > dn && up > 0 ? up : 0); mdm.push(dn > up && dn > 0 ? dn : 0); }
    const t = rma(tr(D), n), p = rma(pdm, n).map((x, i) => 100 * x / t[i]), m = rma(mdm, n).map((x, i) => 100 * x / t[i]);
    const dx = p.map((x, i) => (x + m[i]) === 0 ? N : 100 * Math.abs(x - m[i]) / (x + m[i]));
    return rma(dx, n).map(x => isn(x) ? 0 : x); }
  function stoch(D, n = 14, d = 3) { const ll = rmin(D.l, n), hh = rmax(D.h, n);
    const k = D.c.map((c, i) => { const r = hh[i] - ll[i]; return (isn(r) || r === 0) ? N : 100 * (c - ll[i]) / r; });
    const kd = sma(k, d); return [k.map(x => isn(x) ? 50 : x), kd.map(x => isn(x) ? 50 : x)]; }
  function supertrend(D, n = 10, mult = 3) {
    const a = atr(D, n), L = D.c.length, dir = new Array(L).fill(1);
    const up = map(L, i => (D.h[i] + D.l[i]) / 2 + mult * a[i]), lo = map(L, i => (D.h[i] + D.l[i]) / 2 - mult * a[i]);
    const fu = [...up], fl = [...lo];
    for (let i = 1; i < L; i++) {
      fu[i] = (up[i] < fu[i - 1] || D.c[i - 1] > fu[i - 1]) ? up[i] : fu[i - 1];
      fl[i] = (lo[i] > fl[i - 1] || D.c[i - 1] < fl[i - 1]) ? lo[i] : fl[i - 1];
      dir[i] = D.c[i] > fu[i - 1] ? 1 : D.c[i] < fl[i - 1] ? -1 : dir[i - 1]; }
    return dir; }
  function swings(D, left = 3, right = 3) { const w = left + right + 1, L = D.c.length, sh = new Array(L).fill(N), sl = new Array(L).fill(N);
    for (let i = 0; i < L; i++) { const s = i - right, a = s - left, b = s + right; if (a < 0 || b >= L) continue;
      const hw = D.h.slice(a, b + 1), lw = D.l.slice(a, b + 1);
      if (D.h[s] === max(hw)) sh[i] = D.h[s]; if (D.l[s] === min(lw)) sl[i] = D.l[s]; }
    return [sh, sl]; }
  function prevSwing(s) { const o = new Array(s.length).fill(N); let last = N, prev = N;
    for (let i = 0; i < s.length; i++) { if (!isn(s[i])) { prev = last; last = s[i]; } o[i] = prev; } return o; }

  // ===== المدارس التسع =====
  const S = {
    classic_trend(D) { const c = D.c, e20 = ema(c, 20), e50 = ema(c, 50), e200 = ema(c, 200), a = D.adx;
      return clip(c.map((x, i) => { const st = a[i] > 20 ? Math.min(a[i] / 40, 1) : 0;
        if (e20[i] > e50[i] && e50[i] > e200[i] && x > e20[i]) return st;
        if (e20[i] < e50[i] && e50[i] < e200[i] && x < e20[i]) return -st; return 0; })); },
    momentum(D) { const h = D.hist, r = D.rsi;
      return clip(h.map((x, i) => { const rising = i > 0 && x > h[i - 1];
        if (x > 0 && rising && r[i] >= 50 && r[i] <= 70) return 1;
        if (x < 0 && !rising && r[i] >= 30 && r[i] <= 50) return -1; return 0; })); },
    mean_reversion(D) { const c = D.c, mid = sma(c, 20), sd = roll(c, 20, std), [k, d] = stoch(D);
      return clip(c.map((_, i) => { if (!(D.adx[i] < 20)) return 0; const up = mid[i] + 2 * sd[i], lo = mid[i] - 2 * sd[i];
        if (D.l[i] <= lo && D.rsi[i] < 35 && k[i] > d[i]) return 1;
        if (D.h[i] >= up && D.rsi[i] > 65 && k[i] < d[i]) return -1; return 0; })); },
    smc_ict(D) { const [sh, sl] = swings(D), lh = ffill(sh), ll = ffill(sl), ph = prevSwing(sh), pl = prevSwing(sl);
      const c = D.c, L = c.length, hh = rmax(D.h, 50), lw = rmin(D.l, 50);
      const bf = map(L, i => (i >= 2 && D.l[i] > D.h[i - 2]) ? 1 : 0), sf = map(L, i => (i >= 2 && D.h[i] < D.l[i - 2]) ? 1 : 0);
      const win = (a, i) => (i < 4 ? 0 : Math.max(...a.slice(i - 4, i + 1)));
      return clip(map(L, i => {
        const st = (lh[i] > ph[i] && ll[i] > pl[i]) ? 1 : (lh[i] < ph[i] && ll[i] < pl[i]) ? -1 : 0;
        const bos = c[i] > lh[i] ? 1 : c[i] < ll[i] ? -1 : 0;
        let s = 0.5 * st + 0.3 * bos + 0.2 * (win(bf, i) - win(sf, i));
        const r = hh[i] - lw[i], pos = (isn(r) || r === 0) ? N : (c[i] - lw[i]) / r;
        if (s > 0 && !(pos < 0.5) && bos <= 0) s *= 0.5;
        if (s < 0 && !(pos > 0.5) && bos >= 0) s *= 0.5; return s; })); },
    price_action(D) { const { o, h, l, c } = D, L = c.length, lo20 = shift(rmin(l, 20), 1), hi20 = shift(rmax(h, 20), 1);
      return clip(map(L, i => { if (!i) return 0; const body = Math.abs(c[i] - o[i]), rng = h[i] - l[i];
        const lw = Math.min(o[i], c[i]) - l[i], uw = h[i] - Math.max(o[i], c[i]);
        const be = c[i] > o[i] && c[i - 1] < o[i - 1] && c[i] > o[i - 1] && o[i] < c[i - 1];
        const se = c[i] < o[i] && c[i - 1] > o[i - 1] && c[i] < o[i - 1] && o[i] > c[i - 1];
        const bp = lw > 2 * body && rng > 0 && lw / rng > 0.6, sp = uw > 2 * body && rng > 0 && uw / rng > 0.6;
        if ((be || bp) && l[i] <= lo20[i] * 1.002) return 1;
        if ((se || sp) && h[i] >= hi20[i] * 0.998) return -1; return 0; })); },
    ichimoku(D) { const { h, l, c } = D, mid = n => rmax(h, n).map((x, i) => (x + rmin(l, n)[i]) / 2);
      const t = mid(9), k = mid(26), a = shift(t.map((x, i) => (x + k[i]) / 2), 26), b = shift(mid(52), 26);
      return clip(c.map((x, i) => { if (isn(a[i]) || isn(b[i])) return 0; const top = Math.max(a[i], b[i]), bot = Math.min(a[i], b[i]);
        return (x > top ? 0.6 : x < bot ? -0.6 : 0) + (t[i] > k[i] ? 0.4 : -0.4); })); },
    volume_flow(D) { const { h, l, c, v } = D, L = c.length, obv = new Array(L); let s = 0;
      for (let i = 0; i < L; i++) { if (i) s += sign(c[i] - c[i - 1]) * v[i]; obv[i] = s; }
      const tpv = map(L, i => (h[i] + l[i] + c[i]) / 3 * v[i]), a = roll(tpv, 50, sum), b = roll(v, 50, sum);
      return clip(map(L, i => i < 10 ? N : 0.5 * sign(obv[i] - obv[i - 10]) + 0.5 * sign(c[i] - a[i] / b[i]))); },
    supertrend(D) { return clip(supertrend(D)); },
    dow_theory(D) { const c = D.c, hh = rmax(D.h, 100), ll = rmin(D.l, 100), e = ema(c, 100);
      return clip(c.map((x, i) => i < 20 ? N : 0.5 * sign(x - (hh[i] + ll[i]) / 2) + 0.5 * sign(e[i] - e[i - 20]))); },
  };
  const NAMES = { classic_trend: "الكلاسيكية (المتوسطات + ADX)", momentum: "الزخم (MACD + RSI)", mean_reversion: "الارتداد للمتوسط",
    smc_ict: "SMC / ICT", price_action: "حركة السعر", ichimoku: "إيشيموكو", volume_flow: "الحجم (OBV + VWAP)",
    supertrend: "سوبرترند", dow_theory: "نظرية داو" };

  function htfTrend(D, f) { const L = D.c.length, G = Math.ceil(L / f), H = { o: [], h: [], l: [], c: [], v: [] };
    for (let g = 0; g < G; g++) { const a = g * f, b = Math.min(L, a + f);
      H.o.push(D.o[a]); H.h.push(max(D.h.slice(a, b))); H.l.push(min(D.l.slice(a, b))); H.c.push(D.c[b - 1]); H.v.push(sum(D.v.slice(a, b))); }
    const e = ema(H.c, 50), st = supertrend(H);
    const t = H.c.map((x, i) => (x > e[i] && st[i] > 0) ? 1 : (x < e[i] && st[i] < 0) ? -1 : 0);
    return map(L, i => { const g = Math.floor(i / f); return g ? t[g - 1] : 0; }); }

  // الجزء الثقيل (الأصوات) يُحسب مرة واحدة، والإشارات تُشتق منه حسب الإعدادات
  function prepare(D, cfg) {
    D.adx = adx(D); D.rsi = rsi(D.c); D.hist = macdHist(D.c);
    const votes = {}; for (const k in S) votes[k] = S[k](D);
    const A = atr(D), L = D.c.length, ap = A.map((x, i) => x / D.c[i]);
    const ok = map(L, i => { if (i < 199) return false; const w = ap.slice(i - 199, i + 1);
      return ap[i] >= quantile(w, 0.1) && ap[i] <= quantile(w, 0.95); });
    return { D, votes, atr: A, volOk: ok, htf: htfTrend(D, cfg.htf_factor || 4) }; }

  function signals(P, cfg) {
    const ks = Object.keys(cfg.weights).filter(k => cfg.weights[k] > 0), W = sum(ks.map(k => cfg.weights[k])), L = P.D.c.length;
    const score = new Array(L), raw = new Array(L), sig = new Array(L).fill(0), al = [], as = [];
    for (let i = 0; i < L; i++) { let s = 0, a = 0, b = 0;
      for (const k of ks) { const v = P.votes[k][i]; s += v * cfg.weights[k]; if (v > 0.25) a++; if (v < -0.25) b++; }
      score[i] = W ? s / W : 0; al.push(a); as.push(b);
      let lg = score[i] >= cfg.threshold && a >= cfg.min_agree && b <= cfg.max_opposing && P.volOk[i];
      let sh = score[i] <= -cfg.threshold && b >= cfg.min_agree && a <= cfg.max_opposing && P.volOk[i];
      if (cfg.use_htf_filter) { lg = lg && P.htf[i] > 0; sh = sh && P.htf[i] < 0; }
      raw[i] = lg ? 1 : sh ? -1 : 0;
      sig[i] = (raw[i] !== 0 && (i === 0 || raw[i - 1] !== raw[i])) ? raw[i] : 0; }
    return { score, sig, raw, agreeL: al, agreeS: as }; }

  function backtest(P, cfg, capital = 10000, from = 1) {
    const r = cfg.risk, D = P.D, { sig } = signals(P, cfg), fee = r.fee_pct / 100, slip = r.slippage_pct / 100;
    let eq = capital, pos = null, dayPnl = 0, day = null; const trades = [], curve = [];
    for (let i = Math.max(1, from); i < D.c.length; i++) {
      const dd = new Date(D.t[i]).toISOString().slice(0, 10); if (dd !== day) { day = dd; dayPnl = 0; }
      if (pos) { const d = pos.dir;
        if (r.breakeven_at_r && !pos.be) { const tg = pos.entry + d * pos.risk * r.breakeven_at_r;
          if ((d === 1 && D.h[i] >= tg) || (d === -1 && D.l[i] <= tg)) { pos.sl = pos.entry; pos.be = true; } }
        const hs = d === 1 ? D.l[i] <= pos.sl : D.h[i] >= pos.sl, ht = d === 1 ? D.h[i] >= pos.tp : D.l[i] <= pos.tp;
        let x = null, why;
        if (hs) { x = pos.sl; why = pos.be ? "BE" : "SL"; } else if (ht) { x = pos.tp; why = "TP"; }
        else if (i - pos.i >= r.max_bars_in_trade) { x = D.c[i]; why = "TIME"; }
        if (x !== null) { x *= (1 - d * slip);
          const pnl = d * (x - pos.entry) * pos.qty - fee * pos.qty * (x + pos.entry); eq += pnl; dayPnl += pnl;
          trades.push({ t0: D.t[pos.i], t1: D.t[i], dir: d, entry: pos.entry, exit: x, pnl, r: pnl / pos.rc, why }); pos = null; } }
      const stop = dayPnl <= -eq * r.max_daily_loss_pct / 100;
      if (!pos && sig[i - 1] !== 0 && !stop && !isn(P.atr[i - 1])) { const d = sig[i - 1], en = D.o[i] * (1 + d * slip),
        sd = P.atr[i - 1] * r.atr_sl_mult, rc = eq * r.risk_per_trade_pct / 100, qty = Math.min(rc / sd, eq * r.max_leverage / en);
        pos = { dir: d, entry: en, sl: en - d * sd, tp: en + d * sd * r.reward_risk, qty, risk: sd, rc: qty * sd, i, be: false }; }
      curve.push({ t: D.t[i], eq }); }
    return { trades, curve, open: pos }; }

  function metrics(res, capital = 10000) {
    const T = res.trades; if (!T.length) return { trades: 0, win_rate: 0, profit_factor: 0, return_pct: 0, max_dd_pct: 0, expectancy_r: 0 };
    const w = T.filter(t => t.pnl > 0), lo = T.filter(t => t.pnl <= 0), gp = sum(w.map(t => t.pnl)), gl = -sum(lo.map(t => t.pnl));
    let pk = -Infinity, dd = 0; for (const p of res.curve) { pk = Math.max(pk, p.eq); dd = Math.min(dd, p.eq / pk - 1); }
    const rd = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
    return { trades: T.length, win_rate: rd(100 * w.length / T.length, 1), profit_factor: gl > 0 ? rd(gp / gl, 2) : Infinity,
      return_pct: rd(100 * (res.curve.at(-1).eq / capital - 1), 2), max_dd_pct: rd(dd * 100, 2),
      expectancy_r: rd(mean(T.map(t => t.r)), 3) }; }

  const GRID = { threshold: [0.25, 0.35, 0.45], min_agree: [3, 4, 5], reward_risk: [1.5, 2, 2.5], atr_sl_mult: [1.5, 2] };
  function optimize(P, cfg, trainFrac = 0.7) {
    const L = P.D.c.length, split = Math.floor(L * trainFrac);
    const sub = (a, b) => { const D = {}; for (const k of ["t", "o", "h", "l", "c", "v"]) D[k] = P.D[k].slice(a, b);
      const Q = { D, atr: P.atr.slice(a, b), volOk: P.volOk.slice(a, b), htf: P.htf.slice(a, b), votes: {} };
      for (const k in P.votes) Q.votes[k] = P.votes[k].slice(a, b); return Q; };
    // المؤشرات محسوبة على كامل الماضي (بدون مستقبل)، لذا نقطع النتائج فقط
    const train = sub(0, split), test = sub(Math.max(0, split - 300), L), testFrom = Math.min(300, split);
    const score = m => (m.trades < 15 || m.profit_factor < 1) ? -1e9 : m.expectancy_r * Math.sqrt(m.trades) + m.max_dd_pct / 20;
    let best = null, bs = -1e18, bm;
    for (const th of GRID.threshold) for (const ma of GRID.min_agree) for (const rr of GRID.reward_risk) for (const sl of GRID.atr_sl_mult) {
      const c = JSON.parse(JSON.stringify(cfg)); c.threshold = th; c.min_agree = ma; c.risk.reward_risk = rr; c.risk.atr_sl_mult = sl;
      const m = metrics(backtest(train, c)), s = score(m); if (s > bs) { bs = s; best = c; bm = m; } }
    if (bs <= -1e9) return { best: null };
    const oos = metrics(backtest(test, best, 10000, testFrom));
    const approved = oos.trades >= 5 && oos.profit_factor > 1.1 && oos.expectancy_r > 0;
    return { best, inSample: bm, oos, approved }; }

  function synthetic(n = 3000, seed = 7) { let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const D = { t: [], o: [], h: [], l: [], c: [], v: [] }; let p = 60000, drift = 0, left = 0; const t0 = Date.now() - n * 3600e3;
    for (let i = 0; i < n; i++) { if (left-- <= 0) { left = 150 + Math.floor(rnd() * 450); drift = [0.0006, -0.0006, 0][Math.floor(rnd() * 3)]; }
      const vol = 0.006 * (1 + 0.5 * Math.sin(i / 300)), ret = drift + vol * g(), o = p; p = p * Math.exp(ret);
      const w = Math.abs(g()) * vol * p; D.t.push(t0 + i * 3600e3); D.o.push(o); D.c.push(p);
      D.h.push(Math.max(o, p) + w); D.l.push(Math.min(o, p) - w); D.v.push(Math.exp(10 + 0.4 * g()) * (1 + 20 * Math.abs(ret))); }
    return D; }

  return { prepare, signals, backtest, metrics, optimize, synthetic, NAMES, SCHOOLS: Object.keys(S) };
})();
if (typeof module !== "undefined") module.exports = E;
