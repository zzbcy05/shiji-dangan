(function () {
  "use strict";
  var CFG = window.SJ_CONFIG || {};
  var BASE = (CFG.SUPABASE_URL || "").replace(/\/$/, "") + "/rest/v1";
  var KEY = CFG.SUPABASE_ANON_KEY || "";
  var WARN_DAYS = 30;

  var state = { reagents: [], stockIn: [], stockOut: [], ledger: [] };

  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fmtNum(n) { var v = Number(n) || 0; return (Math.round(v * 100) / 100).toString(); }
  function toast(msg, isErr) {
    var t = $("#toast"); t.textContent = msg; t.className = "toast" + (isErr ? " err" : ""); t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, 2600);
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch(BASE + path, {
      method: opts.method || "GET",
      headers: {
        "apikey": KEY, "Authorization": "Bearer " + KEY,
        "Content-Type": "application/json",
        "Prefer": opts.prefer || "return=representation"
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (tx) { throw new Error("请求失败（" + r.status + "）" + tx.slice(0, 120)); });
      if (r.status === 204) return null;
      return r.json();
    });
  }

  function loadAll() {
    $("#connStatus").textContent = "连接中…"; $("#connStatus").classList.remove("off");
    return Promise.all([
      api("/sj_reagents?select=*&order=created_at.asc"),
      api("/sj_stock_in?select=*&order=date.desc,created_at.desc"),
      api("/sj_stock_out?select=*&order=date.desc,created_at.desc")
    ]).then(function (res) {
      state.reagents = res[0] || []; state.stockIn = res[1] || []; state.stockOut = res[2] || [];
      buildLedger();
      $("#connStatus").textContent = "已连接";
      renderAll();
    }).catch(function (e) {
      $("#connStatus").textContent = "连接失败"; $("#connStatus").classList.add("off");
      toast("数据加载失败：" + e.message, true);
    });
  }

  function expiryStatus(expiry) {
    if (!expiry) return { key: "ok", label: "—" };
    var t = new Date(todayStr() + "T00:00:00"), e = new Date(expiry + "T00:00:00");
    var days = Math.round((e - t) / 86400000);
    if (days < 0) return { key: "expired", label: "已过期", days: days };
    if (days <= WARN_DAYS) return { key: "warn", label: "临期 · 剩 " + days + " 天", days: days };
    return { key: "ok", label: "正常", days: days };
  }

  function buildLedger() {
    var map = {};
    function keyOf(r) { return [r.reagent_name, r.manufacturer, r.batch, r.expiry].join(""); }
    function ensure(r) {
      var k = keyOf(r);
      if (!map[k]) {
        var rg = state.reagents.filter(function (x) { return x.name === r.reagent_name && x.manufacturer === r.manufacturer; })[0];
        map[k] = { reagent_name: r.reagent_name, spec: rg ? (rg.spec || "") : (r.spec || ""), manufacturer: r.manufacturer, batch: r.batch, expiry: r.expiry, totalIn: 0, totalOut: 0 };
      }
      return map[k];
    }
    state.stockIn.forEach(function (r) { ensure(r).totalIn += Number(r.qty) || 0; });
    state.stockOut.forEach(function (r) { ensure(r).totalOut += Number(r.qty) || 0; });
    state.ledger = Object.keys(map).map(function (k) {
      var row = map[k]; row.balance = row.totalIn - row.totalOut; row.status = expiryStatus(row.expiry); return row;
    }).sort(function (a, b) {
      if (a.expiry !== b.expiry) return a.expiry < b.expiry ? -1 : 1;
      return a.reagent_name < b.reagent_name ? -1 : 1;
    });
  }

  /* ---------- 导航 ---------- */
  var TITLES = { dashboard: "概览", reagents: "试剂档案", stockin: "入库登记", stockout: "出库登记", ledger: "库存台账", queryin: "入库查询", queryout: "出库查询" };
  $$("#nav .nav-item").forEach(function (btn) {
    btn.addEventListener("click", function () {
      $$("#nav .nav-item").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      $$(".view").forEach(function (v) { v.classList.remove("active"); });
      $("#view-" + btn.dataset.view).classList.add("active");
      $("#pageTitle").textContent = TITLES[btn.dataset.view] || "";
      window.scrollTo(0, 0);
    });
  });
  $("#todayLabel").textContent = todayStr();

  /* ---------- 概览 ---------- */
  function renderDashboard() {
    var active = state.reagents.filter(function (r) { return r.active; }).length;
    var inStock = state.ledger.filter(function (r) { return r.balance > 0; });
    var warn = inStock.filter(function (r) { return r.status.key === "warn"; }).length;
    var expired = inStock.filter(function (r) { return r.status.key === "expired"; }).length;
    var t = todayStr();
    var todayIn = state.stockIn.filter(function (r) { return r.date === t; }).length;
    var todayOut = state.stockOut.filter(function (r) { return r.date === t; }).length;
    $("#statCards").innerHTML = [
      { n: active, l: "在用试剂档案", c: "" },
      { n: inStock.length, l: "在库批次", c: "good" },
      { n: warn, l: "临期批次（30天内）", c: "warn" },
      { n: expired, l: "已过期批次", c: "bad" },
      { n: todayIn + " / " + todayOut, l: "今日入库 / 出库笔数", c: "" }
    ].map(function (c) { return '<div class="card ' + c.c + '"><div class="num">' + c.n + '</div><div class="label">' + c.l + "</div></div>"; }).join("");

    var alerts = inStock.filter(function (r) { return r.status.key !== "ok"; })
      .sort(function (a, b) { return a.status.days - b.status.days; });
    $("#alertList").innerHTML = alerts.length ? alerts.map(function (r) {
      return '<div class="alert-item ' + r.status.key + '"><span class="badge ' + r.status.key + '">' + r.status.label + '</span>' +
        '<span class="grow">' + esc(r.reagent_name) + " · " + esc(r.manufacturer) + " · 批号 " + esc(r.batch) + "</span>" +
        "<span>有效期至 " + esc(r.expiry) + " · 结存 " + fmtNum(r.balance) + "</span></div>";
    }).join("") : '<div class="empty">暂无效期提醒，库存健康。</div>';

    var recent = state.stockIn.map(function (r) { return Object.assign({ dir: "in" }, r); })
      .concat(state.stockOut.map(function (r) { return Object.assign({ dir: "out" }, r); }))
      .sort(function (a, b) { return (b.date + b.created_at) < (a.date + a.created_at) ? -1 : 1; }).slice(0, 10);
    $("#recentTable").innerHTML = "<thead><tr><th>日期</th><th>类型</th><th>试剂名称</th><th>厂家</th><th>批号</th><th>有效期至</th><th class='num'>数量</th></tr></thead><tbody>" +
      (recent.length ? recent.map(function (r) {
        return "<tr><td>" + esc(r.date) + "</td><td><span class='badge " + r.dir + "'>" + (r.dir === "in" ? "入库" : "出库") + "</span></td><td>" + esc(r.reagent_name) + "</td><td>" + esc(r.manufacturer) + "</td><td>" + esc(r.batch) + "</td><td>" + esc(r.expiry) + "</td><td class='num'>" + fmtNum(r.qty) + "</td></tr>";
      }).join("") : "<tr><td colspan='7' class='empty'>暂无流水，先去登记一笔入库吧。</td></tr>") + "</tbody>";
  }

  /* ---------- 试剂档案 ---------- */
  function renderReagents() {
    var q = ($("#reagentSearch").value || "").trim();
    var showOff = $("#showDisabled").checked;
    var rows = state.reagents.filter(function (r) {
      if (!showOff && !r.active) return false;
      if (!q) return true;
      return (r.name + r.manufacturer + (r.spec || "")).indexOf(q) >= 0;
    });
    $("#reagentTable").innerHTML = "<thead><tr><th>试剂名称</th><th>规格</th><th>厂家</th><th>状态</th><th>操作</th></tr></thead><tbody>" +
      (rows.length ? rows.map(function (r) {
        return "<tr><td>" + esc(r.name) + "</td><td>" + esc(r.spec || "—") + "</td><td>" + esc(r.manufacturer) + "</td>" +
          "<td>" + (r.active ? "<span class='badge ok'>在用</span>" : "<span class='badge off'>已停用</span>") + "</td>" +
          "<td><button class='btn small' data-edit='" + r.id + "'>编辑</button> " +
          (r.active ? "<button class='btn small danger' data-toggle='" + r.id + "'>停用</button>" : "<button class='btn small' data-toggle='" + r.id + "'>重新启用</button>") + "</td></tr>";
      }).join("") : "<tr><td colspan='5' class='empty'>暂无试剂档案，点击「新增试剂」添加。</td></tr>") + "</tbody>";
    $$("#reagentTable [data-edit]").forEach(function (b) { b.addEventListener("click", function () { openReagentModal(b.dataset.edit); }); });
    $$("#reagentTable [data-toggle]").forEach(function (b) { b.addEventListener("click", function () { toggleReagent(b.dataset.toggle); }); });
  }
  function openReagentModal(id) {
    var f = $("#reagentForm"); f.reset(); f.id.value = id || "";
    $("#reagentModalTitle").textContent = id ? "编辑试剂" : "新增试剂";
    if (id) { var r = state.reagents.filter(function (x) { return x.id === id; })[0]; if (r) { f.name.value = r.name; f.spec.value = r.spec || ""; f.manufacturer.value = r.manufacturer; } }
    $("#reagentModal").hidden = false;
  }
  function closeReagentModal() { $("#reagentModal").hidden = true; }
  $("#addReagentBtn").addEventListener("click", function () { openReagentModal(""); });
  $("#reagentModalClose").addEventListener("click", closeReagentModal);
  $("#reagentCancelBtn").addEventListener("click", closeReagentModal);
  $("#reagentModal").addEventListener("click", function (e) { if (e.target === this) closeReagentModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeReagentModal(); });
  $("#reagentForm").addEventListener("submit", function (e) {
    e.preventDefault(); var f = e.target;
    var body = { name: f.name.value.trim(), spec: f.spec.value.trim(), manufacturer: f.manufacturer.value.trim() };
    var p = f.id.value ? api("/sj_reagents?id=eq." + f.id.value, { method: "PATCH", body: body }) : api("/sj_reagents", { method: "POST", body: body });
    p.then(function () { closeReagentModal(); toast("试剂档案已保存"); loadAll(); }).catch(function (err) { toast(err.message, true); });
  });
  function toggleReagent(id) {
    var r = state.reagents.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    api("/sj_reagents?id=eq." + id, { method: "PATCH", body: { active: !r.active } })
      .then(function () { toast(r.active ? "已停用（历史记录保留）" : "已重新启用"); loadAll(); })
      .catch(function (err) { toast(err.message, true); });
  }
  $("#reagentSearch").addEventListener("input", renderReagents);
  $("#showDisabled").addEventListener("change", renderReagents);

  /* ---------- 出入库表单 ---------- */
  function activeReagents() { return state.reagents.filter(function (r) { return r.active; }); }
  function fillReagentSelects() {
    var names = [];
    activeReagents().forEach(function (r) { if (names.indexOf(r.name) < 0) names.push(r.name); });
    ["#stockinForm select[name=reagent]", "#stockoutForm select[name=reagent]"].forEach(function (sel) {
      var el = $(sel), cur = el.value;
      el.innerHTML = "<option value=''>请选择试剂</option>" + names.map(function (n) { return "<option>" + esc(n) + "</option>"; }).join("");
      if (cur) el.value = cur;
    });
    fillManufacturerSelects();
  }
  function fillManufacturerSelects() {
    [["#stockinForm"], ["#stockoutForm"]].forEach(function (pair) {
      var form = $(pair[0]); var name = form.reagent.value; var el = form.manufacturer; var cur = el.value;
      var mans = [];
      activeReagents().forEach(function (r) { if ((!name || r.name === name) && mans.indexOf(r.manufacturer) < 0) mans.push(r.manufacturer); });
      el.innerHTML = "<option value=''>请选择厂家</option>" + mans.map(function (m) { return "<option>" + esc(m) + "</option>"; }).join("");
      if (cur && mans.indexOf(cur) >= 0) el.value = cur; else if (mans.length === 1) el.value = mans[0];
    });
    fillBatchSelect();
  }
  function fillBatchSelect() {
    var form = $("#stockoutForm"); var el = form.batch;
    var name = form.reagent.value, man = form.manufacturer.value;
    var batches = state.ledger.filter(function (r) { return r.balance > 0 && (!name || r.reagent_name === name) && (!man || r.manufacturer === man); });
    el.innerHTML = "<option value=''>请选择批号</option>" + batches.map(function (r) {
      return "<option value='" + esc(r.batch) + "' data-expiry='" + esc(r.expiry) + "' data-balance='" + r.balance + "'>" + esc(r.batch) + "（效期 " + esc(r.expiry) + " · 结存 " + fmtNum(r.balance) + "）</option>";
    }).join("");
    updateStockoutHint();
  }
  function updateStockoutHint() {
    var form = $("#stockoutForm"); var opt = form.batch.options[form.batch.selectedIndex];
    var hint = $("#stockoutHint");
    if (opt && opt.dataset && opt.dataset.expiry) {
      form.expiry.value = opt.dataset.expiry;
      var st = expiryStatus(opt.dataset.expiry);
      hint.textContent = "该批结存 " + fmtNum(opt.dataset.balance) + " · " + st.label;
      hint.style.color = st.key === "expired" ? "var(--red)" : (st.key === "warn" ? "var(--amber)" : "var(--accent-dark)");
    } else { form.expiry.value = ""; hint.textContent = ""; }
  }
  $("#stockinForm").reagent.addEventListener("change", fillManufacturerSelects);
  $("#stockoutForm").reagent.addEventListener("change", fillManufacturerSelects);
  $("#stockoutForm").manufacturer.addEventListener("change", fillBatchSelect);
  $("#stockoutForm").batch.addEventListener("change", updateStockoutHint);

  function entryBody(form) {
    return {
      date: form.date.value, reagent_name: form.reagent.value, manufacturer: form.manufacturer.value,
      batch: form.batch.value.trim(), expiry: form.expiry.value, qty: Number(form.qty.value), remark: form.remark.value.trim()
    };
  }
  $("#stockinForm").addEventListener("submit", function (e) {
    e.preventDefault(); var f = e.target;
    api("/sj_stock_in", { method: "POST", body: entryBody(f) }).then(function () {
      toast("入库已保存"); f.batch.value = ""; f.qty.value = ""; f.remark.value = ""; loadAll();
    }).catch(function (err) { toast(err.message, true); });
  });
  $("#stockoutForm").addEventListener("submit", function (e) {
    e.preventDefault(); var f = e.target;
    var opt = f.batch.options[f.batch.selectedIndex];
    var bal = opt && opt.dataset ? Number(opt.dataset.balance) : 0;
    if (Number(f.qty.value) > bal) { toast("出库数量超过该批结存（" + fmtNum(bal) + "），请核对", true); return; }
    if (expiryStatus(f.expiry.value).key === "expired" && !confirm("该批试剂已过期，确定要出库吗？")) return;
    api("/sj_stock_out", { method: "POST", body: entryBody(f) }).then(function () {
      toast("出库已保存"); f.qty.value = ""; f.remark.value = ""; loadAll();
    }).catch(function (err) { toast(err.message, true); });
  });

  function renderRecentEntries(tableSel, rows, table) {
    $(tableSel).innerHTML = "<thead><tr><th>日期</th><th>试剂名称</th><th>厂家</th><th>批号</th><th>有效期至</th><th class='num'>数量</th><th>备注</th><th></th></tr></thead><tbody>" +
      (rows.length ? rows.slice(0, 10).map(function (r) {
        return "<tr><td>" + esc(r.date) + "</td><td>" + esc(r.reagent_name) + "</td><td>" + esc(r.manufacturer) + "</td><td>" + esc(r.batch) + "</td><td>" + esc(r.expiry) + "</td><td class='num'>" + fmtNum(r.qty) + "</td><td>" + esc(r.remark || "") + "</td>" +
          "<td><button class='btn small danger' data-del='" + r.id + "'>删除</button></td></tr>";
      }).join("") : "<tr><td colspan='8' class='empty'>暂无记录。</td></tr>") + "</tbody>";
    $$(" [data-del]", $(tableSel)).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("确定删除这条记录吗？台账将随之更新。")) return;
        api("/" + table + "?id=eq." + b.dataset.del, { method: "DELETE", prefer: "return=minimal" })
          .then(function () { toast("已删除"); loadAll(); }).catch(function (err) { toast(err.message, true); });
      });
    });
  }

  /* ---------- 台账 ---------- */
  function ledgerRows() {
    var q = ($("#ledgerSearch").value || "").trim();
    var st = $("#ledgerStatus").value;
    var showZero = $("#ledgerShowZero").checked;
    return state.ledger.filter(function (r) {
      if (!showZero && r.balance <= 0) return false;
      if (st && r.status.key !== st) return false;
      if (q && (r.reagent_name + r.manufacturer + r.batch).indexOf(q) < 0) return false;
      return true;
    });
  }
  var LEDGER_COLS = ["试剂名称", "规格", "厂家", "批号", "有效期至", "累计入库", "累计出库", "结存数量", "效期状态"];
  function ledgerCells(r) { return [r.reagent_name, r.spec || "—", r.manufacturer, r.batch, r.expiry, fmtNum(r.totalIn), fmtNum(r.totalOut), fmtNum(r.balance), r.status.label]; }
  function renderLedger() {
    var rows = ledgerRows();
    $("#ledgerTable").innerHTML = "<thead><tr>" + LEDGER_COLS.map(function (c, i) { return "<th" + (i >= 5 && i <= 7 ? " class='num'" : "") + ">" + c + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.map(function (r) {
        var cells = ledgerCells(r);
        return "<tr>" + cells.map(function (c, i) {
          if (i === 8) return "<td><span class='badge " + r.status.key + "'>" + esc(c) + "</span></td>";
          return "<td" + (i >= 5 && i <= 7 ? " class='num'" : "") + ">" + esc(c) + "</td>";
        }).join("") + "</tr>";
      }).join("") : "<tr><td colspan='9' class='empty'>暂无符合条件的库存批次。</td></tr>") + "</tbody>";
    var sum = rows.reduce(function (a, r) { return a + r.balance; }, 0);
    $("#ledgerSummary").textContent = "共 " + rows.length + " 个批次 · 结存合计 " + fmtNum(sum) + "（按试剂名称＋厂家＋批号＋有效期分行汇总）";
  }
  $("#ledgerSearch").addEventListener("input", renderLedger);
  $("#ledgerStatus").addEventListener("change", renderLedger);
  $("#ledgerShowZero").addEventListener("change", renderLedger);

  /* ---------- 查询 ---------- */
  var ENTRY_COLS = ["日期", "试剂名称", "厂家", "批号", "有效期至", "数量", "备注"];
  function entryCells(r) { return [r.date, r.reagent_name, r.manufacturer, r.batch, r.expiry, fmtNum(r.qty), r.remark || ""]; }
  function queryRows(kind) {
    var p = kind === "in" ? "qi" : "qo";
    var from = $("#" + p + "From").value, to = $("#" + p + "To").value;
    var name = ($("#" + p + "Name").value || "").trim(), batch = ($("#" + p + "Batch").value || "").trim();
    var src = kind === "in" ? state.stockIn : state.stockOut;
    return src.filter(function (r) {
      if (from && r.date < from) return false;
      if (to && r.date > to) return false;
      if (name && r.reagent_name.indexOf(name) < 0) return false;
      if (batch && r.batch.indexOf(batch) < 0) return false;
      return true;
    });
  }
  function renderQuery(kind) {
    var p = kind === "in" ? "qi" : "qo";
    var rows = queryRows(kind);
    $("#" + p + "Table").innerHTML = "<thead><tr>" + ENTRY_COLS.map(function (c, i) { return "<th" + (i === 5 ? " class='num'" : "") + ">" + c + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.map(function (r) {
        return "<tr>" + entryCells(r).map(function (c, i) { return "<td" + (i === 5 ? " class='num'" : "") + ">" + esc(c) + "</td>"; }).join("") + "</tr>";
      }).join("") : "<tr><td colspan='7' class='empty'>暂无符合条件的记录。</td></tr>") + "</tbody>";
    var sum = rows.reduce(function (a, r) { return a + (Number(r.qty) || 0); }, 0);
    $("#" + p + "Summary").textContent = "共 " + rows.length + " 条 · 数量合计 " + fmtNum(sum);
  }
  $("#qiBtn").addEventListener("click", function () { renderQuery("in"); });
  $("#qoBtn").addEventListener("click", function () { renderQuery("out"); });

  /* ---------- 打印与导出 ---------- */
  function printTable(title, cols, rowsCells, numIdx) {
    var html = "<h1>" + esc(title) + "</h1><div class='p-sub'>检验科试剂档案管理 · 打印日期 " + todayStr() + "</div><table><thead><tr>" +
      cols.map(function (c, i) { return "<th" + (numIdx.indexOf(i) >= 0 ? " class='num'" : "") + ">" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rowsCells.map(function (cells) {
        return "<tr>" + cells.map(function (c, i) { return "<td" + (numIdx.indexOf(i) >= 0 ? " class='num'" : "") + ">" + esc(c) + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table><div class='p-foot'><span>共 " + rowsCells.length + " 条</span><span>制表：试剂档案管理系统</span></div>";
    $("#printArea").innerHTML = html;
    window.print();
  }
  function exportExcel(filename, cols, rowsCells) {
    var html = "<html xmlns:x='urn:schemas-microsoft-com:office:excel'><head><meta charset='UTF-8'></head><body><table border='1'><thead><tr>" +
      cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rowsCells.map(function (cells) { return "<tr>" + cells.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table></body></html>";
    var blob = new Blob(["﻿" + html], { type: "application/vnd.ms-excel;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename + "-" + todayStr() + ".xls";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast("已导出 Excel");
  }
  $("#ledgerPrintBtn").addEventListener("click", function () { printTable("试剂库存台账", LEDGER_COLS, ledgerRows().map(ledgerCells), [5, 6, 7]); });
  $("#ledgerExportBtn").addEventListener("click", function () { exportExcel("试剂库存台账", LEDGER_COLS, ledgerRows().map(ledgerCells)); });
  $("#qiPrintBtn").addEventListener("click", function () { printTable("试剂入库记录", ENTRY_COLS, queryRows("in").map(entryCells), [5]); });
  $("#qiExportBtn").addEventListener("click", function () { exportExcel("试剂入库记录", ENTRY_COLS, queryRows("in").map(entryCells)); });
  $("#qoPrintBtn").addEventListener("click", function () { printTable("试剂出库记录", ENTRY_COLS, queryRows("out").map(entryCells), [5]); });
  $("#qoExportBtn").addEventListener("click", function () { exportExcel("试剂出库记录", ENTRY_COLS, queryRows("out").map(entryCells)); });

  function renderAll() {
    renderDashboard(); renderReagents(); fillReagentSelects();
    renderRecentEntries("#stockinRecent", state.stockIn, "sj_stock_in");
    renderRecentEntries("#stockoutRecent", state.stockOut, "sj_stock_out");
    renderLedger(); renderQuery("in"); renderQuery("out");
  }

  $("#stockinForm").date.value = todayStr();
  $("#stockoutForm").date.value = todayStr();
  loadAll();
})();
