/* =========================================================
 *  analyze.js  —  分析引擎
 *  所有结论由真实数据计算得出；数据缺失时返回 null 并标注"未获取"
 *  买卖表述一律使用条件框架，不输出绝对指令
 * ========================================================= */
(function (global) {
  'use strict';

  /* ---------------- 工具 ---------------- */
  const YI = 1e8;
  function fmtYi(v, digit) {
    if (v === null || v === undefined) return '未获取';
    return (v / YI).toFixed(digit === undefined ? 2 : digit) + '亿';
  }
  function pct(v, d) {
    if (v === null || v === undefined) return '未获取';
    return v.toFixed(d === undefined ? 2 : d) + '%';
  }
  function safe(v, d) {
    if (v === null || v === undefined) return '未获取';
    return Number(v).toFixed(d === undefined ? 2 : d);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function avg(arr) {
    const a = arr.filter(function (x) { return x !== null && x !== undefined && !isNaN(x); });
    return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null;
  }

  /** 历史分位：当前值在序列中的百分位（越小越便宜） */
  function percentile(series, cur) {
    const arr = series.filter(function (x) { return x !== null && x > 0 && !isNaN(x); });
    if (arr.length < 30 || cur === null || cur === undefined || cur <= 0) return null;
    let below = 0;
    for (let i = 0; i < arr.length; i++) if (arr[i] < cur) below++;
    return below / arr.length * 100;
  }

  function ma(closes, n, idx) {
    if (idx === undefined) idx = closes.length - 1;
    if (idx + 1 < n) return null;
    let s = 0;
    for (let i = idx - n + 1; i <= idx; i++) s += closes[i];
    return s / n;
  }

  /* ---------------- 1. 基本盘 ---------------- */
  function analyzeFundamental(fin, comp, prof) {
    const annual = fin.filter(function (r) { return r.type === '年报'; }).slice(0, 5);
    const latest = fin[0] || null;                 // 最新报告期（可能是季报）
    const out = {
      annual: annual, latest: latest,
      composition: comp, profile: prof,
      score: null, items: [], notes: []
    };
    if (!annual.length) { out.notes.push('未获取到年度财务数据'); return out; }

    const cur = annual[0];

    /* 成长性：3 年 CAGR */
    function cagr(field) {
      if (annual.length < 3) return null;
      const newV = annual[0][field], oldV = annual[Math.min(3, annual.length - 1)][field];
      const yrs = Math.min(3, annual.length - 1);
      if (!newV || !oldV || oldV <= 0 || newV <= 0 || yrs <= 0) return null;
      return (Math.pow(newV / oldV, 1 / yrs) - 1) * 100;
    }
    out.revCAGR = cagr('revenue');
    out.npCAGR = cagr('netProfit');

    /* 现金流匹配度：每股经营现金流 / 每股收益 */
    out.cashMatch = (cur.cfoPerShare !== null && cur.eps) ? cur.cfoPerShare / cur.eps : null;

    /* 盈利能力趋势 */
    out.gmTrend = annual.length >= 2 && cur.grossMargin !== null && annual[1].grossMargin !== null
      ? cur.grossMargin - annual[1].grossMargin : null;
    out.roeTrend = annual.length >= 2 && cur.roe !== null && annual[1].roe !== null
      ? cur.roe - annual[1].roe : null;

    /* --- 评分（满分 100） --- */
    let s = 0, max = 0;
    const it = out.items;

    // ROE 25 分
    if (cur.roe !== null) {
      let v = cur.roe >= 20 ? 25 : cur.roe >= 15 ? 21 : cur.roe >= 10 ? 16 : cur.roe >= 5 ? 10 : 4;
      s += v; max += 25;
      it.push({ k: 'ROE(加权)', v: pct(cur.roe), got: v, full: 25,
        c: cur.roe >= 15 ? '优秀的股东回报水平' : cur.roe >= 10 ? '回报中等' : '股东回报偏弱' });
    }
    // 净利率 15
    if (cur.netMargin !== null) {
      const nm = cur.netMargin;
      let v = nm >= 25 ? 15 : nm >= 15 ? 12 : nm >= 8 ? 9 : nm >= 3 ? 5 : 2;
      s += v; max += 15;
      it.push({ k: '销售净利率', v: pct(nm), got: v, full: 15,
        c: nm >= 15 ? '产品盈利能力强' : nm >= 8 ? '盈利能力尚可' : '盈利空间较薄' });
    }
    // 毛利率 10
    if (cur.grossMargin !== null) {
      const gm = cur.grossMargin;
      let v = gm >= 50 ? 10 : gm >= 30 ? 8 : gm >= 20 ? 6 : gm >= 10 ? 4 : 2;
      s += v; max += 10;
      it.push({ k: '销售毛利率', v: pct(gm), got: v, full: 10,
        c: gm >= 40 ? '定价权较强' : gm >= 20 ? '毛利水平一般' : '成本压力明显' });
    }
    // 资产负债率 15（越低越稳，但过低也非绝对好，此处以稳健为导向）
    if (cur.debtRatio !== null) {
      const dr = cur.debtRatio;
      let v = dr <= 30 ? 15 : dr <= 45 ? 12 : dr <= 60 ? 9 : dr <= 70 ? 5 : 2;
      s += v; max += 15;
      it.push({ k: '资产负债率', v: pct(dr), got: v, full: 15,
        c: dr <= 45 ? '财务结构稳健' : dr <= 60 ? '杠杆中等' : '负债偏高，需关注偿债压力' });
    }
    // 成长性 20（营收+净利 CAGR）
    if (out.revCAGR !== null || out.npCAGR !== null) {
      const g = avg([out.revCAGR, out.npCAGR]);
      let v = g >= 25 ? 20 : g >= 15 ? 17 : g >= 8 ? 13 : g >= 0 ? 8 : g >= -10 ? 4 : 1;
      s += v; max += 20;
      it.push({ k: '3年复合增速', v: pct(g), got: v, full: 20,
        c: g >= 15 ? '成长性突出' : g >= 5 ? '稳健增长' : g >= 0 ? '增长趋缓' : '业绩承压收缩' });
    }
    // 现金流质量 15
    if (out.cashMatch !== null) {
      const cm = out.cashMatch;
      let v = cm >= 1.1 ? 15 : cm >= 0.9 ? 13 : cm >= 0.7 ? 10 : cm >= 0.4 ? 6 : cm > 0 ? 3 : 0;
      s += v; max += 15;
      it.push({ k: '现金流/净利', v: safe(cm) + '倍', got: v, full: 15,
        c: cm >= 0.9 ? '利润有真实现金支撑' : cm >= 0.6 ? '现金回款一般' : '利润与现金流背离，需警惕' });
    }

    out.score = max > 0 ? Math.round(s / max * 100) : null;
    return out;
  }

  /* ---------------- 2. 估值 ---------------- */
  function analyzeValuation(val, q, research) {
    const out = { score: null, notes: [] };
    if (!val || !val.length) { out.notes.push('未获取到估值历史序列'); return out; }

    const cur = val[0];
    out.curPE = cur.pe; out.curPB = cur.pb; out.asOf = cur.date;

    const peSeries = val.map(function (r) { return r.pe; });
    const pbSeries = val.map(function (r) { return r.pb; });
    out.pePctl = percentile(peSeries, cur.pe);
    out.pbPctl = percentile(pbSeries, cur.pb);
    out.years = (val.length / 244).toFixed(1);

    const valid = peSeries.filter(function (x) { return x !== null && x > 0; });
    out.peMin = valid.length ? Math.min.apply(null, valid) : null;
    out.peMax = valid.length ? Math.max.apply(null, valid) : null;
    out.peAvg = avg(valid);

    out.consensusPE = research && research.consensusPE ? research.consensusPE : null;

    // 评分：分位越低分越高
    const p = out.pePctl;
    if (p !== null) {
      out.score = Math.round(clamp(100 - p, 0, 100));
      out.level = p <= 20 ? '显著低于历史中枢' : p <= 40 ? '低于历史中枢'
        : p <= 60 ? '处于历史中枢附近' : p <= 80 ? '高于历史中枢' : '接近历史高位';
    } else {
      out.notes.push('估值分位数据不足，无法计算');
    }
    return out;
  }

  /* ---------------- 3. 技术面 ---------------- */
  function analyzeTechnical(kl, q) {
    const out = { score: null, notes: [] };
    if (!kl || kl.length < 30) { out.notes.push('K线数据不足'); return out; }

    const closes = kl.map(function (k) { return k.close; });
    const vols = kl.map(function (k) { return k.volume; });
    const last = closes.length - 1;
    const price = q && q.price ? q.price : closes[last];

    out.ma5 = ma(closes, 5); out.ma20 = ma(closes, 20);
    out.ma60 = ma(closes, 60); out.ma120 = ma(closes, 120);

    // 趋势判定
    const bull = out.ma5 && out.ma20 && out.ma60 && out.ma5 > out.ma20 && out.ma20 > out.ma60;
    const bear = out.ma5 && out.ma20 && out.ma60 && out.ma5 < out.ma20 && out.ma20 < out.ma60;
    out.trend = bull ? '多头排列' : bear ? '空头排列' : '均线纠缠震荡';

    // 支撑压力：近 60 日高低点 + 均线
    const recent = kl.slice(-60);
    out.low60 = Math.min.apply(null, recent.map(function (k) { return k.low; }));
    out.high60 = Math.max.apply(null, recent.map(function (k) { return k.high; }));
    const sup = [out.ma20, out.ma60, out.low60].filter(function (x) { return x && x < price; });
    const res = [out.ma20, out.ma60, out.high60].filter(function (x) { return x && x > price; });
    out.support = sup.length ? Math.max.apply(null, sup) : out.low60;
    out.resist = res.length ? Math.min.apply(null, res) : out.high60;

    // 量价
    const v5 = avg(vols.slice(-5)), v20 = avg(vols.slice(-20));
    out.volRatio5_20 = (v5 && v20) ? v5 / v20 : null;
    const chg20 = closes[last] / closes[Math.max(0, last - 20)] - 1;
    out.chg20 = chg20 * 100;
    const chg60 = closes[last] / closes[Math.max(0, last - 60)] - 1;
    out.chg60 = chg60 * 100;

    out.volPrice = (function () {
      if (out.volRatio5_20 === null) return '量能数据不足';
      const up = chg20 > 0.02, down = chg20 < -0.02;
      const heavy = out.volRatio5_20 > 1.2, light = out.volRatio5_20 < 0.8;
      if (up && heavy) return '价涨量增，资金承接积极';
      if (up && light) return '价涨量缩，上行动能待验证';
      if (down && heavy) return '价跌量增，抛压释放中';
      if (down && light) return '价跌量缩，杀跌动能衰减';
      return '量价变化平稳';
    })();

    // 位置：距 60 日高低点
    out.posInRange = (out.high60 > out.low60)
      ? (price - out.low60) / (out.high60 - out.low60) * 100 : null;

    // 评分
    let sc = 50;
    if (bull) sc += 22; else if (bear) sc -= 20;
    if (out.ma20 && price > out.ma20) sc += 8; else sc -= 8;
    if (out.ma60 && price > out.ma60) sc += 7; else sc -= 7;
    if (out.volRatio5_20 !== null) {
      if (chg20 > 0 && out.volRatio5_20 > 1.1) sc += 7;
      if (chg20 < 0 && out.volRatio5_20 > 1.3) sc -= 6;
    }
    if (out.posInRange !== null) {
      if (out.posInRange > 85) sc -= 4;     // 高位追高风险
      if (out.posInRange < 15) sc += 3;     // 低位
    }
    out.score = Math.round(clamp(sc, 0, 100));
    return out;
  }

  /* ---------------- 4. 资金面 ---------------- */
  function analyzeCapital(ff, q, kl) {
    const out = { score: null, notes: [], northNote:
      '沪深港通个股持股明细自 2024-08 起已停止逐日披露，本项无法获取' };
    if (!ff) { out.notes.push('未获取到资金流数据'); out.score = 50; return out; }

    out.mainNet = ff.mainNet; out.mainPct = ff.mainPct;
    out.superNet = ff.superNet; out.bigNet = ff.bigNet;
    out.midNet = ff.midNet; out.smallNet = ff.smallNet;
    out.source = ff.source || null;   // 实际命中的数据源，用于页面如实标注

    // 大单合计（超大+大）视为主力方向
    out.bigSum = (ff.superNet || 0) + (ff.bigNet || 0);

    let sc = 50;
    if (ff.mainPct !== null) {
      sc += clamp(ff.mainPct * 4, -30, 30);
    } else if (ff.mainNet !== null && q && q.amount) {
      sc += clamp(ff.mainNet / q.amount * 100 * 4, -30, 30);
    }
    if (out.bigSum > 0) sc += 6; else if (out.bigSum < 0) sc -= 6;
    out.score = Math.round(clamp(sc, 0, 100));

    out.desc = (function () {
      if (ff.mainNet === null) return '主力资金数据缺失';
      const dir = ff.mainNet > 0 ? '净流入' : '净流出';
      const mag = Math.abs(ff.mainPct || 0);
      const lvl = mag >= 5 ? '力度显著' : mag >= 2 ? '力度中等' : '力度温和';
      return '当日主力资金' + dir + '，' + lvl;
    })();
    return out;
  }

  /* ---------------- 5. 风险清单 ---------------- */
  function buildRisks(fund, val, tech, cap, q, prof) {
    const risks = [];
    const cur = fund.annual && fund.annual[0];
    const L = fund.latest;

    /* 财务风险 */
    if (cur) {
      if (cur.debtRatio !== null && cur.debtRatio > 65) {
        risks.push({ type: '财务', level: cur.debtRatio > 75 ? '高' : '中',
          desc: '资产负债率 ' + pct(cur.debtRatio) + '，杠杆水平偏高，利率或经营波动时偿债压力放大',
          trigger: '触发信号：负债率继续上行 或 短期借款大幅增加' });
      }
      if (fund.cashMatch !== null && fund.cashMatch < 0.6) {
        risks.push({ type: '财务', level: fund.cashMatch < 0.3 ? '高' : '中',
          desc: '每股经营现金流仅为每股收益的 ' + safe(fund.cashMatch) + ' 倍，利润含金量偏低，存在应收账款或存货占用',
          trigger: '触发信号：该比值连续两期低于 0.5' });
      }
      if (cur.revYoY !== null && cur.revYoY < 0) {
        risks.push({ type: '财务', level: cur.revYoY < -10 ? '高' : '中',
          desc: '最近年度营收同比 ' + pct(cur.revYoY) + '，收入端已出现收缩',
          trigger: '触发信号：下一报告期营收同比仍为负' });
      }
      if (cur.npYoY !== null && cur.npYoY < 0) {
        risks.push({ type: '财务', level: cur.npYoY < -20 ? '高' : '中',
          desc: '最近年度归母净利同比 ' + pct(cur.npYoY) + '，盈利端承压',
          trigger: '触发信号：净利同比降幅继续扩大' });
      }
    }
    if (!risks.some(function (r) { return r.type === '财务'; })) {
      risks.push({ type: '财务', level: '低',
        desc: '当前财务指标未触发负债率、现金流匹配、营收/净利负增长等预警阈值',
        trigger: '需持续跟踪：负债率突破 65% 或 现金流/净利跌破 0.6' });
    }

    /* 经营风险 */
    if (fund.gmTrend !== null && fund.gmTrend < -1) {
      risks.push({ type: '经营', level: fund.gmTrend < -3 ? '高' : '中',
        desc: '毛利率同比下滑 ' + safe(Math.abs(fund.gmTrend)) + ' 个百分点，可能反映成本上升或议价能力减弱',
        trigger: '触发信号：毛利率连续两期环比下行' });
    }
    if (fund.revCAGR !== null && fund.revCAGR < 5) {
      risks.push({ type: '经营', level: fund.revCAGR < 0 ? '高' : '中',
        desc: '近 3 年营收复合增速 ' + pct(fund.revCAGR) + '，成长动能偏弱，估值扩张缺乏业绩支撑',
        trigger: '触发信号：单季营收增速转负' });
    }
    if (fund.composition && fund.composition.items && fund.composition.items.length) {
      const top = fund.composition.items[0];
      if (top.ratio !== null && top.ratio > 80) {
        risks.push({ type: '经营', level: '中',
          desc: '主营高度集中于「' + top.name + '」（占比 ' + pct(top.ratio, 1)
            + '），单一业务波动会直接传导至整体业绩',
          trigger: '触发信号：该业务需求或价格出现趋势性下行' });
      }
    }
    if (!risks.some(function (r) { return r.type === '经营'; })) {
      risks.push({ type: '经营', level: '低',
        desc: '毛利率与成长性指标暂未出现明显恶化信号',
        trigger: '需持续跟踪：季度营收增速与毛利率环比变化' });
    }

    /* 估值风险 */
    if (val.pePctl !== null) {
      if (val.pePctl > 75) {
        risks.push({ type: '估值', level: val.pePctl > 90 ? '高' : '中',
          desc: '当前 PE(TTM) ' + safe(val.curPE) + '，处于近 ' + val.years + ' 年 '
            + safe(val.pePctl, 1) + '% 分位，估值已在历史中高区间，对业绩不及预期的容错度低',
          trigger: '触发信号：业绩增速低于市场一致预期时估值易被压缩' });
      } else if (val.pePctl < 25) {
        risks.push({ type: '估值', level: '低',
          desc: '当前 PE(TTM) ' + safe(val.curPE) + ' 位于近 ' + val.years + ' 年 '
            + safe(val.pePctl, 1) + '% 分位，估值处于历史低位区间，但低估值也可能反映市场对基本面的担忧',
          trigger: '需辨别：是错杀还是基本面趋势性走弱' });
      } else {
        risks.push({ type: '估值', level: '中',
          desc: '当前 PE(TTM) ' + safe(val.curPE) + ' 位于近 ' + val.years + ' 年 '
            + safe(val.pePctl, 1) + '% 分位，估值处于中枢附近，缺乏显著安全边际',
          trigger: '触发信号：分位上行突破 75% 需重新评估性价比' });
      }
    } else {
      risks.push({ type: '估值', level: '中',
        desc: '估值历史分位数据未获取，无法判断当前估值在历史中的相对位置',
        trigger: '建议结合同业 PE/PB 横向对比补充判断' });
    }

    /* 政策/外部风险 */
    const ind = (prof && prof.industry) || '';
    risks.push({ type: '政策', level: '中',
      desc: '所属行业「' + (ind || '未获取') + '」受宏观景气度、行业监管与产业政策影响，'
        + '政策变化可能改变行业需求结构与竞争格局',
      trigger: '需持续跟踪：行业专项政策、税收/环保/准入规则调整、宏观需求数据' });

    return risks;
  }

  /* ---------------- 6. 观察条件（条件框架，非买卖指令） ---------------- */
  function buildConditions(tech, val, fund, q) {
    const c = [];
    const price = q && q.price;

    if (tech.support && price) {
      c.push({
        cond: '股价有效跌破关键支撑 <em>' + safe(tech.support) + '</em> 元',
        then: '原有上行结构被破坏，趋势转弱概率上升，宜转为防守观察，等待止跌信号再评估'
      });
    }
    if (tech.resist && price) {
      c.push({
        cond: '股价放量站稳压力位 <em>' + safe(tech.resist) + '</em> 元',
        then: '压制解除，趋势有望延续，可将该位置转为新的观察支撑'
      });
    }
    if (tech.ma60) {
      c.push({
        cond: '收盘价连续 3 日运行于 60 日均线 <em>' + safe(tech.ma60) + '</em> 之下',
        then: '中期趋势走坏信号，需重新评估持有逻辑是否仍成立'
      });
    }
    if (val.pePctl !== null) {
      if (val.pePctl > 70) {
        c.push({
          cond: 'PE(TTM) 历史分位由当前 <em>' + safe(val.pePctl, 1) + '%</em> 继续上行至 85% 以上',
          then: '估值进入历史高危区间，性价比下降，风险收益比转差'
        });
      } else {
        c.push({
          cond: 'PE(TTM) 历史分位回落至 <em>20%</em> 以下且基本面无恶化',
          then: '估值安全边际扩大，属于基本面未变而价格先跌的情形，值得重点跟踪'
        });
      }
    }
    const cur = fund.annual && fund.annual[0];
    if (cur) {
      c.push({
        cond: '下一报告期营收或归母净利同比 <em>转负</em>（当前分别为 '
          + pct(cur.revYoY) + ' / ' + pct(cur.npYoY) + '）',
        then: '成长逻辑出现实质性裂缝，需下调对公司的成长性判断'
      });
      if (cur.debtRatio !== null) {
        c.push({
          cond: '资产负债率由当前 <em>' + pct(cur.debtRatio) + '</em> 快速上行超过 10 个百分点',
          then: '财务结构恶化信号，偿债与利息压力上升，稳健性评分需下修'
        });
      }
    }
    if (fund.cashMatch !== null) {
      c.push({
        cond: '经营现金流/净利比值由当前 <em>' + safe(fund.cashMatch) + '</em> 跌破 0.5',
        then: '利润含金量下降，警惕应收账款堆积或收入确认质量问题'
      });
    }
    return c;
  }

  /* ---------------- 7. 汇总评级 ---------------- */
  function summarize(fund, val, tech, cap, risks, q, prof) {
    // 权重：基本盘为主
    const parts = [
      { k: '基本面', v: fund.score, w: 0.42 },
      { k: '估值', v: val.score, w: 0.23 },
      { k: '技术面', v: tech.score, w: 0.15 },
      { k: '资金面', v: cap.score, w: 0.10 },
      { k: '风险', v: riskScore(risks), w: 0.10 }
    ];
    let sum = 0, wsum = 0;
    parts.forEach(function (p) {
      if (p.v !== null && p.v !== undefined) { sum += p.v * p.w; wsum += p.w; }
    });
    const total = wsum > 0 ? Math.round(sum / wsum) : null;

    let rating, cls;
    if (total === null) { rating = '数据不足'; cls = 'r-neut'; }
    else if (total >= 75) { rating = '基本面占优'; cls = 'r-bull'; }
    else if (total >= 62) { rating = '中性偏积极'; cls = 'r-mild'; }
    else if (total >= 48) { rating = '中性'; cls = 'r-neut'; }
    else { rating = '偏谨慎'; cls = 'r-bear'; }

    // 一句话结论
    const cur = fund.annual && fund.annual[0];
    const bits = [];
    const nm = (q && q.name) || '该股';
    bits.push(nm + '（' + ((prof && prof.industry) || '行业未获取') + '）');
    if (cur && cur.roe !== null) {
      bits.push('ROE ' + pct(cur.roe) + '、净利率 ' + pct(cur.netMargin));
    }
    if (fund.revCAGR !== null) {
      bits.push('近3年营收复合增速 ' + pct(fund.revCAGR));
    }
    if (val.pePctl !== null) {
      bits.push('当前 PE ' + safe(val.curPE) + ' 处于近' + val.years + '年 '
        + safe(val.pePctl, 1) + '% 分位（' + val.level + '）');
    }
    bits.push('技术面' + tech.trend);
    const highRisk = risks.filter(function (r) { return r.level === '高'; });
    const keyRisk = highRisk.length ? highRisk[0]
      : risks.filter(function (r) { return r.level === '中'; })[0] || risks[0];

    const verdict = bits.join('，') + '；综合评分 ' + (total === null ? '不可计算' : total + ' 分')
      + '，最需关注的是' + (keyRisk ? keyRisk.type + '风险' : '外部环境变化') + '。';

    return {
      total: total, rating: rating, cls: cls, parts: parts,
      verdict: verdict, keyRisk: keyRisk
    };
  }

  function riskScore(risks) {
    if (!risks || !risks.length) return 50;
    let penalty = 0;
    risks.forEach(function (r) {
      if (r.level === '高') penalty += 18;
      else if (r.level === '中') penalty += 7;
      else penalty += 1;
    });
    return Math.round(clamp(100 - penalty, 0, 100));
  }

  /* ---------------- 主入口 ---------------- */
  function run(raw) {
    const fund = analyzeFundamental(raw.finance || [], raw.composition, raw.profile);
    const val = analyzeValuation(raw.valuation, raw.quote, raw.research);
    const tech = analyzeTechnical(raw.kline, raw.quote);
    const cap = analyzeCapital(raw.fundFlow, raw.quote, raw.kline);
    const risks = buildRisks(fund, val, tech, cap, raw.quote, raw.profile);
    const conds = buildConditions(tech, val, fund, raw.quote);
    const sum = summarize(fund, val, tech, cap, risks, raw.quote, raw.profile);
    return {
      fundamental: fund, valuation: val, technical: tech,
      capital: cap, risks: risks, conditions: conds, summary: sum
    };
  }

  /* ================= ETF 分析（场内交易型开放式指数基金） ================= */
  /* 复用：analyzeTechnical（价量通用）、analyzeCapital（资金流通用）。
     专属：规模/折溢价/跟踪误差/资产配置 → 基本盘；折溢价 → 估值；ETF 专属风险与条件。 */

  function analyzeFundamentalETF(profile, q) {
    const out = { score: null, items: [], notes: [] };
    if (!profile) { out.notes.push('未获取到 ETF 基金资料（规模/净值/经理）'); return out; }
    const price = q && q.price ? q.price : null;
    let premium = null;
    if (price !== null && profile.nav !== null) {
      premium = (price - profile.nav) / profile.nav * 100;
    }
    out.scale = profile.scale; out.scaleMom = profile.scaleMom; out.scaleDate = profile.scaleDate;
    out.nav = profile.nav; out.navDate = profile.navDate;
    out.manager = profile.manager; out.mgrTenure = profile.mgrTenure; out.mgrScale = profile.mgrScale;
    out.trackScore = profile.trackScore; out.stockPct = profile.stockPct;
    out.trackIndex = profile.trackIndex; out.fname = profile.fname;
    out.premium = premium;

    let s = 0, max = 0; const it = out.items;
    // 规模 30（清盘/流动性风险）
    if (out.scale !== null) {
      const sc = out.scale >= 100 ? 30 : out.scale >= 30 ? 24 : out.scale >= 10 ? 18 : out.scale >= 2 ? 10 : 3;
      s += sc; max += 30;
      it.push({ k: '基金规模', v: fmtYi(out.scale * YI), got: sc, full: 30,
        c: out.scale >= 30 ? '规模充裕，流动性与存续风险低' : out.scale >= 2 ? '规模中等' : '规模偏小，关注流动性与清盘风险' });
    }
    // 折溢价 25
    if (premium !== null) {
      const a = Math.abs(premium);
      const sc = a <= 1 ? 25 : a <= 3 ? 20 : a <= 5 ? 14 : a <= 10 ? 8 : 2;
      s += sc; max += 25;
      it.push({ k: '折溢价率', v: (premium >= 0 ? '+' : '') + safe(premium) + '%', got: sc, full: 25,
        c: a <= 1 ? '价格贴近净值，无显著溢价/折价' : premium > 0 ? '存在溢价，留意溢价回归风险' : '小幅折价，或存套利空间' });
    }
    // 跟踪误差控制 20
    if (out.trackScore !== null) {
      const sc = out.trackScore >= 85 ? 20 : out.trackScore >= 70 ? 16 : out.trackScore >= 55 ? 12 : 6;
      s += sc; max += 20;
      it.push({ k: '跟踪误差控制', v: safe(out.trackScore) + ' 分', got: sc, full: 20,
        c: out.trackScore >= 70 ? '跟踪紧密，复制效果好' : '跟踪误差控制一般' });
    }
    // 股票占净比 10
    if (out.stockPct !== null) {
      const sc = out.stockPct >= 90 ? 10 : out.stockPct >= 80 ? 8 : 6;
      s += sc; max += 10;
      it.push({ k: '股票占净比', v: pct(out.stockPct), got: sc, full: 10, c: '权益仓位高，紧密跟踪股票指数' });
    }
    // 规模变动 15
    if (out.scaleMom !== null) {
      const m = parseFloat(String(out.scaleMom).replace('%', ''));
      let sc = 15;
      if (m <= -40) sc = 4; else if (m <= -15) sc = 9; else if (m < 0) sc = 12; else sc = 15;
      s += sc; max += 15;
      it.push({ k: '规模变动(季环比)', v: (m >= 0 ? '+' : '') + safe(m) + '%', got: sc, full: 15,
        c: m >= 0 ? '规模稳中有增' : m <= -40 ? '规模大幅萎缩，需警惕' : '规模小幅回落' });
    }
    out.score = max > 0 ? Math.round(s / max * 100) : null;
    return out;
  }

  function analyzeValuationETF(profile, q, val) {
    const out = { score: null, notes: [] };
    let premium = null;
    if (q && q.price !== null && profile && profile.nav !== null) {
      premium = (q.price - profile.nav) / profile.nav * 100;
    }
    out.premium = premium;
    out.curPE = (val && val[0]) ? val[0].pe : null;
    out.curPB = (val && val[0]) ? val[0].pb : null;
    out.asOf = (val && val[0]) ? val[0].date : (profile ? profile.navDate : null);
    out.hasValSeries = !!(val && val.length);
    // ETF 估值核心=折溢价：每 1% 溢价扣 6 分
    if (premium !== null) {
      const a = Math.abs(premium);
      out.score = Math.round(clamp(100 - a * 6, 0, 100));
      out.level = premium > 3 ? '溢价偏高' : premium > 0 ? '小幅溢价' : premium > -3 ? '贴近净值' : '折价';
    } else {
      out.notes.push('折溢价数据不足，无法评估场内价格相对净值的偏离');
    }
    return out;
  }

  function buildRisksETF(fund, val, tech, q, profile) {
    const risks = [];
    if (fund.premium !== null) {
      const a = Math.abs(fund.premium);
      if (fund.premium > 5) {
        risks.push({ type: '估值', level: fund.premium > 10 ? '高' : '中',
          desc: '场内价格较净值溢价 ' + safe(fund.premium) + '%，存在溢价回归风险，高位买入可能承受价格向净值靠拢的回撤',
          trigger: '触发信号：溢价率由正转负或快速收敛至 0 附近' });
      } else if (fund.premium < -5) {
        risks.push({ type: '估值', level: '中',
          desc: '场内价格较净值折价 ' + safe(Math.abs(fund.premium)) + '%，虽可能隐含套利空间，也反映抛压或流动性折价',
          trigger: '触发信号：折价持续扩大' });
      } else {
        risks.push({ type: '估值', level: '低',
          desc: '折溢价率 ' + safe(fund.premium) + '%，价格紧贴净值，估值层面无显著偏离',
          trigger: '需关注：溢价率突破 5% 即触发回归风险' });
      }
    } else {
      risks.push({ type: '估值', level: '中', desc: '折溢价数据未获取，无法判断场内价格相对净值的偏离', trigger: '建议人工核对场内价格与基金净值' });
    }
    if (fund.scale !== null) {
      if (fund.scale < 2) {
        risks.push({ type: '经营', level: '高',
          desc: '基金规模仅 ' + safe(fund.scale) + '亿，规模过小，日常流动性偏弱且面临清盘（迷你基金）风险',
          trigger: '触发信号：规模跌破 0.5 亿或日均成交额大幅萎缩' });
      } else if (fund.scale < 10) {
        risks.push({ type: '经营', level: '中',
          desc: '基金规模 ' + safe(fund.scale) + '亿，流动性一般，大额申赎可能冲击价格',
          trigger: '触发信号：单日成交额持续低于 5000 万' });
      } else {
        risks.push({ type: '经营', level: '低',
          desc: '基金规模 ' + safe(fund.scale) + '亿，规模充裕，流动性与存续风险低',
          trigger: '需跟踪：规模季环比大幅下滑' });
      }
    } else {
      risks.push({ type: '经营', level: '中', desc: '基金规模未获取，流动性风险无法评估', trigger: '建议核对基金最新规模' });
    }
    if (fund.trackScore !== null && fund.trackScore < 55) {
      risks.push({ type: '经营', level: '中',
        desc: '跟踪误差控制评分仅 ' + safe(fund.trackScore) + '，指数复制效果一般，超额偏离可能拖累收益',
        trigger: '触发信号：跟踪误差评分持续低于 50' });
    }
    if (fund.stockPct !== null && fund.stockPct < 90) {
      risks.push({ type: '经营', level: '低',
        desc: '股票占净比 ' + pct(fund.stockPct) + '，含一定现金/债券仓位，属抽样复制或应对申赎的常规配置',
        trigger: '需关注：股票仓位过低可能放大跟踪偏离' });
    }
    const idx = fund.trackIndex || '标的指数';
    risks.push({ type: '政策', level: '中',
      desc: '跟踪「' + (idx || '未获取') + '」，受该指数成份股所在行业监管、产业政策与宏观景气度影响；若指数含单一行业权重过高，行业政策变化会集中传导',
      trigger: '需持续跟踪：跟踪指数编制调整、成份股行业政策变化' });
    return risks;
  }

  function buildConditionsETF(tech, val, fund, q) {
    const c = []; const price = q && q.price;
    if (fund.premium !== null && fund.premium > 0) {
      c.push({ cond: '场内溢价率由当前 +' + safe(fund.premium) + '% 继续扩大至 10% 以上',
        then: '溢价回归风险快速累积，价格向净值靠拢的回撤概率上升，宜回避追高' });
    }
    if (fund.scale !== null) {
      c.push({ cond: '基金规模由当前 ' + safe(fund.scale) + '亿 季环比下滑超过 40%',
        then: '流动性与存续风险上升，需重新评估该 ETF 的可投资性' });
    }
    if (tech.support && price) {
      c.push({ cond: '价格有效跌破关键支撑 ' + safe(tech.support) + ' 元',
        then: '原有上行结构破坏，趋势转弱，转为防守观察' });
    }
    if (tech.ma60) {
      c.push({ cond: '收盘价连续 3 日运行于 60 日均线 ' + safe(tech.ma60) + ' 之下',
        then: '中期趋势走坏信号，需重新评估持有逻辑' });
    }
    if (val.premium !== null) {
      c.push({ cond: '溢价率回落至 0 附近且标的指数基本面无恶化',
        then: '价格紧贴净值、无泡沫，属于价格先跌情形，值得重点跟踪' });
    }
    return c;
  }

  function summarizeETF(fund, val, tech, cap, risks, q, profile) {
    const parts = [
      { k: '基本盘(规模/折溢价/跟踪)', v: fund.score, w: 0.42 },
      { k: '估值(折溢价)', v: val.score, w: 0.20 },
      { k: '技术面', v: tech.score, w: 0.15 },
      { k: '资金面', v: cap.score, w: 0.10 },
      { k: '风险', v: riskScore(risks), w: 0.13 }
    ];
    let sum = 0, wsum = 0;
    parts.forEach(function (p) { if (p.v !== null && p.v !== undefined) { sum += p.v * p.w; wsum += p.w; } });
    const total = wsum > 0 ? Math.round(sum / wsum) : null;
    let rating, cls;
    if (total === null) { rating = '数据不足'; cls = 'r-neut'; }
    else if (total >= 75) { rating = '配置价值占优'; cls = 'r-bull'; }
    else if (total >= 62) { rating = '中性偏积极'; cls = 'r-mild'; }
    else if (total >= 48) { rating = '中性'; cls = 'r-neut'; }
    else { rating = '偏谨慎'; cls = 'r-bear'; }
    const nm = (q && q.name) || (profile && profile.fname) || '该ETF';
    const bits = [];
    bits.push(nm + (profile && profile.trackIndex ? ('（跟踪' + profile.trackIndex + '）') : ''));
    if (fund.scale !== null) bits.push('规模 ' + safe(fund.scale) + '亿');
    if (fund.premium !== null) bits.push('折溢价 ' + (fund.premium >= 0 ? '+' : '') + safe(fund.premium) + '%');
    if (fund.trackScore !== null) bits.push('跟踪误差控制 ' + safe(fund.trackScore) + '分');
    bits.push('技术面' + tech.trend);
    const highRisk = risks.filter(function (r) { return r.level === '高'; });
    const keyRisk = highRisk.length ? highRisk[0]
      : risks.filter(function (r) { return r.level === '中'; })[0] || risks[0];
    const verdict = bits.join('，') + '；综合评分 ' + (total === null ? '不可计算' : total + ' 分')
      + '，最需关注的是' + (keyRisk ? keyRisk.type + '风险' : '外部环境变化') + '。';
    return { total: total, rating: rating, cls: cls, parts: parts, verdict: verdict, keyRisk: keyRisk };
  }

  function runETF(raw) {
    const fund = analyzeFundamentalETF(raw.etfProfile, raw.quote);
    const val = analyzeValuationETF(raw.etfProfile, raw.quote, raw.valuation);
    const tech = analyzeTechnical(raw.kline, raw.quote);
    const cap = analyzeCapital(raw.fundFlow, raw.quote, raw.kline);
    const risks = buildRisksETF(fund, val, tech, raw.quote, raw.etfProfile);
    const conds = buildConditionsETF(tech, val, fund, raw.quote);
    const sum = summarizeETF(fund, val, tech, cap, risks, raw.quote, raw.etfProfile);
    if (raw.etfProfile && raw.etfProfile.navSeries) fund.navSeries = raw.etfProfile.navSeries;
    return { fundamental: fund, valuation: val, technical: tech, capital: cap, risks: risks, conditions: conds, summary: sum, isETF: true };
  }

  global.Analyzer = {
    run: run, runETF: runETF, fmtYi: fmtYi, pct: pct, safe: safe,
    percentile: percentile, avg: avg, ma: ma
  };
})(window);
