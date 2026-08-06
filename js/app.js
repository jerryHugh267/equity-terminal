/* =========================================================
 *  app.js  —  主流程编排
 *  输入股票 → 并行采集 → 分析 → 渲染
 * ========================================================= */
(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  const input = $('stockInput'), btn = $('analyzeBtn'),
    sgPanel = $('suggestPanel'), result = $('result'),
    progSec = $('progressSection'), progFill = $('progressFill'),
    progPct = $('progressPct'), progTitle = $('progressTitle'),
    progSteps = $('progressSteps'), errBox = $('errorBox'),
    errTitle = $('errorTitle'), errMsg = $('errorMsg');

  let running = false, sgList = [], sgIdx = -1, sgTimer = null;

  /* ---------- 时钟 ---------- */
  function tick() {
    const d = new Date();
    const p = function (n) { return n < 10 ? '0' + n : n; };
    $('clock').textContent = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
      + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  tick(); setInterval(tick, 1000);

  function stamp() {
    const d = new Date();
    const p = function (n) { return n < 10 ? '0' + n : n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
      + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------- 搜索建议 ---------- */
  function hideSuggest() { sgPanel.classList.remove('show'); sgIdx = -1; }

  function showSuggest(list) {
    sgList = list;
    if (!list.length) { hideSuggest(); return; }
    sgPanel.innerHTML = list.map(function (s, i) {
      return '<div class="suggest-item" data-i="' + i + '">'
        + '<span class="sg-left"><span class="sg-code">' + s.code + '</span>'
        + '<span class="sg-name">' + s.name + '</span></span>'
        + '<span class="sg-mkt">' + (s.market || s.classify) + '</span></div>';
    }).join('');
    sgPanel.classList.add('show');
    Array.prototype.forEach.call(sgPanel.querySelectorAll('.suggest-item'), function (el) {
      el.addEventListener('click', function () {
        const s = sgList[Number(el.dataset.i)];
        input.value = s.code + ' ' + s.name;
        hideSuggest();
        start(s);
      });
    });
  }

  input.addEventListener('input', function () {
    const v = input.value.trim();
    clearTimeout(sgTimer);
    if (v.length < 1) { hideSuggest(); return; }
    sgTimer = setTimeout(function () {
      API.search(v, 8).then(showSuggest).catch(function () { hideSuggest(); });
    }, 260);
  });

  input.addEventListener('keydown', function (e) {
    const items = sgPanel.querySelectorAll('.suggest-item');
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault(); sgIdx = Math.min(sgIdx + 1, items.length - 1); mark(items);
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault(); sgIdx = Math.max(sgIdx - 1, 0); mark(items);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sgIdx >= 0 && sgList[sgIdx]) {
        const s = sgList[sgIdx];
        input.value = s.code + ' ' + s.name;
        hideSuggest(); start(s);
      } else { submit(); }
    } else if (e.key === 'Escape') { hideSuggest(); }
  });
  function mark(items) {
    Array.prototype.forEach.call(items, function (el, i) {
      el.classList.toggle('active', i === sgIdx);
    });
  }
  document.addEventListener('click', function (e) {
    if (!sgPanel.contains(e.target) && e.target !== input) hideSuggest();
  });

  Array.prototype.forEach.call(document.querySelectorAll('.tag'), function (t) {
    t.addEventListener('click', function () {
      input.value = t.dataset.code;
      submit();
    });
  });
  btn.addEventListener('click', submit);

  /* ---------- 提交 ---------- */
  function submit() {
    const v = input.value.trim();
    if (!v) { fail('请输入股票代码或名称', '例如 600519 或 贵州茅台'); return; }
    hideSuggest();
    const kw = v.split(/\s+/)[0];
    const isCode = /^\d+$/.test(kw);     // 纯数字 → 代码模式
    API.search(kw, 8).then(function (list) {
      if (!list.length) throw new Error('未找到匹配的股票，请检查代码或名称');
      let pick = null;
      if (isCode) {
        // 代码模式：精确代码优先
        const exact = list.filter(function (s) { return s.code === kw; });
        pick = exact.length ? exact[0] : list[0];
      } else {
        // 名字模式：精确名称优先，其次名称前缀/包含，最后取已排序的 list[0]
        const byNameExact = list.filter(function (s) { return s.name === kw; });
        const byNameStart = list.filter(function (s) {
          return s.name && s.name.indexOf(kw) === 0;
        });
        pick = byNameExact.length ? byNameExact[0]
          : byNameStart.length ? byNameStart[0]
            : list[0];
      }
      start(pick);
    }).catch(function (e) {
      fail('未找到该股票', e.message || '请确认输入的代码或名称是否正确');
    });
  }

  /* ---------- 进度 ---------- */
  let STEPS = [
    { k: 'quote', label: '行情快照' },
    { k: 'profile', label: '公司概况' },
    { k: 'finance', label: '财务报表' },
    { k: 'composition', label: '业务结构' },
    { k: 'valuation', label: '估值分位' },
    { k: 'kline', label: 'K线技术' },
    { k: 'fundFlow', label: '资金流向' },
    { k: 'announcements', label: '公告' },
    { k: 'research', label: '研报评级' }
  ];
  function initSteps() {
    progSteps.innerHTML = STEPS.map(function (s) {
      return '<li id="st_' + s.k + '">' + s.label + '</li>';
    }).join('');
  }
  function setStep(k, state) {
    const el = $('st_' + k);
    if (el) { el.className = state; }
  }
  let doneCount = 0;
  function bump() {
    doneCount++;
    const p = Math.round(doneCount / STEPS.length * 92);
    progFill.style.width = p + '%';
    progPct.textContent = p + '%';
  }

  /* ---------- 核心流程 ---------- */
  function start(stock) {
    if (running) return;
    running = true; doneCount = 0;
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = '分析中…';
    errBox.hidden = true;
    result.hidden = true; result.innerHTML = '';
    progSec.hidden = false;
    progFill.style.width = '0%'; progPct.textContent = '0%';
    const isETF = stock.kind === 'etf';
    STEPS = isETF ? [
      { k: 'quote', label: '行情快照' },
      { k: 'etfProfile', label: '基金资料' },
      { k: 'kline', label: 'K线技术' },
      { k: 'fundFlow', label: '资金流向' },
      { k: 'announcements', label: '公告' },
      { k: 'research', label: '研报评级' }
    ] : [
      { k: 'quote', label: '行情快照' },
      { k: 'profile', label: '公司概况' },
      { k: 'finance', label: '财务报表' },
      { k: 'composition', label: '业务结构' },
      { k: 'valuation', label: '估值分位' },
      { k: 'kline', label: 'K线技术' },
      { k: 'fundFlow', label: '资金流向' },
      { k: 'announcements', label: '公告' },
      { k: 'research', label: '研报评级' }
    ];
    progTitle.textContent = '正在采集 ' + stock.name + '（' + stock.code + '）数据…';
    initSteps();

    const secid = stock.secid;
    const code = stock.code;
    const secucode = API.toSecucode(secid, code);
    const t0 = stamp();

    let jobs;
    if (isETF) {
      jobs = {
        quote: API.quote(secid),
        etfProfile: API.etfProfile(code),
        kline: API.kline(secid, 260),
        fundFlow: API.fundFlow(secid),
        announcements: API.announcements(code, 25),
        research: API.research(code)
      };
    } else {
      jobs = {
        quote: API.quote(secid),
        profile: API.profile(secucode),
        finance: API.finance(secucode, 24),
        composition: API.composition(secucode),
        valuation: API.valuation(code, 1250),
        kline: API.kline(secid, 260),
        fundFlow: API.fundFlow(secid),
        announcements: API.announcements(code, 25),
        research: API.research(code)
      };
    }

    const raw = {}, srcMeta = [];
    const keys = Object.keys(jobs);
    keys.forEach(function (k) { setStep(k, 'active'); });

    const wrapped = keys.map(function (k) {
      return jobs[k].then(function (v) {
        raw[k] = v; setStep(k, 'done'); bump(); return { k: k, ok: true };
      }).catch(function (e) {
        raw[k] = null; setStep(k, 'fail'); bump();
        return { k: k, ok: false, err: e && e.message };
      });
    });

    Promise.all(wrapped).then(function (rs) {
      if (!raw.quote) {
        throw new Error('行情数据获取失败，可能是网络受限或该标的暂不支持');
      }
      progTitle.textContent = '正在生成多维分析…';
      progFill.style.width = '96%'; progPct.textContent = '96%';

      // 数据来源清单（如实标注实际命中的接口与厂商）
      const API_MAP = isETF ? {
        quote: '腾讯行情 · qt.gtimg.cn',
        etfProfile: '东方财富 · fund.eastmoney.com/pingzhongdata(基金全景)',
        kline: '东方财富 · push2his /api/qt/stock/kline/get（前复权）',
        fundFlow: '主力资金（降级链：新浪财经 → 东方财富）',
        announcements: '东方财富 · np-anotice-stock /security/ann',
        research: '东方财富 · reportapi /report/list'
      } : {
        quote: '腾讯行情 · qt.gtimg.cn',
        profile: '东方财富 · datacenter-web /RPT_F10_BASIC_ORGINFO',
        finance: '东方财富 · datacenter-web /RPT_F10_FINANCE_MAINFINADATA',
        composition: '东方财富 · datacenter-web /RPT_F10_FN_MAINOP',
        valuation: '东方财富 · datacenter-web /RPT_VALUEANALYSIS_DET',
        kline: '东方财富 · push2his /api/qt/stock/kline/get（前复权）',
        fundFlow: '主力资金（降级链：新浪财经 → 东方财富）',
        announcements: '东方财富 · np-anotice-stock /security/ann',
        research: '东方财富 · reportapi /report/list'
      };
      const NAME_MAP = isETF ? {
        quote: '行情快照（盘中实时）', etfProfile: 'ETF基金资料(规模/净值/经理/跟踪误差)',
        kline: '日K线(前复权)', fundFlow: '主力资金流向',
        announcements: '基金/公司公告', research: '券商研报与评级'
      } : {
        quote: '行情快照（盘中实时）', profile: '公司概况', finance: '财务主要指标',
        composition: '主营业务构成', valuation: '估值历史序列(PE/PB)',
        kline: '日K线(前复权)', fundFlow: '主力资金流向',
        announcements: '公司公告', research: '券商研报与评级'
      };
      rs.forEach(function (r) {
        const has = raw[r.k] && (!Array.isArray(raw[r.k]) || raw[r.k].length);
        let api = API_MAP[r.k];
        // 资金流为降级链，标注实际命中的那一家
        if (r.k === 'fundFlow' && raw.fundFlow && raw.fundFlow.source) {
          api = '主力资金 · ' + raw.fundFlow.source + '（实时）';
        }
        // 行情带回该笔数据自身的时间戳，比页面生成时间更准确
        let time = t0;
        if (r.k === 'quote' && raw.quote && raw.quote.tickTime) time = raw.quote.tickTime;
        srcMeta.push({ name: NAME_MAP[r.k], api: api, ok: !!has, time: time });
      });
      srcMeta.push({
        name: '北向持股明细', api: '沪深港通 · 已停止逐日披露(2024-08 起)',
        ok: false, time: t0
      });
      raw._sources = srcMeta;

      setTimeout(function () {
        try {
          errBox.hidden = true;   // 防御：成功渲染时确保错误提示已隐藏
          const res = isETF ? Analyzer.runETF(raw) : Analyzer.run(raw);
          result.innerHTML = isETF ? Render.renderETF(res, raw, t0) : Render.all(res, raw, t0);
          ctx = { secid: secid, raw: raw, res: res, isETF: isETF };
          bindRefresh();
          progFill.style.width = '100%'; progPct.textContent = '100%';
          progTitle.textContent = '分析完成';
          setTimeout(function () {
            progSec.hidden = true;
            result.hidden = false;
            window.scrollTo({ top: result.offsetTop - 70, behavior: 'smooth' });
          }, 350);
        } catch (e) {
          fail('分析过程出错', e.message || String(e));
        } finally { done(); }
      }, 200);
    }).catch(function (e) {
      fail('数据采集失败', e.message || '请检查网络连接后重试');
      done();
    });
  }

  function done() {
    running = false;
    btn.disabled = false;
    btn.querySelector('.btn-text').textContent = '开始分析';
    document.body.setAttribute('data-analysis', 'done');
  }

  /* ---------- 刷新行情 ----------
   * 只重取「盘中会变」的两项：行情快照 + 主力资金流。
   * 财务、估值序列、公告、研报均为日频/季频数据，重取无意义且徒增请求。
   */
  let ctx = null, refreshing = false;

  function bindRefresh() {
    const rb = document.getElementById('refreshQuote');
    if (rb) rb.addEventListener('click', doRefresh);
  }

  function doRefresh() {
    if (!ctx || refreshing) return;
    refreshing = true;
    const rb = document.getElementById('refreshQuote');
    if (rb) { rb.disabled = true; rb.classList.add('refreshing'); setRefreshLabel(rb, '刷新中…'); }

    Promise.all([
      API.quote(ctx.secid).catch(function () { return null; }),
      API.fundFlow(ctx.secid).catch(function () { return null; })
    ]).then(function (r) {
      const nq = r[0], nff = r[1];
      // 全部失败则保留旧值，仅提示，不清空页面
      if (!nq && !nff) { flashRefresh('刷新失败'); return; }

      if (nq) ctx.raw.quote = nq;
      if (nff) ctx.raw.fundFlow = nff;

      // 纯本地重算，不发请求
      const res = ctx.isETF ? Analyzer.runETF(ctx.raw) : Analyzer.run(ctx.raw);
      ctx.res = res;

      const q = ctx.raw.quote;
      const oldHead = document.getElementById('stockHead');
      if (oldHead && q) {
        const tmp = document.createElement('div');
        tmp.innerHTML = ctx.isETF
          ? Render.etfHead(q, ctx.raw.etfProfile, stamp())
          : Render.head(q, ctx.raw.profile, stamp(), res.valuation);
        const fresh = tmp.firstChild;
        oldHead.parentNode.replaceChild(fresh, oldHead);
        bindRefresh();               // 头部被替换，按钮需重新绑定
      }
      const capBody = document.getElementById('capitalBody');
      if (capBody) capBody.innerHTML = Render.capitalBody(res.capital);

      flashRefresh('已更新');
    }).catch(function () {
      flashRefresh('刷新失败');
    });
  }

  function setRefreshLabel(rb, t) {
    const lbl = rb.querySelector('.refresh-label');
    if (lbl) lbl.textContent = t; else rb.textContent = t;
  }

  function flashRefresh(text) {
    refreshing = false;
    const rb = document.getElementById('refreshQuote');
    if (!rb) return;
    setRefreshLabel(rb, text);
    setTimeout(function () {
      rb.disabled = false;
      rb.classList.remove('refreshing');
      setRefreshLabel(rb, '刷新行情');
    }, 1400);
  }

  /* ---------- URL 参数自动分析：?code=600519 可直接分享 ---------- */
  (function autoRun() {
    const m = location.search.match(/[?&]code=([^&]+)/);
    if (!m) return;
    const kw = decodeURIComponent(m[1]).trim();
    if (!kw) return;
    input.value = kw;
    setTimeout(submit, 260);
  })();

  function fail(title, msg) {
    progSec.hidden = true;
    errBox.hidden = false;
    errTitle.textContent = title;
    errMsg.textContent = msg || '';
    done();
  }
})();
