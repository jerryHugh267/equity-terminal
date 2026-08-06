/* =========================================================
 *  api.js  —  数据层
 *  东方财富 datacenter / searchapi / 公告 / 研报 走 JSONP；
 *  行情快照走腾讯 qt.gtimg.cn（script 全局变量，浏览器端更稳定）；
 *  push2 行情与资金流在浏览器端被反爬拦截，已降级或替换。
 * ========================================================= */
(function (global) {
  'use strict';

  let _seq = 0;

  /** JSONP 请求；cbParam 为回调参数名（push2 用 cb，datacenter 用 callback） */
  function jsonp(url, cbParam, timeout) {
    cbParam = cbParam || 'cb';
    timeout = timeout || 15000;
    return new Promise(function (resolve, reject) {
      const fn = 'jp' + Date.now().toString(36) + (_seq++);
      const script = document.createElement('script');
      let timer = null;
      let called = false;

      function cleanup() {
        clearTimeout(timer);
        try { delete global[fn]; } catch (e) { global[fn] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      global[fn] = function (data) { called = true; cleanup(); resolve(data); };

      timer = setTimeout(function () {
        if (called) return;
        cleanup(); reject(new Error('请求超时'));
      }, timeout);
      script.onerror = function () { cleanup(); reject(new Error('网络请求失败')); };
      // 兜底：部分接口返回 200 但 body 非合法回调（如 "Wrong callback Function"），
      // 脚本加载成功却永不触发回调；用 onload 命中后立即报错，避免空等整段超时。
      script.onload = function () {
        if (called) return;
        cleanup(); reject(new Error('接口未返回合法回调（疑似参数被服务端拒绝）'));
      };
      script.src = url + (url.indexOf('?') > -1 ? '&' : '?') + cbParam + '=' + fn;
      document.head.appendChild(script);
    });
  }

  /** JSONP 带重试：东财研报/公告接口偶发返回非回调内容（疑似反爬/限流），
   *  单次失败率高；失败后短间隔重试可显著提升命中率，且不影响其他接口。 */
  function jsonpR(url, cbParam, timeout, retries) {
    retries = retries || 1;
    function attempt(n) {
      return jsonp(url, cbParam, timeout).catch(function (e) {
        if (n <= 0) throw e;
        return new Promise(function (res) { setTimeout(res, 400); }).then(function () { return attempt(n - 1); });
      });
    }
    return attempt(retries);
  }

  /* ---------- 各接口封装 ---------- */

  const EM_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';

  /**
   * 关键字/代码 → 股票列表（用于搜索建议与代码解析）
   * 修复：原实现对所有结果一视同仁，名字搜到多标的时 list[0] 可能落到
   * 港股/基金/可转债，而非用户想要的 A 股。现增加「可分析品种过滤 + 评分排序」，
   * 保证 list[0] 是综合相关度最高的 A 股标的（沪市旗舰优先于深市同名标的）。
   */
  function search(keyword, count) {
    const url = 'https://searchapi.eastmoney.com/api/suggest/get'
      + '?input=' + encodeURIComponent(keyword)
      + '&type=14&token=' + EM_TOKEN + '&count=' + (count || 8);
    return jsonp(url, 'cb', 9000).then(function (res) {
      const list = (res && res.QuotationCodeTable && res.QuotationCodeTable.Data) || [];
      const kw = String(keyword || '').trim().toLowerCase();
      const scored = [];

      list.forEach(function (d) {
        if (!d.QuoteID || !d.Code || !d.Name) return;
        const secid = String(d.QuoteID);
        const prefix = secid.split('.')[0];           // 1=沪 0=深 116=港
        const typeName = d.SecurityTypeName || '';
        const name = String(d.Name);
        const code = String(d.Code);
        const nameL = name.toLowerCase();
        const codeL = code.toLowerCase();

        // 1) 仅保留 A 股品种（不支持港股/B股/可转债）；场内交易型 ETF/LOF 放行并标记 kind='etf'
        const isASH = prefix === '1' || prefix === '0';
        const isB = /B股/.test(typeName);
        const isConvertible = /可转债/.test(typeName);
        const isETF = /ETF|LOF|交易型|场内|指数基金/.test(typeName);
        if (!isASH || isB || isConvertible) return;
        const kind = isETF ? 'etf' : 'stock';

        // 2) 评分：市场层级为主排序键，名称/代码匹配度为次级微调（越小越靠前）
        //    沪市主板(0) < 深市(100)，保证"平安"优先中国平安(沪601318)而非平安银行(深000001)
        const base = (prefix === '1') ? 0 : 100;
        let tie = 0;
        if (nameL === kw) tie -= 3;                       // 精确名称命中
        else if (nameL.indexOf(kw) === 0) tie -= 2;      // 名称前缀命中
        else if (nameL.indexOf(kw) > -1) tie -= 1;       // 名称包含命中
        if (codeL === kw) tie -= 3;                       // 精确代码命中
        else if (codeL.indexOf(kw) === 0) tie -= 2;      // 代码前缀命中
        const score = base + tie;

        scored.push({
          score: score,
          item: {
            code: code,
            name: name,
            secid: secid,                 // 形如 "1.600519"
            market: typeName,
            kind: kind,                   // 'stock' | 'etf'
            classify: d.Classify || '',
            unified: d.UnifiedCode || code
          }
        });
      });

      scored.sort(function (a, b) {
        if (a.score !== b.score) return a.score - b.score;
        return 0;
      });
      return scored.map(function (s) { return s.item; });
    });
  }

  /**
   * 行情快照。东方财富 push2 在浏览器端被拦截，改用腾讯行情 qt.gtimg.cn
   * （script 标签全局变量赋值，天然绕过 CORS，实测盘中秒级更新）
   *
   * 字段索引已用真实数据逐一校验（600519 / 300750 / 000001 三只交叉验证）：
   *   3=现价 4=昨收 5=今开 6=成交量(手) 30=行情时间戳
   *   31=涨跌额 32=涨跌幅% 33=最高 34=最低
   *   35="价/量/额" 组合 37=成交额(万) 38=换手率% 39=市盈率TTM
   *   43=振幅% 44=流通市值(亿) 45=总市值(亿) 46=市净率 49=量比
   * 注：46 市净率与东财 PB_MRQ 口径不同（茅台腾讯 7.26 / 东财 6.23），故不采用，
   *     PB 一律以东财估值接口为准。
   */
  function quote(secid) {
    const symbol = toTencentSymbol(secid);
    return loadScriptGlobal('https://qt.gtimg.cn/q=' + symbol, 'v_' + symbol, 10000)
      .then(function (data) {
        const d = String(data).split('~');
        if (d.length < 50) throw new Error('行情格式异常');
        const cap = function (v) {    // 腾讯返回亿，转元
          const x = num(v); return x === null ? null : x * 1e8;
        };
        return {
          code: d[2], name: d[1],
          price: num(d[3]),
          preClose: num(d[4]), open: num(d[5]),
          high: num(d[33]), low: num(d[34]),
          volume: num(d[6]),                // 手
          amount: (function () {            // 成交额（元），优先用组合字段第三段
            const combo = String(d[35] || '').split('/');
            if (combo[2] && Number(combo[2])) return Number(combo[2]);
            const x = num(d[37]); return x === null ? null : x * 10000;
          })(),
          mktCap: cap(d[45]),               // 总市值(元)
          floatCap: cap(d[44]),             // 流通市值(元)
          peTTM: num(d[39]),                // 市盈率TTM（盘中动态）
          turnover: num(d[38]),             // 换手率 %
          amplitude: num(d[43]),            // 振幅 %
          chg: num(d[31]),                  // 涨跌额
          chgPct: num(d[32]),               // 涨跌幅 %
          volRatio: num(d[49]),             // 量比
          tickTime: formatTick(d[30])       // 行情时间戳，如 2026-08-03 14:44:31
        };
      });
  }

  /** 腾讯行情时间戳 20260803144431 → 2026-08-03 14:44:31 */
  function formatTick(s) {
    s = String(s || '').trim();
    if (s.length < 14) return null;
    return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) + ' '
      + s.slice(8, 10) + ':' + s.slice(10, 12) + ':' + s.slice(12, 14);
  }

  function toTencentSymbol(secid) {
    const mk = String(secid).split('.')[0], code = String(secid).split('.')[1];
    if (mk === '1') return 'sh' + code;
    if (mk === '0') return 'sz' + code;
    if (mk === '116') return 'hk' + code;
    return 'sh' + code;
  }

  /** 通过 script 标签加载全局变量并读取 */
  function loadScriptGlobal(url, globalName, timeout) {
    return new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      let timer = null;
      function cleanup() {
        clearTimeout(timer);
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function check() {
        if (global[globalName]) { cleanup(); resolve(global[globalName]); return true; }
        return false;
      }
      if (check()) return;
      timer = setTimeout(function () { cleanup(); reject(new Error('请求超时')); }, timeout);
      script.onload = function () {
        if (!check()) { cleanup(); reject(new Error('全局变量未生成')); }
      };
      script.onerror = function () { cleanup(); reject(new Error('网络请求失败')); };
      script.src = url;
      document.head.appendChild(script);
    });
  }

  /** 财务主要指标：年报序列 + 最新报告期（含季报） */
  function finance(secucode, pageSize) {
    const cols = 'SECUCODE,REPORT_DATE,REPORT_TYPE,TOTALOPERATEREVE,PARENTNETPROFIT,'
      + 'XSMLL,XSJLL,ROEJQ,ZCFZL,MGJYXJJE,EPSJB,BPS,'
      + 'TOTALOPERATEREVETZ,PARENTNETPROFITTZ';
    const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
      + '?reportName=RPT_F10_FINANCE_MAINFINADATA'
      + '&columns=' + cols
      + '&filter=' + encodeURIComponent('(SECUCODE="' + secucode + '")')
      + '&pageSize=' + (pageSize || 24)
      + '&sortTypes=-1&sortColumns=REPORT_DATE&source=HSF10&client=PC';
    return jsonp(url, 'callback', 18000).then(function (res) {
      const rows = (res && res.result && res.result.data) || [];
      return rows.map(function (r) {
        return {
          date: (r.REPORT_DATE || '').slice(0, 10),
          type: r.REPORT_TYPE || '',
          revenue: num(r.TOTALOPERATEREVE),
          netProfit: num(r.PARENTNETPROFIT),
          grossMargin: num(r.XSMLL),
          netMargin: num(r.XSJLL),
          roe: num(r.ROEJQ),
          debtRatio: num(r.ZCFZL),
          cfoPerShare: num(r.MGJYXJJE),
          eps: num(r.EPSJB),
          bps: num(r.BPS),
          revYoY: num(r.TOTALOPERATEREVETZ),
          npYoY: num(r.PARENTNETPROFITTZ)
        };
      });
    });
  }

  /** 估值历史序列（PE-TTM / PB），用于计算历史分位 */
  function valuation(code, pageSize) {
    const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
      + '?reportName=RPT_VALUEANALYSIS_DET'
      + '&columns=SECURITY_CODE,TRADE_DATE,PE_TTM,PB_MRQ,TOTAL_MARKET_CAP'
      + '&filter=' + encodeURIComponent('(SECURITY_CODE="' + code + '")')
      + '&pageSize=' + (pageSize || 1250)   // 约 5 年交易日
      + '&sortTypes=-1&sortColumns=TRADE_DATE&source=WEB&client=WEB';
    return jsonp(url, 'callback', 20000).then(function (res) {
      const rows = (res && res.result && res.result.data) || [];
      return rows.map(function (r) {
        return {
          date: (r.TRADE_DATE || '').slice(0, 10),
          pe: num(r.PE_TTM),
          pb: num(r.PB_MRQ),
          cap: num(r.TOTAL_MARKET_CAP)
        };
      }).filter(function (r) { return r.date; });
    });
  }

  /**
   * 日 K 线（前复权）。原腾讯 ifzq.gtimg.cn 的 fqkline 接口在浏览器端返回裸 JSON
   * （不包裹 JSONP 回调），导致回调永不触发、必然超时。改用东方财富 push2his
   * （支持 cb 回调包裹，实测稳定），取前复权日K（约 260 个交易日）。
   * 字段顺序：f51日期 f52开 f53收 f54高 f55低 f56成交量
   */
  function kline(secid, limit) {
    limit = limit || 260;
    const url = 'https://push2his.eastmoney.com/api/qt/stock/kline/get'
      + '?secid=' + secid
      + '&fields1=f1,f2,f3,f4,f5,f6'
      + '&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61'
      + '&klt=101&fqt=1&beg=0&end=20500101&lmt=' + limit;
    return jsonp(url, 'cb', 20000).then(function (res) {
      const d = res && res.data;
      const rows = d && d.klines;
      if (!rows || !rows.length) throw new Error('K线无数据');
      return rows.map(function (row) {
        const p = String(row).split(',');
        return {
          date: p[0],
          open: Number(p[1]), close: Number(p[2]),
          high: Number(p[3]), low: Number(p[4]),
          volume: Number(p[5])
        };
      });
    }).catch(function () {
      // 任何失败都降级为空数组，技术面将如实标注「K线数据不足」
      return [];
    });
  }

  /**
   * 路径式 JSONP：回调函数名写在 URL 路径中（新浪财经的形式），
   * 与 query 参数式 jsonp() 不同，故单独实现。
   * buildUrl(fnName) 负责把回调名拼进路径。
   */
  function jsonpPath(buildUrl, timeout) {
    timeout = timeout || 12000;
    return new Promise(function (resolve, reject) {
      const fn = 'sp_' + Date.now().toString(36) + '_' + (_seq++);
      const script = document.createElement('script');
      let timer = null;
      function cleanup() {
        clearTimeout(timer);
        try { delete global[fn]; } catch (e) { global[fn] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      global[fn] = function (data) { cleanup(); resolve(data); };
      timer = setTimeout(function () { cleanup(); reject(new Error('请求超时')); }, timeout);
      script.onerror = function () { cleanup(); reject(new Error('网络请求失败')); };
      script.src = buildUrl(fn);
      document.head.appendChild(script);
    });
  }

  /**
   * 实时主力资金流 —— 三级降级链，任一命中即返回，并回传实际来源名。
   *   1) 新浪财经 JSONP（实测稳定，盘中实时更新）
   *   2) 东方财富 push2（浏览器端常被反爬拦截，作兜底）
   *   3) 均失败 → null，页面如实标注「未获取」，绝不编造
   */
  function fundFlow(secid) {
    return sinaFundFlow(secid)
      .catch(function () { return emFundFlow(secid); })
      .catch(function () { return null; });
  }

  /** 新浪资金流：r0=超大单 r1=大单 r2=中单 r3=小单，各含 _in/_out（单位：元） */
  function sinaFundFlow(secid) {
    const symbol = toTencentSymbol(secid);   // 与新浪 daima 参数同为 sh/sz + code
    return jsonpPath(function (fn) {
      return 'https://vip.stock.finance.sina.com.cn/quotes_service/api/jsonp_v2.php/'
        + fn + '/MoneyFlow.ssi_ssfx_flzjtj?daima=' + symbol;
    }, 12000).then(function (r) {
      if (!r || r.r0_in === undefined) throw new Error('新浪资金流无数据');
      const f = function (v) { const x = Number(v); return isNaN(x) ? 0 : x; };
      const superNet = f(r.r0_in) - f(r.r0_out);
      const bigNet = f(r.r1_in) - f(r.r1_out);
      const midNet = f(r.r2_in) - f(r.r2_out);
      const smallNet = f(r.r3_in) - f(r.r3_out);
      const mainNet = superNet + bigNet;                       // 主力 = 超大单 + 大单
      const total = f(r.r0) + f(r.r1) + f(r.r2) + f(r.r3);     // 全单成交额
      return {
        mainNet: mainNet,
        mainPct: total > 0 ? (mainNet / total * 100) : null,
        superNet: superNet, bigNet: bigNet,
        midNet: midNet, smallNet: smallNet,
        netAmount: r.netamount !== undefined ? f(r.netamount) : null,
        source: '新浪财经'
      };
    });
  }

  /** 东方财富 push2 资金流（兜底） */
  function emFundFlow(secid) {
    const url = 'https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=' + secid
      + '&fields=f12,f14,f62,f184,f66,f69,f72,f75,f78,f81,f84,f87';
    return jsonp(url, 'cb', 10000).then(function (res) {
      const d = res && res.data && res.data.diff && res.data.diff[0];
      if (!d || d.f62 === undefined || d.f62 === '-') throw new Error('push2 资金流无数据');
      return {
        mainNet: num(d.f62), mainPct: num(d.f184),
        superNet: num(d.f66), bigNet: num(d.f72),
        midNet: num(d.f78), smallNet: num(d.f84),
        netAmount: num(d.f62),
        source: '东方财富'
      };
    });
  }

  /** 近期公告（标题 + 日期，不取全文） */
  function announcements(code, size) {
    const url = 'https://np-anotice-stock.eastmoney.com/api/security/ann'
      + '?page_size=' + (size || 20) + '&page_index=1&ann_type=A&client_source=web'
      + '&stock_list=' + code;
    return jsonpR(url, 'cb', 20000, 1).then(function (res) {
      const list = (res && res.data && res.data.list) || [];
      return list.map(function (a) {
        return {
          date: (a.notice_date || '').slice(0, 10),
          title: a.title || '',
          column: (a.columns && a.columns[0] && a.columns[0].column_name) || '',
          url: a.art_code ? ('https://data.eastmoney.com/notices/detail/' + code + '/' + a.art_code + '.html') : ''
        };
      });
    });
  }

  /** 券商研报 + 评级（近一年），并汇总评级分布与一致预期 PE */
  function research(code) {
    const end = new Date();
    const begin = new Date(end.getTime() - 365 * 864e5);
    const fmt = function (d) {
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    };
    const url = 'https://reportapi.eastmoney.com/report/list'
      + '?code=' + code + '&industryCode=*&industry=*&rating=&ratingChange='
      + '&beginTime=' + fmt(begin) + '&endTime=' + fmt(end)
      + '&pageNo=1&pageSize=40&qType=0&p=1&pageNumber=1';
    return jsonpR(url, 'cb', 15000, 1).then(function (res) {
      const rows = (res && res.data) || [];
      if (!rows.length) return null;
      const dist = { buy: 0, add: 0, neutral: 0, reduce: 0, other: 0 };
      const orgs = {};
      let peSum = 0, peCnt = 0;
      rows.forEach(function (r) {
        const nm = r.emRatingName || '';
        if (/买入/.test(nm)) dist.buy++;
        else if (/增持|推荐/.test(nm)) dist.add++;
        else if (/中性|持有/.test(nm)) dist.neutral++;
        else if (/减持|卖出/.test(nm)) dist.reduce++;
        else dist.other++;
        if (r.orgSName) orgs[r.orgSName] = 1;
        const pe = Number(r.predictThisYearPe);
        if (!isNaN(pe) && pe > 0) { peSum += pe; peCnt++; }
      });
      return {
        total: rows.length,
        orgCount: Object.keys(orgs).length,
        dist: dist,
        consensusPE: peCnt ? peSum / peCnt : null,
        latest: rows.slice(0, 6).map(function (r) {
          return {
            date: (r.publishDate || '').slice(0, 10),
            org: r.orgSName || '',
            title: r.title || '',
            rating: r.emRatingName || '',
            url: r.infoCode ? ('https://data.eastmoney.com/report/info/' + r.infoCode + '.html') : ''
          };
        })
      };
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /** 公司概况（行业、主营） */
  function profile(secucode) {
    const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
      + '?reportName=RPT_F10_BASIC_ORGINFO'
      + '&columns=SECUCODE,SECURITY_NAME_ABBR,EM2016,INDUSTRYCSRC1,MAIN_BUSINESS,BUSINESS_SCOPE,REG_CAPITAL,PROVINCE'
      + '&filter=' + encodeURIComponent('(SECUCODE="' + secucode + '")')
      + '&pageSize=1&source=HSF10&client=PC';
    return jsonp(url, 'callback', 12000).then(function (res) {
      const r = res && res.result && res.result.data && res.result.data[0];
      if (!r) return null;
      return {
        industry: r.EM2016 || r.INDUSTRYCSRC1 || '',
        mainBusiness: r.MAIN_BUSINESS || '',
        province: r.PROVINCE || ''
      };
    });
  }

  /** 主营构成（业务结构占比） */
  function composition(secucode) {
    const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
      + '?reportName=RPT_F10_FN_MAINOP'
      + '&columns=SECUCODE,REPORT_DATE,MAINOP_TYPE,ITEM_NAME,MAIN_BUSINESS_INCOME,'
      + 'MBI_RATIO,MAIN_BUSINESS_PROFIT,GROSS_RPOFIT_RATIO'
      + '&filter=' + encodeURIComponent('(SECUCODE="' + secucode + '")')
      + '&pageSize=60&sortTypes=-1,-1&sortColumns=REPORT_DATE,MAIN_BUSINESS_INCOME'
      + '&source=HSF10&client=PC';
    return jsonp(url, 'callback', 15000).then(function (res) {
      const rows = (res && res.result && res.result.data) || [];
      if (!rows.length) return null;
      const latest = rows[0].REPORT_DATE;
      // MAINOP_TYPE: 1=按行业 2=按产品 3=按地区
      const sameDate = rows.filter(function (r) { return r.REPORT_DATE === latest; });
      const byProduct = sameDate.filter(function (r) { return String(r.MAINOP_TYPE) === '2'; });
      const pick = byProduct.length ? byProduct : sameDate;
      return {
        date: (latest || '').slice(0, 10),
        items: pick.map(function (r) {
          // 接口返回的是小数比例（0.9709），统一转为百分比
          const rt = num(r.MBI_RATIO), gr = num(r.GROSS_RPOFIT_RATIO);
          return {
            name: r.ITEM_NAME || '',
            income: num(r.MAIN_BUSINESS_INCOME),
            ratio: rt === null ? null : rt * 100,
            grossRatio: gr === null ? null : gr * 100
          };
        }).filter(function (x) { return x.name && x.ratio !== null; }).slice(0, 8)
      };
    });
  }

  function num(v) {
    if (v === null || v === undefined || v === '' || v === '-') return null;
    const x = Number(v);
    return isNaN(x) ? null : x;
  }

  /** 毫秒时间戳 → YYYY-MM-DD */
  function tsToDate(ts) {
    if (!ts) return null;
    const d = new Date(Number(ts));
    const p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /** 从基金名称粗略提取跟踪指数/标的（去除公司名与品种后缀）；失败回退原名 */
  const FUND_COYS = ['华泰柏瑞', '华夏', '易方达', '南方', '嘉实', '博时', '银华', '广发', '汇添富', '天弘',
    '富国', '国泰', '华安', '招商', '工银瑞信', '平安', '鹏华', '融通', '大成', '建信', '中欧', '诺安',
    '景顺长城', '兴全', '万家', '前海开源', '华宝', '国联安', '申万菱信', '汇丰晋信', '光大保德信'];
  function deriveIndex(fname) {
    if (!fname) return null;
    let s = fname;
    FUND_COYS.forEach(function (c) { s = s.split(c).join(''); });
    s = s.replace(/(ETF联接|联接|ETF|LOF|指数|交易型开放式|开放式|混合型|股票型|A|C|母基金|分级)/g, '').trim();
    return s || fname;
  }

  /** 加载东财基金全景数据（pingzhongdata，script 全局变量，机制同腾讯行情，浏览器端稳定） */
  function loadPingzhong(code, timeout) {
    timeout = timeout || 15000;
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      let timer = null;
      function cleanup() { clearTimeout(timer); if (s.parentNode) s.parentNode.removeChild(s); }
      function has() { return global.Data_netWorthTrend || global.Data_fundInfo; }
      function check() { if (has()) { cleanup(); resolve(); return true; } return false; }
      if (check()) return;
      timer = setTimeout(function () { cleanup(); reject(new Error('基金数据加载超时')); }, timeout);
      s.onload = function () { if (!check()) { cleanup(); reject(new Error('基金数据未生成')); } };
      s.onerror = function () { cleanup(); reject(new Error('基金数据请求失败')); };
      s.src = 'https://fund.eastmoney.com/pingzhongdata/' + code + '.js';
      document.head.appendChild(s);
    });
  }

  /** ETF 基础资料：规模/净值(折溢价)/经理/跟踪误差评分/资产配置/名称(跟踪标的) */
  function etfProfile(code) {
    return loadPingzhong(code, 15000).then(function () {
      const g = global;
      const out = {
        scale: null, scaleDate: null, scaleMom: null,
        nav: null, navDate: null, navSeries: [],
        manager: null, mgrTenure: null, mgrScale: null,
        trackScore: null, stockPct: null, fname: null, trackIndex: null
      };
      try {
        const fs = g.Data_fluctuationScale;
        if (fs && fs.series && fs.series.length) {
          const last = fs.series[fs.series.length - 1];
          out.scale = num(last.y);
          out.scaleDate = (fs.categories && fs.categories[fs.categories.length - 1]) || null;
          out.scaleMom = last.mom || null;
        }
      } catch (e) {}
      try {
        const nw = g.Data_netWorthTrend;
        if (nw && nw.length) {
          const last = nw[nw.length - 1];
          out.nav = num(last.y);
          out.navDate = tsToDate(last.x);
          out.navSeries = nw.slice(-120).map(function (r) { return { x: tsToDate(r.x), y: num(r.y) }; });
        }
      } catch (e) {}
      try {
        const fm = g.Data_currentFundManager;
        if (fm && fm.length) {
          out.manager = fm[0].name || null;
          out.mgrTenure = fm[0].workTime || null;
          // fundSize 形如 "2372.40亿(31只基金)"，仅提取前导数值（亿元）
          const fs = fm[0].fundSize;
          out.mgrScale = fs ? parseFloat(String(fs).replace(/[^0-9.]/g, '')) : null;
        }
      } catch (e) {}
      try {
        const pe = g.Data_performanceEvaluation;
        if (pe && pe.categories && pe.data) {
          const i = pe.categories.indexOf('跟踪误差');
          if (i >= 0) out.trackScore = num(pe.data[i]);
        }
      } catch (e) {}
      try {
        const aa = g.Data_assetAllocation;
        if (aa && aa.series) {
          const s = aa.series.filter(function (x) { return /股票占净比/.test(x.name); })[0];
          if (s && s.data && s.data.length) out.stockPct = num(s.data[s.data.length - 1]);
        }
      } catch (e) {}
      try {
        const gt = g.Data_grandTotal;
        if (gt && gt.length) out.fname = gt[0].name || null;
      } catch (e) {}
      out.trackIndex = deriveIndex(out.fname);
      return out;
    }).catch(function () { return null; });
  }

  /** 把 secid("1.600519") 转成 SECUCODE("600519.SH") */
  function toSecucode(secid, code) {
    const mk = String(secid).split('.')[0];
    if (mk === '1') return code + '.SH';
    if (mk === '0') return code + '.SZ';
    if (mk === '116') return code + '.HK';
    return code + '.SH';
  }

  global.API = {
    jsonp: jsonp,
    search: search,
    quote: quote,
    finance: finance,
    valuation: valuation,
    kline: kline,
    fundFlow: fundFlow,
    announcements: announcements,
    research: research,
    profile: profile,
    composition: composition,
    etfProfile: etfProfile,
    toSecucode: toSecucode,
    toTencentSymbol: toTencentSymbol
  };
})(window);
