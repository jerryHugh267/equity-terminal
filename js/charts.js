/* =========================================================
 *  charts.js  —  纯 SVG 图表（零外部依赖）
 * ========================================================= */
(function (global) {
  'use strict';

  const C = {
    grid: '#1e2836', axis: '#5d6d80', txt: '#93a4b8',
    cyan: '#00d9ff', gold: '#f5b301', up: '#ff4d5e', down: '#00c176',
    bar: '#1f4e5f', bar2: '#2a6d84'
  };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function nice(v) {
    const a = Math.abs(v);
    if (a >= 1e12) return (v / 1e12).toFixed(1) + '万亿';
    if (a >= 1e8) return (v / 1e8).toFixed(0) + '亿';
    if (a >= 1e4) return (v / 1e4).toFixed(0) + '万';
    return v.toFixed(0);
  }

  /* ---------- 1. 营收 / 净利 柱状 + 增速折线 ---------- */
  function revenueChart(annual) {
    const data = annual.slice().reverse().filter(function (r) { return r.revenue !== null; });
    if (data.length < 2) return '<p class="na-tip">年度财务数据不足，无法绘制趋势图</p>';

    const W = 860, H = 300, P = { t: 26, r: 58, b: 42, l: 68 };
    const iw = W - P.l - P.r, ih = H - P.t - P.b;
    const maxV = Math.max.apply(null, data.map(function (d) {
      return Math.max(d.revenue || 0, d.netProfit || 0);
    })) * 1.16;

    const bw = iw / data.length;
    const barW = Math.min(30, bw * 0.28);
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';

    // 横向网格
    for (let i = 0; i <= 4; i++) {
      const y = P.t + ih / 4 * i;
      const v = maxV * (1 - i / 4);
      s += '<line x1="' + P.l + '" y1="' + y + '" x2="' + (W - P.r) + '" y2="' + y
        + '" stroke="' + C.grid + '" stroke-width="1"/>';
      s += '<text x="' + (P.l - 9) + '" y="' + (y + 4) + '" fill="' + C.txt
        + '" font-size="10" text-anchor="end" font-family="monospace">' + nice(v) + '</text>';
    }

    // 增速折线范围
    const yoys = data.map(function (d) { return d.revYoY; })
      .filter(function (x) { return x !== null; });
    const gMax = yoys.length ? Math.max.apply(null, yoys) : 0;
    const gMin = yoys.length ? Math.min.apply(null, yoys) : 0;
    const gSpan = Math.max(Math.abs(gMax), Math.abs(gMin), 10) * 1.3;

    let line = '', dots = '';
    data.forEach(function (d, i) {
      const cx = P.l + bw * i + bw / 2;
      // 营收柱
      const rh = (d.revenue || 0) / maxV * ih;
      s += '<rect x="' + (cx - barW - 2) + '" y="' + (P.t + ih - rh) + '" width="' + barW
        + '" height="' + rh + '" fill="' + C.bar2 + '" rx="2"/>';
      // 净利柱
      const nh = (d.netProfit || 0) / maxV * ih;
      s += '<rect x="' + (cx + 2) + '" y="' + (P.t + ih - nh) + '" width="' + barW
        + '" height="' + nh + '" fill="' + C.cyan + '" opacity=".85" rx="2"/>';
      // 年份
      s += '<text x="' + cx + '" y="' + (H - 22) + '" fill="' + C.txt
        + '" font-size="10" text-anchor="middle" font-family="monospace">'
        + esc(d.date.slice(0, 4)) + '</text>';
      // 增速点
      if (d.revYoY !== null) {
        const gy = P.t + ih / 2 - (d.revYoY / gSpan) * (ih / 2);
        const ly = Math.max(P.t + 11, gy - 9);   // 防止高增速时标签顶到图表外
        line += (line ? ' L' : 'M') + cx + ' ' + gy;
        dots += '<circle cx="' + cx + '" cy="' + gy + '" r="3.2" fill="' + C.gold + '"/>';
        dots += '<text x="' + cx + '" y="' + ly + '" fill="' + C.gold
          + '" font-size="9.5" text-anchor="middle" font-family="monospace">'
          + d.revYoY.toFixed(1) + '%</text>';
      }
    });
    if (line) s += '<path d="' + line + '" fill="none" stroke="' + C.gold
      + '" stroke-width="1.8" stroke-dasharray="4 3"/>' + dots;

    s += '<line x1="' + P.l + '" y1="' + (P.t + ih) + '" x2="' + (W - P.r) + '" y2="' + (P.t + ih)
      + '" stroke="' + C.axis + '" stroke-width="1"/>';
    s += '<text x="' + (W - P.r + 8) + '" y="' + (P.t + ih / 2 + 4) + '" fill="' + C.gold
      + '" font-size="9.5" font-family="monospace">营收增速</text>';
    s += '</svg>';

    return '<div class="chart-box">' + s + '<div class="chart-legend">'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.bar2 + '"></span>营业收入</span>'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.cyan + '"></span>归母净利润</span>'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.gold + '"></span>营收同比增速</span>'
      + '</div></div>';
  }

  /* ---------- 2. PE 历史分位 ---------- */
  function peChart(val) {
    if (!val || val.length < 40) return '<p class="na-tip">估值历史数据不足，无法绘制分位图</p>';
    const data = val.slice().reverse().filter(function (r) { return r.pe !== null && r.pe > 0; });
    if (data.length < 40) return '<p class="na-tip">有效 PE 数据不足</p>';

    const W = 860, H = 250, P = { t: 22, r: 58, b: 34, l: 56 };
    const iw = W - P.l - P.r, ih = H - P.t - P.b;
    const pes = data.map(function (d) { return d.pe; });
    const mn = Math.min.apply(null, pes), mx = Math.max.apply(null, pes);
    const span = (mx - mn) || 1;
    const lo = mn - span * 0.08, hi = mx + span * 0.08;

    const X = function (i) { return P.l + i / (data.length - 1) * iw; };
    const Y = function (v) { return P.t + ih - (v - lo) / (hi - lo) * ih; };

    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<defs><linearGradient id="peg" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="' + C.cyan + '" stop-opacity=".28"/>'
      + '<stop offset="100%" stop-color="' + C.cyan + '" stop-opacity="0"/></linearGradient></defs>';

    for (let i = 0; i <= 4; i++) {
      const y = P.t + ih / 4 * i, v = hi - (hi - lo) / 4 * i;
      s += '<line x1="' + P.l + '" y1="' + y + '" x2="' + (W - P.r) + '" y2="' + y
        + '" stroke="' + C.grid + '"/>';
      s += '<text x="' + (P.l - 8) + '" y="' + (y + 4) + '" fill="' + C.txt
        + '" font-size="10" text-anchor="end" font-family="monospace">' + v.toFixed(1) + '</text>';
    }

    // 分位参考线
    const sorted = pes.slice().sort(function (a, b) { return a - b; });
    [[0.2, '20%分位'], [0.5, '中位数'], [0.8, '80%分位']].forEach(function (q) {
      const v = sorted[Math.floor(sorted.length * q[0])];
      const y = Y(v);
      s += '<line x1="' + P.l + '" y1="' + y + '" x2="' + (W - P.r) + '" y2="' + y
        + '" stroke="' + C.gold + '" stroke-width="1" stroke-dasharray="5 4" opacity=".5"/>';
      s += '<text x="' + (W - P.r + 6) + '" y="' + (y + 3.5) + '" fill="' + C.gold
        + '" font-size="9" font-family="monospace" opacity=".85">' + q[1] + '</text>';
    });

    let path = '', area = '';
    data.forEach(function (d, i) {
      const x = X(i), y = Y(d.pe);
      path += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + ' ';
      area += (i ? 'L' : 'M' + x.toFixed(1) + ' ' + (P.t + ih) + ' L') + x.toFixed(1) + ' ' + y.toFixed(1) + ' ';
    });
    area += 'L' + X(data.length - 1).toFixed(1) + ' ' + (P.t + ih) + ' Z';
    s += '<path d="' + area + '" fill="url(#peg)"/>';
    s += '<path d="' + path + '" fill="none" stroke="' + C.cyan + '" stroke-width="1.6"/>';

    // 当前点
    const cx = X(data.length - 1), cy = Y(data[data.length - 1].pe);
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="' + C.cyan + '"/>';
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="8.5" fill="none" stroke="' + C.cyan
      + '" stroke-width="1.2" opacity=".45"/>';
    s += '<text x="' + (cx - 11) + '" y="' + (cy - 9) + '" fill="' + C.cyan
      + '" font-size="9.5" text-anchor="end" font-family="monospace">当前 '
      + data[data.length - 1].pe.toFixed(1) + '</text>';

    // 时间轴
    [0, Math.floor(data.length / 2), data.length - 1].forEach(function (i) {
      s += '<text x="' + X(i) + '" y="' + (H - 12) + '" fill="' + C.txt
        + '" font-size="9.5" text-anchor="middle" font-family="monospace">'
        + esc(data[i].date) + '</text>';
    });
    s += '</svg>';
    return '<div class="chart-box">' + s + '</div>';
  }

  /* ---------- 3. 走势 + 均线 ---------- */
  function priceChart(kl) {
    if (!kl || kl.length < 30) return '<p class="na-tip">K线数据不足</p>';
    const data = kl.slice(-160);
    const W = 860, H = 260, P = { t: 20, r: 56, b: 34, l: 56 };
    const iw = W - P.l - P.r, ih = H - P.t - P.b;

    const closes = kl.map(function (k) { return k.close; });
    const off = kl.length - data.length;
    const ma20 = [], ma60 = [];
    for (let i = 0; i < data.length; i++) {
      ma20.push(Analyzer.ma(closes, 20, off + i));
      ma60.push(Analyzer.ma(closes, 60, off + i));
    }
    const all = data.map(function (d) { return d.close; })
      .concat(ma20.filter(Boolean)).concat(ma60.filter(Boolean));
    const mn = Math.min.apply(null, all), mx = Math.max.apply(null, all);
    const span = (mx - mn) || 1, lo = mn - span * 0.1, hi = mx + span * 0.1;

    const X = function (i) { return P.l + i / (data.length - 1) * iw; };
    const Y = function (v) { return P.t + ih - (v - lo) / (hi - lo) * ih; };

    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="' + C.up + '" stop-opacity=".22"/>'
      + '<stop offset="100%" stop-color="' + C.up + '" stop-opacity="0"/></linearGradient></defs>';

    for (let i = 0; i <= 4; i++) {
      const y = P.t + ih / 4 * i, v = hi - (hi - lo) / 4 * i;
      s += '<line x1="' + P.l + '" y1="' + y + '" x2="' + (W - P.r) + '" y2="' + y
        + '" stroke="' + C.grid + '"/>';
      s += '<text x="' + (P.l - 8) + '" y="' + (y + 4) + '" fill="' + C.txt
        + '" font-size="10" text-anchor="end" font-family="monospace">' + v.toFixed(1) + '</text>';
    }

    function poly(arr, color, width, dash) {
      let d = '', started = false;
      arr.forEach(function (v, i) {
        if (v === null) return;
        d += (started ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1) + ' ';
        started = true;
      });
      if (!d) return '';
      return '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + width
        + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/>';
    }

    // 收盘价面积
    let area = 'M' + X(0).toFixed(1) + ' ' + (P.t + ih);
    data.forEach(function (d, i) { area += 'L' + X(i).toFixed(1) + ' ' + Y(d.close).toFixed(1); });
    area += 'L' + X(data.length - 1).toFixed(1) + ' ' + (P.t + ih) + ' Z';
    s += '<path d="' + area + '" fill="url(#pg)"/>';
    s += poly(data.map(function (d) { return d.close; }), C.up, 1.7);
    s += poly(ma20, C.gold, 1.2, '');
    s += poly(ma60, C.cyan, 1.2, '4 3');

    const cx = X(data.length - 1), cy = Y(data[data.length - 1].close);
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="4" fill="' + C.up + '"/>';

    [0, Math.floor(data.length / 2), data.length - 1].forEach(function (i) {
      s += '<text x="' + X(i) + '" y="' + (H - 12) + '" fill="' + C.txt
        + '" font-size="9.5" text-anchor="middle" font-family="monospace">'
        + esc(data[i].date) + '</text>';
    });
    s += '</svg>';

    return '<div class="chart-box">' + s + '<div class="chart-legend">'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.up + '"></span>收盘价</span>'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.gold + '"></span>MA20</span>'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.cyan + '"></span>MA60</span>'
      + '</div></div>';
  }

  /* ---------- 4. 五维雷达 ---------- */
  function radarChart(parts) {
    const valid = parts.filter(function (p) { return p.v !== null && p.v !== undefined; });
    if (valid.length < 3) return '<p class="na-tip">评分维度不足，无法绘制雷达图</p>';
    // viewBox 放大并预留充足留白，避免维度标签被父容器 overflow:hidden 裁切
    const W = 300, H = 300, cx = W / 2, cy = H / 2, R = 96;
    const n = valid.length;
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';

    function pt(i, r) {
      const a = -Math.PI / 2 + Math.PI * 2 * i / n;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    }
    // 网格环
    [0.25, 0.5, 0.75, 1].forEach(function (k) {
      let d = '';
      for (let i = 0; i < n; i++) {
        const p = pt(i, R * k);
        d += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
      }
      s += '<path d="' + d + ' Z" fill="none" stroke="' + C.grid + '" stroke-width="1"/>';
    });
    // 轴
    for (let i = 0; i < n; i++) {
      const p = pt(i, R);
      s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="'
        + p[1].toFixed(1) + '" stroke="' + C.grid + '"/>';
      const lp = pt(i, R + 24);
      s += '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 3.5).toFixed(1) + '" fill="' + C.txt
        + '" font-size="10.5" text-anchor="middle">' + esc(valid[i].k) + '</text>';
    }
    // 数据面
    let d = '';
    valid.forEach(function (p, i) {
      const q = pt(i, R * clampN(p.v) / 100);
      d += (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    });
    s += '<path d="' + d + ' Z" fill="' + C.cyan + '" fill-opacity=".18" stroke="' + C.cyan
      + '" stroke-width="1.8"/>';
    valid.forEach(function (p, i) {
      const q = pt(i, R * clampN(p.v) / 100);
      s += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3.2" fill="'
        + C.cyan + '"/>';
    });
    s += '</svg>';
    return s;
  }
  function clampN(v) { return Math.max(0, Math.min(100, v)); }

  /* ---------- 5b. 多股雷达（同维度叠加） ---------- */
  function radarMulti(stocks) {
    if (!stocks || !stocks.length) return '<p class="na-tip">暂无可对比标的</p>';
    const axes = stocks[0].parts.filter(function (p) { return p.v !== null && p.v !== undefined; });
    if (axes.length < 3) return '<p class="na-tip">评分维度不足，无法绘制雷达图</p>';
    const W = 340, H = 340, cx = W / 2, cy = H / 2, R0 = 110;
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    function pt(i, r) {
      const a = -Math.PI / 2 + Math.PI * 2 * i / axes.length;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    }
    [0.25, 0.5, 0.75, 1].forEach(function (k) {
      let d = '';
      for (let i = 0; i < axes.length; i++) {
        const p = pt(i, R0 * k);
        d += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
      }
      s += '<path d="' + d + ' Z" fill="none" stroke="' + C.grid + '" stroke-width="1"/>';
    });
    for (let i = 0; i < axes.length; i++) {
      const p = pt(i, R0);
      s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="' + C.grid + '"/>';
      const lp = pt(i, R0 + 26);
      s += '<text x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 3.5).toFixed(1) + '" fill="' + C.txt
        + '" font-size="11" text-anchor="middle">' + esc(axes[i].k) + '</text>';
    }
    stocks.forEach(function (st) {
      const map = {};
      st.parts.forEach(function (p) { map[p.k] = p.v; });
      let d = '';
      axes.forEach(function (ax, i) {
        const v = map[ax.k];
        const q = pt(i, R0 * clampN(v == null ? 0 : v) / 100);
        d += (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
      });
      s += '<path d="' + d + ' Z" fill="' + st.color + '" fill-opacity=".14" stroke="' + st.color
        + '" stroke-width="2"/>';
      axes.forEach(function (ax, i) {
        const v = map[ax.k];
        const q = pt(i, R0 * clampN(v == null ? 0 : v) / 100);
        s += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3" fill="' + st.color + '"/>';
      });
    });
    s += '</svg>';
    return s;
  }

  /* ---------- 6. 对比柱状图（单指标，N 只并排） ---------- */
  function cmpBars(label, items) {
    const vals = items.map(function (it) { return it.value; })
      .filter(function (v) { return v !== null && v !== undefined && !isNaN(v); });
    if (!vals.length) return '<p class="na-tip">数据不足</p>';
    const W = 300, H = 220, P = { t: 22, r: 14, b: 40, l: 14 };
    const iw = W - P.l - P.r, ih = H - P.t - P.b;
    let mn = Math.min.apply(null, [0].concat(vals)), mx = Math.max.apply(null, vals);
    if (mx === mn) mx = mn + 1;
    const span = mx - mn || 1;
    const n = items.length;
    const slot = iw / n, bw = Math.min(54, slot * 0.5);
    const Y = function (v) { return P.t + (mx - v) / span * ih; };
    const baseY = Y(mn);
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<line x1="' + P.l + '" y1="' + baseY.toFixed(1) + '" x2="' + (W - P.r) + '" y2="' + baseY.toFixed(1)
      + '" stroke="' + C.axis + '" stroke-width="1"/>';
    items.forEach(function (it, i) {
      const cx = P.l + slot * i + slot / 2;
      const x = cx - bw / 2;
      if (it.value === null || it.value === undefined || isNaN(it.value)) {
        s += '<text x="' + cx + '" y="' + (baseY - 6) + '" fill="' + C.txt + '" font-size="10" text-anchor="middle">—</text>';
      } else {
        const y = Y(it.value);
        const h = baseY - y;
        s += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1)
          + '" height="' + Math.max(0, h).toFixed(1) + '" fill="' + it.color + '" rx="3" opacity=".88"/>';
        s += '<text x="' + cx + '" y="' + (y - 6).toFixed(1) + '" fill="' + it.color
          + '" font-size="10.5" text-anchor="middle" font-family="monospace">'
          + esc(it.display != null ? it.display : it.value) + '</text>';
      }
      const nm = it.name && it.name.length > 5 ? it.name.slice(0, 5) : it.name;
      s += '<text x="' + cx + '" y="' + (H - 14) + '" fill="' + it.color + '" font-size="10" text-anchor="middle">'
        + esc(nm || '') + '</text>';
    });
    s += '</svg>';
    return s;
  }

  /* ---------- 7. 涨跌幅对比（红涨绿跌，沿用 A 股习惯） ---------- */
  function chgBars(stocks) {
    const items = stocks.map(function (st) {
      return {
        name: st.name,
        color: st.chgPct > 0 ? C.up : st.chgPct < 0 ? C.down : C.txt,
        value: st.chgPct,
        display: (st.chgPct > 0 ? '+' : '') + Number(st.chgPct).toFixed(2) + '%'
      };
    });
    return cmpBars('涨跌幅', items);
  }

  /* ---------- 8. 净值走势（ETF/基金：单位净值 NAV 折线） ---------- */
  function navChart(series) {
    if (!series || series.length < 2) return '<p class="na-tip">净值序列数据不足，无法绘制走势图</p>';
    const data = series.filter(function (d) { return d && d.x && d.y !== null && d.y !== undefined && !isNaN(d.y); });
    if (data.length < 2) return '<p class="na-tip">净值数据不足</p>';

    const W = 860, H = 250, P = { t: 22, r: 58, b: 34, l: 56 };
    const iw = W - P.l - P.r, ih = H - P.t - P.b;
    const ys = data.map(function (d) { return d.y; });
    const mn = Math.min.apply(null, ys), mx = Math.max.apply(null, ys);
    const span = (mx - mn) || 1;
    const lo = mn - span * 0.12, hi = mx + span * 0.12;

    const X = function (i) { return P.l + i / (data.length - 1) * iw; };
    const Y = function (v) { return P.t + ih - (v - lo) / (hi - lo) * ih; };

    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<defs><linearGradient id="navg" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="' + C.cyan + '" stop-opacity=".28"/>'
      + '<stop offset="100%" stop-color="' + C.cyan + '" stop-opacity="0"/></linearGradient></defs>';

    for (let i = 0; i <= 4; i++) {
      const y = P.t + ih / 4 * i, v = hi - (hi - lo) / 4 * i;
      s += '<line x1="' + P.l + '" y1="' + y + '" x2="' + (W - P.r) + '" y2="' + y
        + '" stroke="' + C.grid + '"/>';
      s += '<text x="' + (P.l - 8) + '" y="' + (y + 4) + '" fill="' + C.txt
        + '" font-size="10" text-anchor="end" font-family="monospace">' + v.toFixed(3) + '</text>';
    }

    function poly(arr, color, width) {
      let d = '', started = false;
      arr.forEach(function (p, i) {
        d += (started ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.y).toFixed(1) + ' ';
        started = true;
      });
      return d ? '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + width + '"></path>' : '';
    }

    let area = 'M' + X(0).toFixed(1) + ' ' + (P.t + ih);
    data.forEach(function (d, i) { area += 'L' + X(i).toFixed(1) + ' ' + Y(d.y).toFixed(1); });
    area += 'L' + X(data.length - 1).toFixed(1) + ' ' + (P.t + ih) + ' Z';
    s += '<path d="' + area + '" fill="url(#navg)"/>';
    s += poly(data, C.cyan, 1.6);

    const cx = X(data.length - 1), cy = Y(data[data.length - 1].y);
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="' + C.cyan + '"/>';
    s += '<text x="' + (cx - 11) + '" y="' + (cy - 9) + '" fill="' + C.cyan
      + '" font-size="9.5" text-anchor="end" font-family="monospace">最新 ' + data[data.length - 1].y.toFixed(4) + '</text>';

    [0, Math.floor(data.length / 2), data.length - 1].forEach(function (i) {
      s += '<text x="' + X(i) + '" y="' + (H - 12) + '" fill="' + C.txt
        + '" font-size="9.5" text-anchor="middle" font-family="monospace">' + esc(data[i].x) + '</text>';
    });
    s += '</svg>';
    return '<div class="chart-box">' + s + '<div class="chart-legend">'
      + '<span class="lg-item"><span class="lg-dot" style="background:' + C.cyan + '"></span>单位净值(NAV)</span>'
      + '</div></div>';
  }

  global.Charts = {
    revenue: revenueChart,
    pe: peChart,
    price: priceChart,
    radar: radarChart,
    radarMulti: radarMulti,
    cmpBars: cmpBars,
    chgBars: chgBars,
    nav: navChart
  };
})(window);
