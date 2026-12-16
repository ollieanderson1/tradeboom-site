/* TradeBoom shared compute engine — used by the nightly Action and the admin page.
   Input: {trades, cashflows, priceDays, startDate}. Pure, no I/O. */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.TBCompute = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const GICS = ["Information Technology","Financials","Health Care","Consumer Discretionary","Communication Services","Industrials","Consumer Staples","Energy","Utilities","Real Estate","Materials"];
  const SP_WEIGHTS = {"Information Technology":35.0,"Financials":12.6,"Health Care":10.5,"Consumer Discretionary":9.8,"Communication Services":9.2,"Industrials":8.4,"Consumer Staples":5.2,"Energy":3.6,"Utilities":2.2,"Real Estate":1.9,"Materials":1.8}; // as of 2026-11-30 (Schwab)
  const INDEX_FUNDS = {VOO:1,SPY:1,IVV:1,VTI:1,SPLG:1,VT:1,SCHB:1,ITOT:1,QQQ:1,VUG:1,VOOG:1};
  const TICKER_SECTOR = {AAPL:"Information Technology",MSFT:"Information Technology",NVDA:"Information Technology",AVGO:"Information Technology",AMD:"Information Technology",ORCL:"Information Technology",CRM:"Information Technology",ADBE:"Information Technology",INTC:"Information Technology",CSCO:"Information Technology",IBM:"Information Technology",QCOM:"Information Technology",TXN:"Information Technology",MU:"Information Technology",PLTR:"Information Technology",SNOW:"Information Technology",SHOP:"Information Technology",SQ:"Information Technology",
  GOOGL:"Communication Services",GOOG:"Communication Services",META:"Communication Services",NFLX:"Communication Services",DIS:"Communication Services",TMUS:"Communication Services",VZ:"Communication Services",T:"Communication Services",SPOT:"Communication Services",RDDT:"Communication Services",
  AMZN:"Consumer Discretionary",TSLA:"Consumer Discretionary",HD:"Consumer Discretionary",MCD:"Consumer Discretionary",NKE:"Consumer Discretionary",SBUX:"Consumer Discretionary",LOW:"Consumer Discretionary",ABNB:"Consumer Discretionary",UBER:"Consumer Discretionary",LULU:"Consumer Discretionary",CMG:"Consumer Discretionary",
  JPM:"Financials",BAC:"Financials",WFC:"Financials",GS:"Financials",MS:"Financials",V:"Financials",MA:"Financials",AXP:"Financials",BLK:"Financials",SCHW:"Financials",C:"Financials",BRK:"Financials","BRK.B":"Financials",HOOD:"Financials",COIN:"Financials",PYPL:"Financials",SOFI:"Financials",
  UNH:"Health Care",JNJ:"Health Care",LLY:"Health Care",PFE:"Health Care",ABBV:"Health Care",MRK:"Health Care",TMO:"Health Care",ABT:"Health Care",CVS:"Health Care",HIMS:"Health Care",
  CAT:"Industrials",DE:"Industrials",BA:"Industrials",GE:"Industrials",HON:"Industrials",UPS:"Industrials",LMT:"Industrials",RTX:"Industrials",UNP:"Industrials",
  PG:"Consumer Staples",KO:"Consumer Staples",PEP:"Consumer Staples",COST:"Consumer Staples",WMT:"Consumer Staples",CL:"Consumer Staples",KR:"Consumer Staples",TGT:"Consumer Staples",
  XOM:"Energy",CVX:"Energy",COP:"Energy",SLB:"Energy",OXY:"Energy",
  NEE:"Utilities",DUK:"Utilities",SO:"Utilities",D:"Utilities",
  PLD:"Real Estate",AMT:"Real Estate",O:"Real Estate",SPG:"Real Estate",
  LIN:"Materials",SHW:"Materials",FCX:"Materials",NEM:"Materials",GOLD:"Materials"};

  /* Ollie's watchlist categories, each mapped to the S&P sectors it covers.
     Tech and AI split Information Technology between them (the S&P has no AI sector). */
  const BASKETS = [
    { name: "ETFs", gics: [] },
    { name: "Tech", gics: ["Information Technology"], pair: "it" },
    { name: "AI", gics: [], pair: "it" },
    { name: "Media / Entertainment", gics: ["Communication Services"] },
    { name: "Consumer", gics: ["Consumer Discretionary", "Consumer Staples"] },
    { name: "Healthcare / Biotech", gics: ["Health Care"] },
    { name: "Financials / Fintech", gics: ["Financials"] },
    { name: "Real Estate", gics: ["Real Estate"] },
    { name: "Industrials / Energy / Defense", gics: ["Industrials", "Energy", "Utilities"] },
    { name: "Metals / Resources", gics: ["Materials"] },
    { name: "Crypto", gics: [] },
    { name: "10-Baggers", gics: [] }
  ];
  const AI_TICKERS = {SMH:1,SOXX:1,NVDA:1,AMD:1,AVGO:1,PLTR:1,SMCI:1,MU:1,ARM:1,TSM:1,MRVL:1,ANET:1,VRT:1,AI:1,SOUN:1,CRWV:1,NBIS:1};
  const BASKET_TICKERS = {ARKK:"10-Baggers"};
  const SECTOR_BASKET = {"Index fund":"ETFs","Crypto":"Crypto","Communication Services":"Media / Entertainment",
    "Consumer Discretionary":"Consumer","Consumer Staples":"Consumer","Health Care":"Healthcare / Biotech",
    "Financials":"Financials / Fintech","Real Estate":"Real Estate","Industrials":"Industrials / Energy / Defense",
    "Energy":"Industrials / Energy / Defense","Utilities":"Industrials / Energy / Defense","Materials":"Metals / Resources"};
  function basketOf(tk, sector) {
    tk = (tk || "").toUpperCase();
    if (BASKET_TICKERS[tk]) return BASKET_TICKERS[tk];
    const sec = sector || sectorOf(tk);
    if (sec === "Information Technology") return AI_TICKERS[tk] ? "AI" : "Tech";
    return SECTOR_BASKET[sec] || "Other";
  }

  /* Sector ETFs: each one holds a single sector, so it counts fully in that sector
     (unlike broad index funds above, which spread across every sector). */
  const SECTOR_ETFS = {
    "Information Technology": ["XLK", "IGV", "SMH", "SOXX"],
    "Financials": ["XLF", "KRE"],
    "Health Care": ["XLV", "XBI"],
    "Consumer Discretionary": ["XLY"],
    "Communication Services": ["XLC"],
    "Industrials": ["XLI", "ITA"],
    "Consumer Staples": ["XLP"],
    "Energy": ["XLE"],
    "Utilities": ["XLU"],
    "Real Estate": ["XLRE", "VNQ"],
    "Materials": ["XLB", "GDX", "SIL", "COPX"],
    "Crypto": ["IBIT"]
  };
  for (const [sec, list] of Object.entries(SECTOR_ETFS)) for (const tk of list) TICKER_SECTOR[tk] = sec;

  function sectorOf(tk) { if (INDEX_FUNDS[tk]) return "Index fund"; return TICKER_SECTOR[tk] || ""; }

  function compute(input) {
    const START = input.startDate || "2027-01-01";
    const T = [...(input.trades || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
    const C = [...(input.cashflows || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
    const P = [...(input.priceDays || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
    const pos = {}, firstBuy = {}, realized = {};
    let cash = 0, uv = 100, lastVal = 0, shadowUnits = 0;
    const series = [];
    let spBase = null;
    const events = [];
    T.forEach(t => events.push({ d: t.date, k: "t", o: t }));
    C.forEach(c => events.push({ d: c.date, k: "c", o: c }));
    P.forEach(p => events.push({ d: p.date, k: "p", o: p }));
    events.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : ({ c: 0, t: 1, p: 2 }[a.k] - { c: 0, t: 1, p: 2 }[b.k])));
    let latestQuotes = {}, latestVoo = null, latestAdj = 1, asOf = null;
    const vooAt = d => { let v = null; for (const p of P) { if (p.date <= d && p.quotes && p.quotes.VOO) v = p.quotes.VOO; if (p.date > d) break; } return v; };
    for (const e of events) {
      if (e.k === "c") {
        const amt = e.o.amount; cash += amt;
        const vp = vooAt(e.d) || e.o.vooPrice || null;
        if (vp) shadowUnits += amt / vp; else e.o._noVoo = true;
        lastVal += amt;
      } else if (e.k === "t") {
        const t = e.o, tk = t.ticker, qty = t.shares, px = t.price;
        if (t.side === "buy") {
          pos[tk] = pos[tk] || { sh: 0, cost: 0 };
          pos[tk].sh += qty; pos[tk].cost += qty * px; cash -= qty * px;
          if (!(tk in firstBuy)) firstBuy[tk] = { date: t.date, px: px };
        } else {
          const p0 = pos[tk];
          if (p0 && p0.sh > 0) {
            const avg = p0.cost / p0.sh, sold = Math.min(qty, p0.sh);
            realized[tk] = (realized[tk] || 0) + sold * (px - avg);
            p0.sh -= sold; p0.cost -= sold * avg;
          }
          cash += qty * px;
        }
        latestQuotes[tk] = px;
      } else {
        latestQuotes = { ...latestQuotes, ...e.o.quotes };
        if (e.o.quotes && e.o.quotes.VOO) latestVoo = e.o.quotes.VOO;
        if (e.o.benchAdj) latestAdj = e.o.benchAdj;
        asOf = e.o.date;
        let val = cash;
        for (const tk in pos) { if (pos[tk].sh > 1e-9) { const q = latestQuotes[tk]; val += q != null ? pos[tk].sh * q : pos[tk].cost; } }
        if (e.d >= START) {
          if (lastVal > 0) uv = uv * (val / lastVal);
          lastVal = val;
          if (latestVoo) {
            if (spBase === null) spBase = { px: latestVoo, adj: latestAdj, uv: uv };
            const sp = 100 * ((latestVoo * latestAdj) / (spBase.px * spBase.adj)) - 100;
            const me = 100 * (uv / spBase.uv) - 100;
            series.push({ date: e.d, me: me, sp: sp });
          }
        } else { lastVal = val; }
      }
    }
    let value = cash; const holdings = [];
    for (const tk in pos) {
      const p0 = pos[tk];
      if (p0.sh > 1e-9) {
        const q = latestQuotes[tk] != null ? latestQuotes[tk] : p0.cost / p0.sh;
        value += p0.sh * q;
        const t0 = T.find(x => x.ticker === tk && x.side === "buy");
        holdings.push({ tk, sh: p0.sh, val: p0.sh * q, avg: p0.cost / p0.sh, px: q,
          ret: 100 * (q / (p0.cost / p0.sh)) - 100,
          tag: t0 ? t0.tag : (INDEX_FUNDS[tk] ? "index" : "active"),
          sector: (t0 && t0.sector) || sectorOf(tk) || "Other",
          basket: (t0 && t0.basket) || basketOf(tk, (t0 && t0.sector) || sectorOf(tk)) });
      }
    }
    if (cash > 0.005) holdings.push({ tk: "CASH", sh: 0, val: cash, avg: 0, px: 0, ret: 0, tag: "index", sector: "Cash", basket: "Cash" });
    holdings.sort((a, b) => b.val - a.val);
    const shadowVal = shadowUnits * (latestVoo || 0) * latestAdj;
    const last = series.length ? series[series.length - 1] : null;
    const picks = {};
    T.forEach(t => { if (t.tag === "active") picks[t.ticker] = picks[t.ticker] || { tk: t.ticker, note: t.note, first: t.date }; });
    const board = Object.values(picks).map(p => {
      const open = pos[p.tk] && pos[p.tk].sh > 1e-9;
      let ret;
      if (open) { const q = latestQuotes[p.tk], avg = pos[p.tk].cost / pos[p.tk].sh; ret = q != null ? 100 * (q / avg) - 100 : 0; }
      else {
        const spent = T.filter(t => t.ticker === p.tk && t.side === "buy").reduce((s, t) => s + t.shares * t.price, 0) || 1;
        ret = 100 * (realized[p.tk] || 0) / spent;
      }
      return { ...p, ret, open };
    }).sort((a, b) => b.ret - a.ret);
    return { series, holdings, value, shadowVal, last, asOf, board, T, C, cash };
  }

  /* Percent-only snapshot for the public site: no shares, no dollars, no cash amounts. */
  function sanitize(R) {
    return {
      updatedAt: new Date().toISOString(),
      asOf: R.asOf || null,
      series: R.series.map(p => ({ date: p.date, me: +p.me.toFixed(3), sp: +p.sp.toFixed(3) })),
      holdings: R.holdings.map(h => ({ tk: h.tk, sector: h.sector, basket: h.basket, tag: h.tag, w: +(R.value > 0 ? 100 * h.val / R.value : 0).toFixed(2), ret: +(h.ret || 0).toFixed(2) })),
      board: R.board.map(p => ({ tk: p.tk, note: p.note || "", ret: +(p.ret || 0).toFixed(2), open: !!p.open })),
      T: R.T.map(t => ({ date: t.date, side: t.side, ticker: t.ticker, price: t.price, tag: t.tag, note: t.note || "" })),
      C: R.C.map(c => ({ date: c.date, auto: !!c.auto }))
    };
  }

  return { GICS, SP_WEIGHTS, INDEX_FUNDS, TICKER_SECTOR, SECTOR_ETFS, BASKETS, sectorOf, basketOf, compute, sanitize };
});
