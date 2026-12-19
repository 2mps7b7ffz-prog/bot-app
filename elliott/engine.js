// محرك موجات إليوت — يعمل في التطبيق وعلى GitHub بنفس المنطق.
// 1) ZigZag مبني على ATR يحدد القمم والقيعان المؤكدة (لا ينظر للمستقبل: القمة تُعتمد فقط بعد ارتداد السعر عنها).
// 2) يبحث عند كل قاع/قمة جديدة عن ثلاثة نماذج إليوت مع الاتجاه فقط:
//    W3 = نهاية الموجة 2 ← دخول في الموجة 3 (الأقوى)، W5 = نهاية الموجة 4 ← دخول في الموجة 5، ABC = نهاية تصحيح زجزاج ← استئناف الاتجاه.
// 3) يتحقق من قواعد إليوت (الموجة 2 لا تتجاوز بداية 1، الموجة 4 لا تتداخل مع 1، الموجة 3 ليست الأقصر) ونسب فيبوناتشي.
// 4) أدوات تأكيد: اتجاه 4 ساعات و EMA200، منطقة فيبوناتشي الذهبية، دايفرجنس RSI، زخم MACD، حجم التداول، العائد للمخاطرة.
const EW = (() => {
  const ema = (a, n) => { const k = 2 / (n + 1), o = new Array(a.length); let p = a[0]; for (let i = 0; i < a.length; i++) { p = i ? a[i] * k + p * (1 - k) : a[i]; o[i] = p; } return o; };
  const rma = (a, n) => { const o = new Array(a.length); let p = 0; for (let i = 0; i < a.length; i++) { p = i < n ? (p * i + a[i]) / (i + 1) : (p * (n - 1) + a[i]) / n; o[i] = p; } return o; };
  const sma = (a, n) => { const o = new Array(a.length); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; o[i] = s / Math.min(i + 1, n); } return o; };
  function atr(D, n = 14) { const tr = D.c.map((c, i) => i ? Math.max(D.h[i] - D.l[i], Math.abs(D.h[i] - D.c[i - 1]), Math.abs(D.l[i] - D.c[i - 1])) : D.h[i] - D.l[i]); return rma(tr, n); }
  function rsi(c, n = 14) { const up = [0], dn = [0]; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; up.push(Math.max(d, 0)); dn.push(Math.max(-d, 0)); }
    const u = rma(up, n), d = rma(dn, n); return u.map((x, i) => d[i] === 0 ? 100 : 100 - 100 / (1 + x / d[i])); }

  const NAMES = { W3: "بداية الموجة 3", W5: "بداية الموجة 5", ABC: "نهاية التصحيح ABC" };
  const DEF = { tfMin: 60, zz: 2.5, minScore: 60, maxBars: 120, buf: 0.25, cost_pct: 0.03 };
  const MARKETS = {
    XAU: { name: "الذهب", tv: "OANDA:XAUUSD", cost_pct: 0.03 }, XAG: { name: "الفضة", tv: "OANDA:XAGUSD", cost_pct: 0.05 },
    OIL: { name: "النفط", tv: "TVC:USOIL", cost_pct: 0.05 }, BTC: { name: "بيتكوين", tv: "BINANCE:BTCUSDT", cost_pct: 0.1 },
    NAS: { name: "ناسداك", tv: "OANDA:NAS100USD", cost_pct: 0.02 }, DOW: { name: "داو جونز", tv: "OANDA:US30USD", cost_pct: 0.02 } };

  // اتجاه الإطار الأعلى (4 ساعات) مبني فقط من شموع 4 ساعات مكتملة عند كل شمعة ساعة
  function htfTrend(D, tfMin, hMin = 240) {
    const H = hMin * 60e3, n = D.c.length, out = new Array(n).fill(0); if (tfMin >= hMin) return out;
    const closes = []; let b = null, last = 0, e21 = null, e55 = null; const k21 = 2 / 22, k55 = 2 / 56;
    for (let i = 0; i < n; i++) {
      const bk = Math.floor(D.t[i] / H);
      if (b !== null && bk !== b) { closes.push(last); e21 = e21 === null ? last : last * k21 + e21 * (1 - k21); e55 = e55 === null ? last : last * k55 + e55 * (1 - k55); }
      b = bk; last = D.c[i];
      // اكتملت شمعة 4 ساعات الحالية مع إغلاق هذه الشمعة؟
      let a = e21, s = e55; if ((bk + 1) * H <= D.t[i] + tfMin * 60e3) { a = a === null ? last : last * k21 + a * (1 - k21); s = s === null ? last : last * k55 + s * (1 - k55); }
      out[i] = closes.length < 30 ? 0 : a > s ? 1 : a < s ? -1 : 0;
    }
    return out;
  }

  function prepare(D, cfg = DEF) {
    const A = atr(D), R = rsi(D.c), e12 = ema(D.c, 12), e26 = ema(D.c, 26), macd = e12.map((x, i) => x - e26[i]), sig = ema(macd, 9),
      hist = macd.map((x, i) => x - sig[i]), e200 = ema(D.c, 200), vma = sma(D.v, 20), htf = htfTrend(D, cfg.tfMin);
    const hasVol = D.v.some(x => x > 0);
    // ZigZag: كل قمة/قاع يحمل c = الشمعة التي تأكد عندها
    const P = [], n = D.c.length; let dir = 0, hi = 0, lo = 0, ext = 0;
    for (let i = 1; i < n; i++) {
      const k = cfg.zz;
      if (dir === 0) { if (D.h[i] > D.h[hi]) hi = i; if (D.l[i] < D.l[lo]) lo = i;
        if (hi < i && D.h[hi] - D.l[i] >= k * A[hi]) { P.push({ t: "H", i: hi, p: D.h[hi], c: i }); dir = -1; ext = i; for (let j = hi + 1; j <= i; j++) if (D.l[j] < D.l[ext]) ext = j; }
        else if (lo < i && D.h[i] - D.l[lo] >= k * A[lo]) { P.push({ t: "L", i: lo, p: D.l[lo], c: i }); dir = 1; ext = i; for (let j = lo + 1; j <= i; j++) if (D.h[j] > D.h[ext]) ext = j; }
        continue; }
      if (dir === 1) { if (D.h[i] >= D.h[ext]) ext = i;
        else if (D.h[ext] - D.l[i] >= k * A[ext]) { const pi = ext; P.push({ t: "H", i: pi, p: D.h[pi], c: i }); dir = -1; ext = i; for (let j = pi + 1; j <= i; j++) if (D.l[j] < D.l[ext]) ext = j; } }
      else { if (D.l[i] <= D.l[ext]) ext = i;
        else if (D.h[i] - D.l[ext] >= k * A[ext]) { const pi = ext; P.push({ t: "L", i: pi, p: D.l[pi], c: i }); dir = 1; ext = i; for (let j = pi + 1; j <= i; j++) if (D.h[j] > D.h[ext]) ext = j; } }
    }
    return { D, A, R, hist, e200, vma, htf, hasVol, P, open: dir ? { t: dir > 0 ? "H" : "L", i: ext, p: dir > 0 ? D.h[ext] : D.l[ext] } : null, cfg };
  }

  const inR = (x, a, b) => x >= a && x <= b;
  // يُستدعى عند الشمعة i التي تأكد عندها آخر قمة/قاع (Q = القمم والقيعان المؤكدة حتى i)
  function detect(X, Q, i) {
    const { D, A, R, hist, e200, vma, htf, hasVol, cfg } = X, L = Q.length, last = Q[L - 1], d = last.t === "L" ? 1 : -1;
    const tr = htf[i], trend1 = D.c[i] > e200[i] ? 1 : D.c[i] < e200[i] ? -1 : 0;
    if (tr !== d || trend1 !== d) return null;                              // مع الاتجاه فقط: 4 ساعات + EMA200
    const v = k => d * Q[L - 1 - k].p;                                     // أسعار موجهة: في البيع نقلب الإشارة لنفس القواعد
    const a = A[i], cands = [];
    if (L >= 5) { // W5: 0-1-2-3-4
      const p0 = v(4), p1 = v(3), p2 = v(2), p3 = v(1), p4 = v(0), W1 = p1 - p0, W3 = p3 - p2, r2 = (p1 - p2) / W1, r4 = (p3 - p4) / W3;
      if (W1 > 0 && W3 > 0 && p2 > p0 && p3 > p1 && p4 > p1 && inR(r2, 0.236, 0.886) && inR(r4, 0.236, 0.618)) {
        let t = [p4 + 0.618 * W1, p4 + W1, p4 + 0.618 * (p3 - p0)].sort((x, y) => x - y); if (W3 < W1) t = t.map(x => Math.min(x, p4 + W3 * 0.98));
        cands.push({ type: "W5", piv: [4, 3, 2, 1, 0], labels: ["0", "1", "2", "3", "4"], retr: r4, sl: p4 - cfg.buf * a, tps: t, alt: (r2 > 0.5) !== (r4 > 0.382) }); }
    }
    if (L >= 5) { // ABC: نهاية تصحيح زجزاج بعد دافعة
      const o = v(4), s = v(3), A_ = v(2), B = v(1), C = v(0), I = s - o, rB = (B - A_) / (s - A_), cl = (B - C) / (s - A_), rI = (s - C) / I;
      if (I > 0 && A_ < s && B > A_ && B < s && C < A_ && C > o && inR(rB, 0.382, 0.886) && inR(cl, 0.618, 1.618) && inR(rI, 0.382, 0.786))
        cands.push({ type: "ABC", piv: [4, 3, 2, 1, 0], labels: ["", "", "A", "B", "C"], retr: rI, sl: C - cfg.buf * a, tps: [B, s, C + I] }); }
    if (L >= 4) { // W3: 0-1-2 بعد كسر هيكل (الموجة 1 تتجاوز القمة السابقة)
      const pb = v(3), p0 = v(2), p1 = v(1), p2 = v(0), W1 = p1 - p0, r = (p1 - p2) / W1;
      if (W1 > 0 && p1 > pb && p2 > p0 && inR(r, 0.382, 0.886))
        cands.push({ type: "W3", piv: [2, 1, 0], labels: ["0", "1", "2"], retr: r, sl: p2 - cfg.buf * a, tps: [p2 + W1, p2 + 1.618 * W1, p2 + 2.618 * W1] }); }
    const e = d * D.c[i]; let best = null;
    for (const s of cands) {
      const risk = e - s.sl; if (risk <= 0.2 * a || risk > 6 * a) continue;
      // الهدف 1 = 1R (جني جزئي ونقل الوقف للدخول)، والهدفان 2 و3 = أهداف إليوت/فيبوناتشي للموجة
      const ew = s.tps.filter(x => x >= e + 1.2 * risk).sort((x, y) => x - y); if (!ew.length) continue;
      if (ew.length < 2) ew.push(ew[0] + Math.max(risk, ew[0] - e - risk));
      const tps = [e + risk, ew[0], ew[1]], rr2 = (tps[1] - e) / risk;
      // التقييم (0-100)
      const prev = Q[L - 3], sc = [["الاتجاه: 4 ساعات + EMA200", 30]];
      if (inR(s.retr, 0.5, 0.667)) sc.push(["منطقة فيبوناتشي الذهبية " + s.retr.toFixed(3), 20]); else if (inR(s.retr, 0.382, 0.786)) sc.push(["تصحيح فيبوناتشي " + s.retr.toFixed(3), 10]);
      const rNow = R[last.i], rPrev = R[prev.i], pNow = d * last.p, pPrev = d * prev.p, rN = d > 0 ? rNow : 100 - rNow, rP = d > 0 ? rPrev : 100 - rPrev;
      if ((pNow < pPrev && rN > rP) || (pNow > pPrev && rN < rP)) sc.push([(pNow < pPrev ? "دايفرجنس" : "دايفرجنس مخفي") + " RSI", 15]);
      if (d * hist[i] > d * hist[i - 1] && d * hist[i] > d * hist[last.i]) sc.push(["زخم MACD يتحول مع الاتجاه", 10]);
      if (hasVol && D.v[i] > vma[i]) sc.push(["حجم تداول أعلى من المتوسط", 10]);
      if (rr2 >= 2.5) sc.push(["العائد للمخاطرة " + rr2.toFixed(1), 15]); else if (rr2 >= 1.8) sc.push(["العائد للمخاطرة " + rr2.toFixed(1), 8]);
      if (s.alt) sc.push(["تناوب الموجتين 2 و4", 0]);
      const score = sc.reduce((x, y) => x + y[1], 0), o = { ...s, tps, d, score, why: sc, risk };
      if (!best || o.score > best.score || (o.score === best.score && s.type === "W5")) best = o;
    }
    if (!best || best.score < cfg.minScore) return null;
    const un = x => d * x;
    return { i, t: D.t[i], d, type: best.type, name: NAMES[best.type], score: best.score, why: best.why.map(x => x[0]),
      en: D.c[i], sl: un(best.sl), tps: best.tps.map(un), atr: a,
      waves: best.piv.map((k, j) => ({ i: Q[L - 1 - k].i, p: Q[L - 1 - k].p, l: best.labels[j] })) };
  }

  // كل الإشارات تاريخياً (بلا نظر للمستقبل)
  function scan(X) { const out = []; let q = 0; const Q = [];
    for (let i = 0; i < X.D.c.length; i++) { let nw = false; while (q < X.P.length && X.P[q].c === i) { Q.push(X.P[q++]); nw = true; }
      if (nw && Q.length >= 4) { const s = detect(X, Q, i); if (s) out.push(s); } }
    return out; }

  // إدارة الصفقة: ثلث عند كل هدف، الوقف إلى الدخول بعد الهدف 1 وإلى الهدف 1 بعد الهدف 2
  function follow(D, s, maxBars = DEF.maxBars, to = D.c.length - 1) {
    const d = s.d, e = s.en, risk = Math.abs(e - s.sl); let sl = s.sl, hit = 0, R = 0, j = s.i + 1, end = null;
    for (; j <= to; j++) {
      if (d * (d > 0 ? D.l[j] : D.h[j]) <= d * sl) { R += (3 - hit) / 3 * d * (sl - e) / risk; end = hit ? (hit >= 2 ? "tp1s" : "be") : "sl"; break; }
      while (hit < 3 && d * (d > 0 ? D.h[j] : D.l[j]) >= d * s.tps[hit]) { R += d * (s.tps[hit] - e) / risk / 3; hit++; sl = hit === 1 ? e : s.tps[hit - 2]; }
      if (hit === 3) { end = "tp3"; break; }
      if (j - s.i >= maxBars) { R += (3 - hit) / 3 * d * (D.c[j] - e) / risk; end = "time"; break; }
    }
    return { hit, R, end, j: Math.min(j, to), open: !end, live: !end ? (3 - hit) / 3 * d * (D.c[to] - e) / risk + R : null };
  }

  function backtest(X, sigs = scan(X), cost_pct = X.cfg.cost_pct) {
    const D = X.D, T = []; let busy = -1;
    for (const s of sigs) { if (s.i <= busy) continue; const f = follow(D, s, X.cfg.maxBars); if (f.open) { busy = Infinity; continue; }
      const c = cost_pct / 100 * s.en * 2 / Math.abs(s.en - s.sl); T.push({ ...s, ...f, R: f.R - c }); busy = f.j; }
    return T;
  }
  function stats(T) { const n = T.length; if (!n) return { n: 0 };
    const w = T.filter(t => t.R > 0), g = w.reduce((a, t) => a + t.R, 0), l = -T.filter(t => t.R <= 0).reduce((a, t) => a + t.R, 0);
    let eq = 0, pk = 0, dd = 0; for (const t of T) { eq += t.R; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
    return { n, win: +(100 * w.length / n).toFixed(1), tp1: +(100 * T.filter(t => t.hit >= 1).length / n).toFixed(1), pf: l ? +(g / l).toFixed(2) : 99,
      avgR: +(eq / n).toFixed(3), totR: +eq.toFixed(1), ddR: +dd.toFixed(1) }; }

  // عدّ الموجات الحالي للعرض: آخر 6 قمم/قيعان + الامتداد غير المؤكد
  function count(X) { const P = X.P.slice(-6); if (X.open) P.push({ ...X.open, open: true }); return P; }

  return { prepare, detect, scan, follow, backtest, stats, count, ema, atr, rsi, NAMES, DEF, MARKETS };
})();
if (typeof module !== "undefined") module.exports = EW;
