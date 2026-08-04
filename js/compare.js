/* =========================================================
 *  compare.js  —  股票对比模块（独立入口）
 *  严格复用单股分析口径：
 *    · 数据采集复用 API.*（与单股完全相同的 9 个接口）
 *    · 分析复用 Analyzer.run(raw)（同一套评分/分位/风险逻辑）
 *    · 渲染复用 Render.* 的 panel/esc/verdict/risks/disclaimer 等
 *    · 图表复用 Charts.* 并新增 radarMulti / cmpBars / chgBars
 *  不修改单股分析任何现有逻辑与样式。
 * ========================================================= */
(function () {
  'use strict';

  const R = window.Render, CH = window.Charts, A = window.API, AN = window.Analyzer;

  /* 硬性上限：最多对比 3 支。如需调整改这里即可（默认保持 3）。 */
  const MAX = 3;
  const COLORS = ['#00d9ff', '#f5b301', '#9b8cff'];

  const $ = function (id) { return document.getElementById(id); };
  const singleView = $('singleView'), compareView = $('compareView');
  const cmpInput = $('cmpInput'), cmpBtn = $('cmpBtn');
  const cmpProg = $('compareProgress'), cmpProgFill = $('compareProgFill'),
    cmpProgPct = $('compareProgPct'), cmpProgTitle = $('compareProgTitle'),
    cmpSteps = $('compareSteps');
  const cmpErr = $('compareErrBox'), cmpErrTitle = $('compareErrTitle'), cmpErrMsg = $('compareErrMsg');
  const cmpResult = $('compareResult');

  let running = false;

  /* ---------- 时钟 / 时点（与单股一致格式） ---------- */
  function stamp() {
    const d = new Date();
    const p = function (n) { return n < 10 ? '0' + n : n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
      + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------- Tab 切换（独立入口，不触单股逻辑） ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
    t.addEventListener('click', function () { switchTab(t.dataset.view); });
  });
  function switchTab(view) {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.classList.toggle('active', t.dataset.view === view);
    });
    singleView.hidden = (view !== 'single');
    compareView.hidden = (view !== 'compare');
    if (view === 'compare') cmpInput.focus();
  }

  /* ---------- 快捷对比标签 ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('[data-cmp]'), function (t) {
    t.addEventListener('click', function () {
      cmpInput.value = t.dataset.cmp;
      submitCompare();
    });
  });
  cmpBtn.addEventListener('click', submitCompare);

  /* ---------- 输入解析：支持 代码 或 名称，逗号/空格/顿号/分号/换行 分隔 ---------- */
  function tokenize(raw) {
    const parts = raw.split(/[\s,，、;；\n]+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      // 把 "600519 贵州茅台" 这种「代码+名称」重新合并成一个标的
      if (/^\d{6}$/.test(parts[i]) && i + 1 < parts.length && !/^\d+$/.test(parts[i + 1])) {
        out.push(parts[i] + ' ' + parts[i + 1]); i++;
      } else out.push(parts[i]);
    }
    return out;
  }

  /* ---------- 单标的解析（与单股 app.js 同口径） ---------- */
  function resolveOne(token) {
    const kw = token.split(/\s+/)[0];
    const isCode = /^\d+$/.test(kw);
    return A.search(kw, 8).then(function (list) {
      if (!list.length) throw new Error('未找到匹配：' + token);
      let pick;
      if (isCode) {
        const exact = list.filter(function (s) { return s.code === kw; });
        pick = exact.length ? exact[0] : list[0];
      } else {
        const byNameExact = list.filter(function (s) { return s.name === kw; });
        const byNameStart = list.filter(function (s) { return s.name && s.name.indexOf(kw) === 0; });
        pick = byNameExact.length ? byNameExact[0]
          : byNameStart.length ? byNameStart[0] : list[0];
      }
      return pick;
    });
  }

  /* ---------- 提交 ---------- */
  function submitCompare() {
    if (running) return;
    const raw = cmpInput.value.trim();
    if (!raw) { failC('请输入要对比的股票', '如 600519 贵州茅台, 000858 五粮液'); return; }
    const toks = tokenize(raw);
    if (toks.length > MAX) {
      failC('最多对比 ' + MAX + ' 支，请删减后再提交',
        '当前输入了 ' + toks.length + ' 个标的（硬性上限 ' + MAX + ' 支）');
      return;
    }
    Promise.all(toks.map(resolveOne)).then(function (stocks) {
      startCompare(stocks);
    }).catch(function (e) {
      failC('无法解析标的', e.message || '请检查代码或名称');
    });
  }

  /* ---------- 进度 ---------- */
  const STEPS = [
    { k: 'quote', label: '行情快照' }, { k: 'profile', label: '公司概况' },
    { k: 'finance', label: '财务报表' }, { k: 'composition', label: '业务结构' },
    { k: 'valuation', label: '估值分位' }, { k: 'kline', label: 'K线技术' },
    { k: 'fundFlow', label: '资金流向' }, { k: 'announcements', label: '公告' },
    { k: 'research', label: '研报评级' }
  ];
  let stepCounts = {}, doneCount = 0, totalJobs = 0;
  function initSteps(n) {
    stepCounts = {};
    STEPS.forEach(function (s) { stepCounts[s.k] = 0; });
    doneCount = 0; totalJobs = STEPS.length * n;
    cmpSteps.innerHTML = STEPS.map(function (s) {
      return '<li id="cst_' + s.k + '">' + s.label + '</li>';
    }).join('');
  }
  function markStep(k) {
    stepCounts[k] = (stepCounts[k] || 0) + 1;
    const el = $('cst_' + k);
    if (el && stepCounts[k] >= (totalJobs / STEPS.length)) el.className = 'done';
    const p = Math.round(doneCount / totalJobs * 92);
    cmpProgFill.style.width = p + '%';
    cmpProgPct.textContent = p + '%';
  }

  /* ---------- 单只股票数据采集（与单股 jobs 完全一致） ---------- */
  function collectStock(p) {
    const st = p.stock, secid = st.secid, code = st.code;
    const secucode = A.toSecucode(secid, code);
    const t0 = stamp();
    const jobs = {
      quote: A.quote(secid),
      profile: A.profile(secucode),
      finance: A.finance(secucode, 24),
      composition: A.composition(secucode),
      valuation: A.valuation(code, 1250),
      kline: A.kline(secid, 260),
      fundFlow: A.fundFlow(secid),
      announcements: A.announcements(code, 25),
      research: A.research(code)
    };
    const raw = {}, srcMeta = [];
    const keys = Object.keys(jobs);
    const wrapped = keys.map(function (k) {
      return jobs[k].then(function (v) {
        raw[k] = v; markStep(k); return true;
      }).catch(function () {
        raw[k] = null; markStep(k); return false;
      });
    });
    return Promise.all(wrapped).then(function () {
      const res = AN.run(raw);
      // 数据源标注（与单股同源）
      const API_MAP = {
        quote: '腾讯行情 · qt.gtimg.cn', profile: '东方财富 · RPT_F10_BASIC_ORGINFO',
        finance: '东方财富 · RPT_F10_FINANCE_MAINFINADATA', composition: '东方财富 · RPT_F10_FN_MAINOP',
        valuation: '东方财富 · RPT_VALUEANALYSIS_DET', kline: '东方财富 · push2his（前复权）',
        fundFlow: '主力资金（新浪→东财降级链）', announcements: '东方财富 · np-anotice',
        research: '东方财富 · reportapi'
      };
      const NAME_MAP = {
        quote: '行情快照', profile: '公司概况', finance: '财务主要指标',
        composition: '主营业务构成', valuation: '估值历史序列', kline: '日K线',
        fundFlow: '主力资金流向', announcements: '公司公告', research: '券商研报'
      };
      keys.forEach(function (k) {
        const has = raw[k] && (!Array.isArray(raw[k]) || raw[k].length);
        let api = API_MAP[k];
        if (k === 'fundFlow' && raw.fundFlow && raw.fundFlow.source) api = '主力资金 · ' + raw.fundFlow.source + '（实时）';
        let time = t0;
        if (k === 'quote' && raw.quote && raw.quote.tickTime) time = raw.quote.tickTime;
        srcMeta.push({ name: NAME_MAP[k], api: api, ok: !!has, time: time });
      });
      return { p: p, raw: raw, res: res, srcMeta: srcMeta };
    });
  }

  /* ---------- 核心流程 ---------- */
  function startCompare(stocks) {
    if (running) return;
    running = true;
    cmpBtn.disabled = true;
    cmpBtn.querySelector('.btn-text').textContent = '对比中…';
    cmpErr.hidden = true;
    cmpResult.hidden = true; cmpResult.innerHTML = '';
    cmpProg.hidden = false;
    cmpProgFill.style.width = '0%'; cmpProgPct.textContent = '0%';
    cmpProgTitle.textContent = '正在并行采集 ' + stocks.length + ' 只股票数据…';
    initSteps(stocks.length);

    const plan = stocks.map(function (st, idx) {
      return { stock: st, idx: idx, color: COLORS[idx] || COLORS[0] };
    });

    Promise.all(plan.map(collectStock)).then(function (results) {
      if (!results.some(function (r) { return r.raw.quote; })) {
        throw new Error('行情数据获取失败，可能是网络受限或标的暂不支持');
      }
      cmpProgTitle.textContent = '正在生成对比分析…';
      cmpProgFill.style.width = '96%'; cmpProgPct.textContent = '96%';
      const t0 = stamp();
      setTimeout(function () {
        try {
          cmpErr.hidden = true;
          cmpResult.innerHTML = renderCompare(results, t0);
          cmpProgFill.style.width = '100%'; cmpProgPct.textContent = '100%';
          cmpProgTitle.textContent = '对比完成';
          setTimeout(function () {
            cmpProg.hidden = true;
            cmpResult.hidden = false;
            window.scrollTo({ top: cmpResult.offsetTop - 70, behavior: 'smooth' });
          }, 300);
        } catch (e) {
          failC('对比渲染出错', e.message || String(e));
        } finally { doneC(); }
      }, 150);
    }).catch(function (e) {
      failC('对比失败', e.message || '请检查网络连接后重试');
      doneC();
    });
  }

  function doneC() {
    running = false;
    cmpBtn.disabled = false;
    cmpBtn.querySelector('.btn-text').textContent = '开始对比';
  }

  function failC(title, msg) {
    cmpProg.hidden = true;
    cmpErr.hidden = false;
    cmpErrTitle.textContent = title;
    cmpErrMsg.textContent = msg || '';
  }

  /* ================= 渲染（复用 Render 辅助函数） ================= */
  const esc = R.esc, cls = R.cls, sign = R.sign, money = R.money, pct = R.pct, safe = R.safe, panel = R.panel;

  function annual0(s) { return s.res.fundamental.annual && s.res.fundamental.annual[0]; }
  function pickPE(s) {
    const q = s.raw.quote;
    if (q && q.peTTM != null && !isNaN(q.peTTM) && q.peTTM !== 0) return q.peTTM;
    return s.raw.valuation && s.raw.valuation[0] ? s.raw.valuation[0].pe : null;
  }
  function pickPB(s) {
    return s.raw.valuation && s.raw.valuation[0] ? s.raw.valuation[0].pb : null;
  }
  function num(v) { return (v === null || v === undefined || isNaN(v)) ? null : Number(v); }

  function renderCompare(results, t0) {
    const stocks = results.map(function (r) {
      return { stock: r.p.stock, color: r.p.color, raw: r.raw, res: r.res, srcMeta: r.srcMeta };
    });
    let h = '';
    h += cmpHead(stocks);
    h += cmpTable(stocks);
    h += panel('C1', '多维度对比图', '评分雷达（同维度叠加）/ 关键指标并排柱状 / 涨跌幅红绿对比', cmpCharts(stocks));
    h += cmpConclusion(stocks);
    h += cmpSources(stocks, t0);
    h += R.disclaimer(t0);
    return h;
  }

  /* 头部卡片（自绘，避免复用 Render.head 产生重复 id） */
  function cmpHead(stocks) {
    const cards = stocks.map(function (s) {
      const q = s.raw.quote, c = cls(q.chgPct);
      const ind = s.raw.profile && s.raw.profile.industry || '';
      return '<div class="cmp-hcard" style="border-top:3px solid ' + s.color + '">'
        + '<div class="cmp-hname">' + esc(q.name) + '</div>'
        + '<div class="cmp-hcode">' + esc(q.code) + ' · ' + esc(ind) + '</div>'
        + '<div class="cmp-hprice ' + c + '">' + safe(q.price) + '</div>'
        + '<div class="cmp-hchg ' + c + '">' + sign(q.chg) + '　' + sign(q.chgPct) + '%</div>'
        + '</div>';
    }).join('');
    return '<div class="cmp-heads">' + cards + '</div>';
  }

  /* 主视图对比表：行=指标，列=股票；绿=较优/上涨，红=偏弱/下跌 */
  const METRICS = [
    { label: '现价', better: 'none', get: function (s) { return s.raw.quote.price; }, fmt: function (v) { return safe(v); } },
    { label: '总市值', better: 'none', get: function (s) { return s.raw.quote.mktCap; }, fmt: function (v) { return money(v); } },
    { label: 'PE(TTM)', better: 'none', get: pickPE, fmt: function (v) { return safe(v); } },
    { label: 'PB', better: 'none', get: pickPB, fmt: function (v) { return safe(v); } },
    { label: 'PE历史分位', better: 'low', get: function (s) { return s.res.valuation.pePctl; }, fmt: function (v) { return v === null ? '未获取' : pct(v, 1); } },
    { label: '当日涨跌幅', better: 'signed', get: function (s) { return s.raw.quote.chgPct; }, fmt: function (v) { return v === null ? '未获取' : sign(v) + '%'; } },
    { label: '营业收入(最新年)', better: 'high', get: function (s) { const a = annual0(s); return a ? a.revenue : null; }, fmt: function (v) { return money(v); } },
    { label: '归母净利(最新年)', better: 'high', get: function (s) { const a = annual0(s); return a ? a.netProfit : null; }, fmt: function (v) { return money(v); } },
    { label: '毛利率', better: 'high', get: function (s) { const a = annual0(s); return a ? a.grossMargin : null; }, fmt: function (v) { return pct(v); } },
    { label: '净利率', better: 'high', get: function (s) { const a = annual0(s); return a ? a.netMargin : null; }, fmt: function (v) { return pct(v); } },
    { label: 'ROE(加权)', better: 'high', get: function (s) { const a = annual0(s); return a ? a.roe : null; }, fmt: function (v) { return pct(v); } },
    { label: '资产负债率', better: 'low', get: function (s) { const a = annual0(s); return a ? a.debtRatio : null; }, fmt: function (v) { return pct(v); } },
    { label: '经营现金流/净利', better: 'high', get: function (s) { return s.res.fundamental.cashMatch; }, fmt: function (v) { return v === null ? '未获取' : safe(v) + '倍'; } },
    { label: '近3年营收CAGR', better: 'high', get: function (s) { return s.res.fundamental.revCAGR; }, fmt: function (v) { return v === null ? '未获取' : pct(v); } },
    { label: '综合评分', better: 'high', get: function (s) { return s.res.summary.total; }, fmt: function (v) { return v === null ? '—' : v; } }
  ];

  function cmpTable(stocks) {
    const head = '<tr><th>指标</th>'
      + stocks.map(function (s) { return '<th style="color:' + s.color + '">' + esc(s.stock.name) + '</th>'; }).join('')
      + '</tr>';
    const rows = METRICS.map(function (m) {
      const vals = stocks.map(function (s) { return m.get(s); });
      const nums = vals.filter(function (v) { return v !== null && v !== undefined && !isNaN(v); });
      let bestIdx = -1, worstIdx = -1;
      if (nums.length > 1) {
        if (m.better === 'high') { const mx = Math.max.apply(null, nums); bestIdx = vals.indexOf(mx); }
        else if (m.better === 'low') { const mx = Math.max.apply(null, nums); worstIdx = vals.indexOf(mx); }
      }
      const cells = vals.map(function (v, i) {
        let c = '';
        if (m.better === 'signed') c = (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
        else if (i === bestIdx) c = 'cmp-good';
        else if (i === worstIdx) c = 'cmp-bad';
        return '<td class="' + c + '">' + m.fmt(v) + '</td>';
      }).join('');
      return '<tr><td>' + m.label + '</td>' + cells + '</tr>';
    }).join('');
    return panel('C0', '核心指标对比表', '行=指标，列=股票；绿=较优/上涨，红=偏弱/下跌',
      '<div class="tbl-wrap"><table class="cmp-table"><thead>' + head
      + '</thead><tbody>' + rows + '</tbody></table></div>');
  }

  /* 图表区：雷达 + 4 组并排柱状 + 涨跌幅 */
  function cmpCharts(stocks) {
    const radarStocks = stocks.map(function (s) {
      return {
        name: s.stock.name, color: s.color,
        parts: s.res.summary.parts.map(function (p) { return { k: p.k, v: p.v }; })
      };
    });
    let h = '<div class="cmp-radar">' + CH.radarMulti(radarStocks) + '</div>';

    const groups = [
      { label: 'PE(TTM)', get: pickPE },
      { label: 'ROE(加权)%', get: function (s) { const a = annual0(s); return a ? a.roe : null; } },
      { label: '毛利率%', get: function (s) { const a = annual0(s); return a ? a.grossMargin : null; } },
      { label: '资产负债率%', get: function (s) { const a = annual0(s); return a ? a.debtRatio : null; } }
    ];
    const bars = groups.map(function (g) {
      const items = stocks.map(function (s) {
        const v = num(g.get(s));
        return { name: s.stock.name, color: s.color, value: v, display: (v === null ? '—' : safe(v)) };
      });
      return '<div class="cmp-barbox"><div class="cmp-bar-title">' + g.label + '</div>'
        + CH.cmpBars(g.label, items) + '</div>';
    }).join('');
    h += '<div class="cmp-bars">' + bars + '</div>';

    const chgItems = stocks.map(function (s) {
      return { name: s.stock.name, chgPct: s.raw.quote.chgPct };
    });
    h += '<div class="cmp-barbox"><div class="cmp-bar-title">当日涨跌幅</div>' + CH.chgBars(chgItems) + '</div>';
    return h;
  }

  /* 结论卡：复用单股 verdict + 最关键风险（同源） */
  function cmpConclusion(stocks) {
    const cards = stocks.map(function (s) {
      const high = s.res.risks.filter(function (r) { return r.level === '高'; })[0];
      const mid = s.res.risks.filter(function (r) { return r.level === '中'; })[0];
      const keyRisk = high || mid || s.res.risks[0];
      const verdict = R.verdict(s.res.summary);
      const risk = R.risks(keyRisk ? [keyRisk] : []);
      return '<div class="cmp-card">'
        + '<div class="cmp-card-name">' + esc(s.stock.name)
        + ' <span class="cmp-card-code">' + esc(s.stock.code) + '</span></div>'
        + verdict + risk + '</div>';
    }).join('');
    return panel('C2', '个股结论卡', '与单股分析同源：一句话结论 + 最关键风险', '<div class="cmp-cards">' + cards + '</div>');
  }

  /* 数据源汇总（逐股标注实际获取情况） */
  function cmpSources(stocks, t0) {
    const DIMS = [
      ['quote', '行情快照', '腾讯行情·qt.gtimg.cn'],
      ['profile', '公司概况', '东财·RPT_F10_BASIC_ORGINFO'],
      ['finance', '财务主要指标', '东财·RPT_F10_FINANCE_MAINFINADATA'],
      ['composition', '主营业务构成', '东财·RPT_F10_FN_MAINOP'],
      ['valuation', '估值历史序列', '东财·RPT_VALUEANALYSIS_DET'],
      ['kline', '日K线', '东财·push2his（前复权）'],
      ['fundFlow', '主力资金流', '新浪→东财降级链'],
      ['announcements', '公司公告', '东财·np-anotice'],
      ['research', '券商研报', '东财·reportapi']
    ];
    const rows = DIMS.map(function (d) {
      const ok = stocks.filter(function (s) {
        const v = s.raw[d[0]];
        return v && (!Array.isArray(v) || v.length);
      }).length;
      const tag = (ok === stocks.length)
        ? '<span class="src-ok">● 已获取</span>'
        : '<span class="src-na">● ' + ok + '/' + stocks.length + ' 支获取</span>';
      return '<div class="src-item"><div class="src-name">' + d[1] + ' ' + tag
        + '</div><div class="src-meta">' + d[2] + '<br>时点：' + esc(t0) + '</div></div>';
    }).join('');
    return panel('C3', '数据来源与时点', '全部动态抓取自公开接口；逐股标注实际获取情况', '<div class="src-grid">' + rows + '</div>');
  }

  /* ---------- URL 参数自动对比：?compare=600519,000858,300750 ---------- */
  (function autoRun() {
    const m = location.search.match(/[?&]compare=([^&]+)/);
    if (!m) return;
    const raw = decodeURIComponent(m[1]).trim();
    if (!raw) return;
    cmpInput.value = raw;
    switchTab('compare');
    setTimeout(submitCompare, 260);
  })();
})();
