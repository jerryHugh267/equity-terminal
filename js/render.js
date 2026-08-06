/* =========================================================
 *  render.js  —  结果渲染
 * ========================================================= */
(function (global) {
  'use strict';

  const A = global.Analyzer;
  const fmtYi = A.fmtYi, pct = A.pct, safe = A.safe;

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
  function sign(v, d) {
    if (v === null || v === undefined) return '未获取';
    return (v > 0 ? '+' : '') + Number(v).toFixed(d === undefined ? 2 : d);
  }
  function money(v) {
    if (v === null || v === undefined) return '未获取';
    const a = Math.abs(v);
    if (a >= 1e12) return (v / 1e12).toFixed(2) + '万亿';
    if (a >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (a >= 1e4) return (v / 1e4).toFixed(2) + '万';
    return v.toFixed(0);
  }
  function scColor(v) {
    if (v === null) return '#5d6d80';
    return v >= 75 ? '#00c176' : v >= 60 ? '#00d9ff' : v >= 45 ? '#f5b301' : '#ff4d5e';
  }
  function panel(idx, title, note, body) {
    return '<section class="panel"><div class="panel-head">'
      + '<span class="panel-idx">' + idx + '</span>'
      + '<span class="panel-title">' + title + '</span>'
      + (note ? '<span class="panel-note">' + esc(note) + '</span>' : '')
      + '</div>' + body + '</section>';
  }

  /* ---------- 头部 ---------- */
  /**
   * PE 取值优先级：腾讯行情盘中动态 PE(TTM) > 东财估值序列 T-1 值。
   * PB 一律用东财 PB_MRQ —— 腾讯行情的市净率字段口径不同（茅台 7.26 vs 东财 6.23）。
   */
  function head(q, prof, stamp, val) {
    const c = cls(q.chgPct);

    const livePE = (q && q.peTTM !== null && q.peTTM !== undefined
      && !isNaN(q.peTTM) && q.peTTM !== 0);
    const t1PE = (val && val.curPE !== null && val.curPE !== undefined && !isNaN(val.curPE));
    let peLabel = 'PE(TTM)', peShow = '未获取';
    if (livePE) { peShow = safe(q.peTTM); peLabel = 'PE(TTM)·盘中'; }
    else if (t1PE) { peShow = safe(val.curPE); peLabel = 'PE(TTM)·前收'; }

    const pbRaw = (val && val.curPB !== null && val.curPB !== undefined && !isNaN(val.curPB))
      ? val.curPB : null;
    const pbShow = (pbRaw !== null) ? safe(pbRaw) : '未获取';
    const pbLabel = (pbRaw !== null) ? '市净率·前收' : '市净率';

    const m = [
      ['总市值', money(q.mktCap)],
      ['流通市值', money(q.floatCap)],
      [peLabel, peShow],
      [pbLabel, pbShow],
      ['换手率', pct(q.turnover)],
      ['量比', safe(q.volRatio)],
      ['振幅', pct(q.amplitude)],
      ['成交额', money(q.amount)],
      ['今开', safe(q.open)],
      ['昨收', safe(q.preClose)]
    ];

    const tick = q.tickTime
      ? '行情时间 <b id="tickTime">' + esc(q.tickTime) + '</b>'
      : '行情时间 <b id="tickTime">' + esc(stamp || '') + '</b>';

    return '<div class="stock-head" id="stockHead"><div class="sh-top"><div>'
      + '<div class="sh-name">' + esc(q.name) + '</div>'
      + '<div class="sh-code">' + esc(q.code)
      + (prof && prof.industry ? ' · ' + esc(prof.industry) : '')
      + '</div></div><div class="sh-price-wrap">'
      + '<div class="sh-price ' + c + '">' + safe(q.price) + '</div>'
      + '<div class="sh-chg ' + c + '">' + sign(q.chg) + '　' + sign(q.chgPct) + '%</div>'
      + '<div class="sh-tick">' + tick
      + '<button type="button" class="refresh-btn" id="refreshQuote">'
      + '<span class="refresh-icon">⟳</span>'
      + '<span class="refresh-label">刷新行情</span>'
      + '</button>'
      + '</div>'
      + '</div></div><div class="metrics-grid">'
      + m.map(function (x) {
        return '<div class="metric"><div class="metric-label">' + x[0]
          + '</div><div class="metric-value">' + x[1] + '</div></div>';
      }).join('')
      + '</div></div>';
  }

  /* ---------- 结论 ---------- */
  function verdict(sum) {
    return '<div class="verdict">'
      + '<div class="verdict-label">◈ 一句话结论</div>'
      + '<div class="verdict-text">' + esc(sum.verdict) + '</div>'
      + '<div class="verdict-foot">'
      + '<span class="rating-badge ' + sum.cls + '">' + esc(sum.rating) + '</span>'
      + '<span class="score-total">综合评分 <b>' + (sum.total === null ? '—' : sum.total)
      + '</b> / 100</span></div></div>';
  }

  /* ---------- 评分卡 ---------- */
  function scoreCard(sum, note) {
    const bars = sum.parts.map(function (p) {
      const v = p.v === null || p.v === undefined ? 0 : p.v;
      const col = scColor(p.v);
      return '<div class="sb-row">'
        + '<span class="sb-name">' + esc(p.k) + '</span>'
        + '<span class="sb-track"><span class="sb-fill" style="width:' + v
        + '%;background:' + col + '"></span></span>'
        + '<span class="sb-val" style="color:' + col + '">'
        + (p.v === null ? '—' : v) + '</span></div>';
    }).join('');
    const radar = Charts.radar(sum.parts);
    const noteTxt = note || '权重：基本面42% 估值23% 技术15% 资金10% 风险10%';
    return panel('03', '多维评分卡', noteTxt,
      '<div class="score-layout"><div>' + radar + '</div>'
      + '<div class="sb-bars score-bars">' + bars + '</div></div>');
  }

  /* ---------- 基本盘 ---------- */
  function fundamental(f) {
    let h = '';

    // 生意模式
    const prof = f.profile;
    h += '<div class="block"><div class="block-title">生意模式与主营</div><div class="block-body">';
    if (prof && (prof.mainBusiness || prof.industry)) {
      h += '所属行业：<b>' + esc(prof.industry || '未获取') + '</b>；主营业务：<b>'
        + esc(prof.mainBusiness || '未获取') + '</b>'
        + (prof.province ? '；注册地：' + esc(prof.province) : '') + '。';
    } else {
      h += '公司概况数据未获取。';
    }
    h += '</div></div>';

    // 业务结构
    if (f.composition && f.composition.items && f.composition.items.length) {
      const items = f.composition.items;
      h += '<div class="block"><div class="block-title">业务结构占比（' + esc(f.composition.date)
        + '）</div><div class="tbl-wrap"><table><thead><tr>'
        + '<th>业务/项目</th><th>营业收入</th><th>营收占比</th><th>毛利率</th></tr></thead><tbody>'
        + items.map(function (x) {
          return '<tr><td>' + esc(x.name) + '</td><td>' + money(x.income) + '</td><td>'
            + pct(x.ratio, 2) + '</td><td>' + pct(x.grossRatio, 2) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }

    // 体检表
    if (f.annual && f.annual.length) {
      const rows = f.annual.slice().reverse();   // 展示按年份升序（与营收图一致），annual 本身为最新在前
      const hdr = rows.map(function (r) { return '<th>' + esc(r.date.slice(0, 4)) + '</th>'; }).join('');
      function line(label, fn) {
        return '<tr><td>' + label + '</td>'
          + rows.map(function (r) { return '<td>' + fn(r) + '</td>'; }).join('') + '</tr>';
      }
      h += '<div class="block"><div class="block-title">基本盘体检表（年度）</div>'
        + '<div class="tbl-wrap"><table><thead><tr><th>指标</th>' + hdr + '</tr></thead><tbody>'
        + line('营业收入', function (r) { return money(r.revenue); })
        + line('营收同比', function (r) {
          return r.revYoY === null ? '未获取'
            : '<span class="' + cls(r.revYoY) + '">' + sign(r.revYoY) + '%</span>';
        })
        + line('归母净利润', function (r) { return money(r.netProfit); })
        + line('净利同比', function (r) {
          return r.npYoY === null ? '未获取'
            : '<span class="' + cls(r.npYoY) + '">' + sign(r.npYoY) + '%</span>';
        })
        + line('销售毛利率', function (r) { return pct(r.grossMargin); })
        + line('销售净利率', function (r) { return pct(r.netMargin); })
        + line('ROE(加权)', function (r) { return pct(r.roe); })
        + line('资产负债率', function (r) { return pct(r.debtRatio); })
        + line('每股经营现金流', function (r) { return safe(r.cfoPerShare); })
        + line('每股收益', function (r) { return safe(r.eps); })
        + '</tbody></table></div>' + Charts.revenue(f.annual) + '</div>';
    }

    // 最新报告期
    if (f.latest && f.latest.type !== '年报') {
      const L = f.latest;
      h += '<div class="block"><div class="block-title">最新报告期（' + esc(L.date) + ' '
        + esc(L.type) + '）</div><div class="block-body">'
        + '营收 <b>' + money(L.revenue) + '</b>（同比 <span class="' + cls(L.revYoY) + '">'
        + sign(L.revYoY) + '%</span>），归母净利 <b>' + money(L.netProfit)
        + '</b>（同比 <span class="' + cls(L.npYoY) + '">' + sign(L.npYoY) + '%</span>），'
        + '毛利率 ' + pct(L.grossMargin) + '，净利率 ' + pct(L.netMargin)
        + '，ROE ' + pct(L.roe) + '，资产负债率 ' + pct(L.debtRatio) + '。'
        + '</div></div>';
    }

    // 财务健康度 + 成长质量
    h += '<div class="block"><div class="block-title">财务健康度与成长质量</div><div class="block-body">';
    const bits = [];
    if (f.revCAGR !== null) bits.push('近3年营收复合增速 <span class="ev">' + pct(f.revCAGR) + '</span>');
    if (f.npCAGR !== null) bits.push('净利复合增速 <span class="ev">' + pct(f.npCAGR) + '</span>');
    if (f.cashMatch !== null) {
      bits.push('每股经营现金流/每股收益 = <span class="ev">' + safe(f.cashMatch)
        + '</span>（' + (f.cashMatch >= 0.9 ? '利润现金含量充足'
          : f.cashMatch >= 0.6 ? '现金回款中等' : '利润与现金背离，需警惕') + '）');
    }
    if (f.gmTrend !== null) {
      bits.push('毛利率同比' + (f.gmTrend >= 0 ? '提升' : '下滑') + ' <span class="ev">'
        + safe(Math.abs(f.gmTrend)) + '</span> 个百分点');
    }
    if (f.roeTrend !== null) {
      bits.push('ROE 同比' + (f.roeTrend >= 0 ? '提升' : '下降') + ' <span class="ev">'
        + safe(Math.abs(f.roeTrend)) + '</span> 个百分点');
    }
    h += bits.length ? bits.join('；') + '。' : '成长性与现金流指标数据不足。';
    h += '</div></div>';

    // 评分明细
    if (f.items && f.items.length) {
      h += '<div class="block"><div class="block-title">基本面评分明细（'
        + (f.score === null ? '—' : f.score) + '/100）</div>'
        + '<div class="tbl-wrap"><table><thead><tr><th>维度</th><th>数值</th><th>得分</th>'
        + '<th style="text-align:left">判断依据</th></tr></thead><tbody>'
        + f.items.map(function (x) {
          return '<tr><td>' + esc(x.k) + '</td><td>' + esc(x.v) + '</td><td>'
            + x.got + '/' + x.full + '</td><td style="text-align:left;font-family:inherit;color:#93a4b8">'
            + esc(x.c) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }
    return panel('04', '基本盘拆解（核心）', '数据源：东方财富 F10 财务主要指标', h);
  }

  /* ---------- 估值 ---------- */
  function valuation(v, research) {
    let h = '';
    if (v.curPE === undefined || v.curPE === null) {
      h += '<p class="na-tip">估值数据未获取</p>';
    } else {
      h += '<div class="metrics-grid" style="margin-bottom:18px">'
        + mt('PE(TTM)', safe(v.curPE))
        + mt('PB(MRQ)', safe(v.curPB))
        + mt('PE历史分位', v.pePctl === null ? '未获取' : pct(v.pePctl, 1))
        + mt('PB历史分位', v.pbPctl === null ? '未获取' : pct(v.pbPctl, 1))
        + mt('区间最低PE', safe(v.peMin))
        + mt('区间最高PE', safe(v.peMax))
        + mt('区间均值PE', safe(v.peAvg))
        + mt('样本年限', v.years + '年')
        + '</div>';

      h += '<div class="block"><div class="block-title">估值结论</div><div class="block-body">';
      if (v.pePctl !== null) {
        h += '当前 PE(TTM) <b>' + safe(v.curPE) + '</b>，位于近 ' + v.years + ' 年 <span class="ev">'
          + safe(v.pePctl, 1) + '%</span> 分位，<b>' + esc(v.level) + '</b>。'
          + '区间内 PE 波动于 ' + safe(v.peMin) + ' ~ ' + safe(v.peMax)
          + '，均值 ' + safe(v.peAvg) + '。';
        h += v.pePctl <= 30
          ? '从历史纵向对比看，当前价格对应的估值处于相对低位区间，但需同时确认基本面未发生趋势性恶化——低估值也可能是市场对未来盈利下修的提前反映。'
          : v.pePctl >= 70
            ? '从历史纵向对比看，当前估值已处于相对高位，隐含了较高的业绩增长预期，对业绩不及预期的容错空间较小。'
            : '当前估值处于历史中枢附近，既无明显低估保护，也未进入历史高危区间。';
      } else {
        h += '估值历史分位样本不足，无法给出分位判断。';
      }
      if (research && research.consensusPE) {
        h += '　券商一致预期今年 PE 约 <span class="ev">' + safe(research.consensusPE)
          + '</span>（' + research.orgCount + ' 家机构近一年研报均值）。';
      }
      h += '</div></div>';
      h += Charts.pe(v._series || []);
    }
    return panel('05', '估值分析', v.asOf ? '估值数据截至 ' + v.asOf : '', h);
  }
  function mt(label, val) {
    return '<div class="metric"><div class="metric-label">' + label
      + '</div><div class="metric-value">' + val + '</div></div>';
  }

  /* ---------- 技术 ---------- */
  function technical(t, kl, q) {
    let h = '';
    if (t.score === null) return panel('06', '技术面', '', '<p class="na-tip">' + (t.notes[0] || 'K线数据不足') + '</p>');
    h += '<div class="metrics-grid" style="margin-bottom:18px">'
      + mt('MA5', safe(t.ma5)) + mt('MA20', safe(t.ma20))
      + mt('MA60', safe(t.ma60)) + mt('MA120', safe(t.ma120))
      + mt('近20日涨跌', sign(t.chg20) + '%')
      + mt('近60日涨跌', sign(t.chg60) + '%')
      + mt('60日最高', safe(t.high60)) + mt('60日最低', safe(t.low60))
      + '</div>';
    h += '<div class="block"><div class="block-title">趋势与量价</div><div class="block-body">'
      + '主趋势：<b>' + esc(t.trend) + '</b>。'
      + '关键支撑 <span class="ev">' + safe(t.support) + '</span>，'
      + '关键压力 <span class="ev">' + safe(t.resist) + '</span>'
      + '（取近60日高低点与 MA20/MA60 中距现价最近者）。'
      + '量价特征：<b>' + esc(t.volPrice) + '</b>'
      + (t.volRatio5_20 !== null ? '（5日均量/20日均量 = ' + safe(t.volRatio5_20) + '）' : '')
      + '。'
      + (t.posInRange !== null ? '当前价位于近60日振幅的 <span class="ev">'
        + safe(t.posInRange, 1) + '%</span> 位置。' : '')
      + '</div></div>';
    h += Charts.price(kl);
    return panel('06', '技术面', '基于前复权日K线', h);
  }

  /* ---------- 资金 ---------- */
  function capital(c) {
    return panel('07', '资金面', '',
      '<div id="capitalBody">' + capitalBody(c) + '</div>');
  }

  /** 如实反映主力资金的实际命中来源，未获取时不遮掩 */
  function capitalNote(c) {
    if (!c || c.mainNet === undefined || c.mainNet === null) return '主力资金：未获取';
    return '主力资金来源：' + (c.source || '公开接口') + ' · 当日实时累计';
  }

  function capitalBody(c) {
    let h = '<div class="src-tag">' + esc(capitalNote(c)) + '</div>';
    if (c.mainNet === undefined || c.mainNet === null) {
      h += '<p class="na-tip">主力资金数据未获取：已依次尝试新浪财经与东方财富接口，'
        + '均未返回有效数据，故不对资金流向作出判断。</p>';
    } else {
      h += '<div class="metrics-grid" style="margin-bottom:18px">'
        + mt('主力净流入', '<span class="' + cls(c.mainNet) + '">' + money(c.mainNet) + '</span>')
        + mt('主力净占比', '<span class="' + cls(c.mainPct) + '">' + sign(c.mainPct) + '%</span>')
        + mt('超大单', '<span class="' + cls(c.superNet) + '">' + money(c.superNet) + '</span>')
        + mt('大单', '<span class="' + cls(c.bigNet) + '">' + money(c.bigNet) + '</span>')
        + mt('中单', '<span class="' + cls(c.midNet) + '">' + money(c.midNet) + '</span>')
        + mt('小单', '<span class="' + cls(c.smallNet) + '">' + money(c.smallNet) + '</span>')
        + '</div>';
      h += '<div class="block"><div class="block-title">资金结构解读</div><div class="block-body">'
        + esc(c.desc) + '。超大单与大单合计 <span class="ev">' + money(c.bigSum)
        + '</span>，' + (c.bigSum > 0
          ? '机构与大户资金呈净买入，短期承接力量偏强。'
          : '机构与大户资金呈净卖出，短期承接力量偏弱。')
        + '</div></div>';
    }
    h += '<div class="block"><div class="block-title">北向资金</div><div class="block-body">'
      + '<span style="color:#ff9f45">未获取</span>：' + esc(c.northNote)
      + '，故本报告不对北向持仓变化作出判断。</div></div>';
    return h;
  }

  /* ---------- 消息面 ---------- */
  function news(anns, research) {
    let h = '';
    if (research && research.total) {
      const d = research.dist;
      h += '<div class="block"><div class="block-title">券商研报评级（近一年）</div>'
        + '<div class="block-body">近一年共 <b>' + research.total + '</b> 篇研报，覆盖机构 <b>'
        + research.orgCount + '</b> 家；评级分布：买入 ' + d.buy + ' / 增持·推荐 ' + d.add
        + ' / 中性·持有 ' + d.neutral + ' / 减持·卖出 ' + d.reduce + '。'
        + (research.consensusPE ? '一致预期今年 PE 约 ' + safe(research.consensusPE) + '。' : '')
        + '<br><span style="font-size:11px;color:#5d6d80">注：券商评级为第三方观点，仅作参考，不代表本报告立场。</span>'
        + '</div></div>';
      if (research.latest && research.latest.length) {
        h += '<div class="block"><div class="block-title">最新研报</div>'
          + research.latest.map(function (r) {
            const t = (r.url ? '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">'
              + esc(r.title) + '</a>' : esc(r.title));
            return '<div class="news-item"><span class="news-date">' + esc(r.date)
              + '</span><span class="news-title">' + t
              + '　<span style="color:#5d6d80">— ' + esc(r.org) + '</span></span>'
              + '<span class="news-date" style="color:#f5b301">' + esc(r.rating) + '</span></div>';
          }).join('') + '</div>';
      }
    }
    if (anns && anns.length) {
      const cut = new Date(Date.now() - 30 * 864e5);
      const recent = anns.filter(function (a) { return a.date && new Date(a.date) >= cut; });
      const show = (recent.length ? recent : anns).slice(0, 12);
      h += '<div class="block"><div class="block-title">近期公告（'
        + (recent.length ? '近30天 ' + recent.length + ' 条' : '最新 ' + show.length + ' 条')
        + '）</div>'
        + show.map(function (a) {
          return '<div class="news-item"><span class="news-date">' + esc(a.date)
            + '</span><span class="news-title">'
            + (a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">'
              + esc(a.title) + '</a>' : esc(a.title))
            + '</span><span class="news-date">' + esc(a.column) + '</span></div>';
        }).join('') + '</div>';
    }
    if (!h) h = '<p class="na-tip">公告与研报数据未获取</p>';
    return panel('08', '消息面', '仅取标题与评级，未纳入全文', h);
  }

  /* ---------- 风险 ---------- */
  function risks(list) {
    const map = { '财务': 'rk-fin', '经营': 'rk-op', '估值': 'rk-val', '政策': 'rk-pol' };
    const lv = { '高': 'lv-high', '中': 'lv-mid', '低': 'lv-low' };
    const body = list.map(function (r) {
      return '<div class="risk-item">'
        + '<span class="risk-tag ' + (map[r.type] || 'rk-pol') + '">' + esc(r.type) + '</span>'
        + '<div class="risk-body"><div class="risk-desc">' + esc(r.desc) + '</div>'
        + '<div class="risk-trigger">' + esc(r.trigger) + '</div></div>'
        + '<span class="risk-level ' + (lv[r.level] || 'lv-low') + '">' + esc(r.level) + '风险</span>'
        + '</div>';
    }).join('');
    return panel('09', '风险清单', '财务 / 经营 / 估值 / 政策 四类', body);
  }

  /* ---------- 观察条件 ---------- */
  function conditions(list) {
    const body = '<div class="cond-note">以下为条件观察框架，用于跟踪基本面与趋势的变化信号，'
      + '不构成任何买入或卖出建议。</div>'
      + list.map(function (c) {
        return '<div class="cond-row"><div class="cond-if">若 ' + c.cond + '</div>'
          + '<div class="cond-arrow">→</div>'
          + '<div class="cond-then">' + esc(c.then) + '</div></div>';
      }).join('');
    return panel('10', '观察条件（条件框架）', '非买卖指令', body);
  }

  /* ---------- 数据来源 ---------- */
  function sources(srcList, stamp) {
    const body = '<div class="src-grid">' + srcList.map(function (s) {
      return '<div class="src-item"><div class="src-name">' + esc(s.name)
        + ' <span class="' + (s.ok ? 'src-ok' : 'src-na') + '">'
        + (s.ok ? '● 已获取' : '○ 未获取') + '</span></div>'
        + '<div class="src-meta">' + esc(s.api) + '<br>时点：' + esc(s.time || stamp) + '</div></div>';
    }).join('') + '</div>';
    return panel('11', '数据来源与时点', '全部数据动态抓取自公开接口', body);
  }

  /* ---------- 免责 ---------- */
  function disclaimer(stamp) {
    return '<section class="panel"><div class="panel-head">'
      + '<span class="panel-idx">12</span><span class="panel-title">免责声明</span></div>'
      + '<div class="disclaimer"><b>以上内容基于公开数据和量化分析，仅供参考，不构成投资建议。'
      + '市场有风险，投资需谨慎。</b><br>'
      + '本报告全部数据抓取自东方财富公开数据接口，生成时点为 ' + esc(stamp) + '。'
      + '数据可能存在延迟、口径差异或接口变更导致的偏差，请以上市公司正式公告及交易所披露为准。'
      + '报告中的评分、分位与条件框架均为基于历史数据的量化计算结果，不预测未来股价走势，'
      + '亦不构成任何形式的买卖指令。使用者据此操作，风险自担。</div></section>';
  }

  /* =================== ETF 渲染（场内交易型开放式指数基金） =================== */
  /* 复用 render.js 内既有：verdict / scoreCard / panel / mt / technical / capital
     / news / risks / conditions / sources / disclaimer / esc / cls / sign / money / pct / safe */

  function etfHead(q, profile, stamp) {
    const c = cls(q.chgPct);
    const premium = (q && q.price != null && profile && profile.nav != null)
      ? (q.price - profile.nav) / profile.nav * 100 : null;
    const m = [
      ['基金规模', profile && profile.scale != null ? safe(profile.scale) + '亿' : '未获取'],
      ['折溢价率', premium != null ? (premium >= 0 ? '+' : '') + safe(premium) + '%' : '未获取'],
      ['跟踪指数', profile && profile.trackIndex ? profile.trackIndex : '未获取'],
      ['基金经理', profile && profile.manager ? profile.manager : '未获取'],
      ['单位净值', profile && profile.nav != null ? safe(profile.nav) : '未获取'],
      ['成交额', money(q.amount)],
      ['换手率', pct(q.turnover)],
      ['振幅', pct(q.amplitude)]
    ];
    const tick = q.tickTime
      ? '行情时间 <b id="tickTime">' + esc(q.tickTime) + '</b>'
      : '行情时间 <b id="tickTime">' + esc(stamp || '') + '</b>';
    return '<div class="stock-head" id="stockHead"><div class="sh-top"><div>'
      + '<div class="sh-name">' + esc(q.name) + '</div>'
      + '<div class="sh-code">' + esc(q.code)
      + (profile && profile.trackIndex ? ' · 跟踪' + esc(profile.trackIndex) : '')
      + '</div></div><div class="sh-price-wrap">'
      + '<div class="sh-price ' + c + '">' + safe(q.price) + '</div>'
      + '<div class="sh-chg ' + c + '">' + sign(q.chg) + '　' + sign(q.chgPct) + '%</div>'
      + '<div class="sh-tick">' + tick
      + '<button type="button" class="refresh-btn" id="refreshQuote">'
      + '<span class="refresh-icon">⟳</span>'
      + '<span class="refresh-label">刷新行情</span>'
      + '</button>'
      + '</div>'
      + '</div></div><div class="metrics-grid">'
      + m.map(function (x) {
        return '<div class="metric"><div class="metric-label">' + esc(x[0])
          + '</div><div class="metric-value">' + x[1] + '</div></div>';
      }).join('')
      + '</div></div>';
  }

  function fundamentalETF(f) {
    let h = '';

    // 基金概况
    h += '<div class="block"><div class="block-title">基金概况</div><div class="block-body">';
    const bits = [];
    if (f.fname) bits.push('基金名称：<b>' + esc(f.fname) + '</b>');
    if (f.trackIndex) bits.push('跟踪指数：<b>' + esc(f.trackIndex) + '</b>');
    if (f.manager) bits.push('基金经理：<b>' + esc(f.manager) + '</b>'
      + (f.mgrTenure ? ('（任职 ' + esc(f.mgrTenure) + '）') : ''));
    if (f.mgrScale != null) bits.push('在管规模：<b>' + safe(f.mgrScale) + '亿</b>');
    h += bits.length ? bits.join('；') + '。' : '基金资料数据未获取。';
    h += '</div></div>';

    // 关键指标
    h += '<div class="metrics-grid" style="margin-bottom:18px">'
      + mt('基金规模', f.scale != null ? safe(f.scale) + '亿' : '未获取')
      + mt('规模季环比', f.scaleMom != null
        ? (function () { const v = parseFloat(String(f.scaleMom).replace('%', '')); return (v >= 0 ? '+' : '') + safe(v) + '%'; })()
        : '未获取')
      + mt('单位净值', f.nav != null ? safe(f.nav) : '未获取')
      + mt('折溢价率', f.premium != null ? (f.premium >= 0 ? '+' : '') + safe(f.premium) + '%' : '未获取')
      + mt('跟踪误差控制', f.trackScore != null ? safe(f.trackScore) + ' 分' : '未获取')
      + mt('股票占净比', f.stockPct != null ? pct(f.stockPct) : '未获取')
      + '</div>';

    // 净值走势
    if (f.navSeries && f.navSeries.length >= 2) {
      h += '<div class="block"><div class="block-title">单位净值走势（近120个交易日）</div>'
        + Charts.nav(f.navSeries) + '</div>';
    }

    // 评分明细
    if (f.items && f.items.length) {
      h += '<div class="block"><div class="block-title">基本盘评分明细（'
        + (f.score === null ? '—' : f.score) + '/100）</div>'
        + '<div class="tbl-wrap"><table><thead><tr><th>维度</th><th>数值</th><th>得分</th>'
        + '<th style="text-align:left">判断依据</th></tr></thead><tbody>'
        + f.items.map(function (x) {
          return '<tr><td>' + esc(x.k) + '</td><td>' + esc(x.v) + '</td><td>'
            + x.got + '/' + x.full + '</td><td style="text-align:left;font-family:inherit;color:#93a4b8">'
            + esc(x.c) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }
    return panel('04', '基本盘拆解（核心）', '数据源：东方财富基金全景(pingzhongdata)', h);
  }

  function valuationETF(v, q, profile) {
    let h = '';
    const nav = profile && profile.nav != null ? profile.nav : null;
    if (v.premium === null) {
      h += '<p class="na-tip">折溢价数据未获取，无法评估场内价格相对净值的偏离</p>';
    } else {
      const a = Math.abs(v.premium);
      h += '<div class="metrics-grid" style="margin-bottom:18px">'
        + mt('场内价格', q.price != null ? safe(q.price) : '未获取')
        + mt('单位净值', nav != null ? safe(nav) : '未获取')
        + mt('折溢价率', (v.premium >= 0 ? '+' : '') + safe(v.premium) + '%')
        + mt('溢价水平', esc(v.level || ''))
        + mt('估值评分', v.score == null ? '—' : v.score)
        + '</div>';
      h += '<div class="block"><div class="block-title">估值结论</div><div class="block-body">';
      if (v.premium > 0) {
        h += '场内价格较单位净值 <b>溢价 ' + safe(v.premium) + '%</b>。溢价越高，价格向净值回归的回撤风险越大——'
          + (v.premium > 5 ? '当前溢价已处于偏高水平，追高买入需格外谨慎。'
            : '当前溢价幅度温和，但仍需关注其收敛。');
      } else if (v.premium < 0) {
        h += '场内价格较单位净值 <b>折价 ' + safe(Math.abs(v.premium)) + '%</b>。折价既可能反映抛压或流动性折价，'
          + '也隐含“场外申赎套利”空间（折价买入、按净值赎回）。';
      } else {
        h += '场内价格紧贴单位净值，折溢价处于中性区间，场内价格基本反映净值。';
      }
      h += 'ETF 的场内估值核心在于<strong>折溢价</strong>，而非传统 PE/PB——折溢价直接决定你是用净值还是溢价买入一篮子股票。'
        + '本项评分以“每 1% 溢价扣 6 分”的保守口径给出。';
      h += '</div></div>';
    }
    return panel('05', '估值分析', 'ETF 场内估值以折溢价为核心（未含费率数据）', h);
  }

  function renderETF(res, raw, stamp) {
    const q = raw.quote;
    const profile = raw.etfProfile || null;
    let html = '';
    html += etfHead(q, profile, stamp);
    html += verdict(res.summary);
    html += scoreCard(res.summary, '权重：基本盘42% 估值20% 技术15% 资金10% 风险13%');
    html += fundamentalETF(res.fundamental);
    html += valuationETF(res.valuation, q, profile);
    html += technical(res.technical, raw.kline, q);
    html += capital(res.capital);
    html += news(raw.announcements, raw.research);
    html += risks(res.risks);
    html += conditions(res.conditions);
    html += sources(raw._sources || [], stamp);
    html += disclaimer(stamp);
    return html;
  }

  /* ---------- 主渲染 ---------- */
  function renderAll(res, raw, stamp) {
    const q = raw.quote;
    // 把估值序列挂上去供图表使用
    res.valuation._series = raw.valuation || [];
    // 确保头部 PE/PB 直接使用原始估值序列最新值，避免腾讯行情字段歧义
    if (raw.valuation && raw.valuation[0]) {
      const first = raw.valuation[0];
      if (first.pe !== null && first.pe !== undefined && !isNaN(first.pe)) {
        res.valuation.curPE = first.pe;
      }
      if (first.pb !== null && first.pb !== undefined && !isNaN(first.pb)) {
        res.valuation.curPB = first.pb;
      }
    }

    let html = '';
    html += head(q, raw.profile, stamp, res.valuation);
    html += verdict(res.summary);
    html += scoreCard(res.summary);
    html += fundamental(res.fundamental);
    html += valuation(res.valuation, raw.research);
    html += technical(res.technical, raw.kline, q);
    html += capital(res.capital);
    html += news(raw.announcements, raw.research);
    html += risks(res.risks);
    html += conditions(res.conditions);
    html += sources(raw._sources || [], stamp);
    html += disclaimer(stamp);
    return html;
  }

  global.Render = {
    all: renderAll,
    head: head,                 // 供「刷新行情」局部重绘头部
    capitalBody: capitalBody,   // 供「刷新行情」局部重绘资金面
    capitalNote: capitalNote,
    // ETF 分析（新增）
    renderETF: renderETF,
    etfHead: etfHead,           // 供「刷新行情」局部重绘 ETF 头部
    // 以下为对比模块追加导出（不改动单股分析既有逻辑）：
    esc: esc, cls: cls, sign: sign, money: money, pct: pct, safe: safe,
    panel: panel, mt: mt,
    verdict: verdict,           // 复用单股「一句话结论」卡片
    risks: risks,               // 复用单股「风险清单」
    disclaimer: disclaimer      // 复用单股「免责声明」
  };
})(window);
