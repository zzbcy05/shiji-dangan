(function () {
"use strict";
var CFG = window.SJ_CONFIG || {};
var BASE = (CFG.SUPABASE_URL || "").replace(/\/$/, "") + "/rest/v1";
var KEY = CFG.SUPABASE_ANON_KEY || "";
var NEAR_DAYS = 30;

var state = { reagents: [], stockIn: [], stockOut: [], manufacturers: [], editingReagentId: null};

function $(s, el) { return (el || document).querySelector(s);}
function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s));}
function esc(s) { return String(s == null? "": s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c];});}
function todayStr() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");}
function fmtQty(n) { var v = Math.round(Number(n) * 100) / 100; return String(v);}
function daysUntil(dateStr) { var t = new Date(todayStr() + "T00:00:00"); var d = new Date(dateStr + "T00:00:00"); return Math.round((d - t) / 86400000);}
function expiryStatus(expiry) { var d = daysUntil(expiry); if (d < 0) return { key: "expired", label: "已过期 " + (-d) + " 天", cls: "badge-red"}; if (d <= NEAR_DAYS) return { key: "near", label: "临期 · 剩 " + d + " 天", cls: "badge-amber"}; return { key: "ok", label: "正常", cls: "badge-green"};}
var toastTimer = null;
function toast(msg, isErr) { var t = $("#toast"); t.textContent = msg; t.className = "toast" + (isErr? " err": ""); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true;}, 2600);}

function api(path, opts) {
opts = opts || {};
return fetch(BASE + path, {
method: opts.method || "GET",
headers: { "apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json", "Prefer": "return=representation"},
body: opts.body? JSON.stringify(opts.body): undefined
}).then(function (r) {
if (!r.ok) return r.text().then(function (txt) { throw new Error("请求失败（" + r.status + "）" + txt.slice(0, 120));});
if (r.status === 204) return null;
return r.json();
});
}

function loadAll() {
return Promise.all([
api("/sj_reagents?select=*&order=created_at.asc"),
api("/sj_stock_in?select=*&order=date.desc,created_at.desc"),
api("/sj_stock_out?select=*&order=date.desc,created_at.desc"),
api("/sj_manufacturers?select=*&order=created_at.asc").catch(function () { return []; })
]).then(function (res) {
state.reagents = res[0] || []; state.stockIn = res[1] || []; state.stockOut = res[2] || []; state.manufacturers = res[3] || [];
$("#connBadge").textContent = "已连接"; $("#connBadge").className = "conn ok";
renderAll();
}).catch(function (e) {
$("#connBadge").textContent = "连接失败"; $("#connBadge").className = "conn bad";
toast("数据加载失败：" + e.message, true);
});
}

// ---------- 台账聚合：名称+厂家+批号+效期 四维 ----------
function ledgerKey(r) { return [r.reagent_name, r.manufacturer, r.batch, r.expiry].join("|");}
function buildLedger() {
var map = {};
function ensure(r) { var k = ledgerKey(r); if (!map[k]) map[k] = { reagent_name: r.reagent_name, manufacturer: r.manufacturer, batch: r.batch, expiry: r.expiry, inQty: 0, outQty: 0}; return map[k];}
state.stockIn.forEach(function (r) { ensure(r).inQty += Number(r.qty) || 0;});
state.stockOut.forEach(function (r) { ensure(r).outQty += Number(r.qty) || 0;});
var specByName = {};
state.reagents.forEach(function (r) { specByName[r.name + "|" + r.manufacturer] = r.spec || "";});
return Object.keys(map).map(function (k) {
var row = map[k];
row.balance = Math.round((row.inQty - row.outQty) * 100) / 100;
row.spec = specByName[row.reagent_name + "|" + row.manufacturer] || "";
row.status = expiryStatus(row.expiry);
return row;
}).sort(function (a, b) { return a.expiry < b.expiry? -1: a.expiry > b.expiry? 1: (a.reagent_name < b.reagent_name? -1: 1);});
}
function reagentBalance(name, manufacturer) {
var total = 0;
buildLedger().forEach(function (r) { if (r.reagent_name === name && r.manufacturer === manufacturer) total += r.balance;});
return Math.round(total * 100) / 100;
}
function activeReagents() { return state.reagents.filter(function (r) { return r.active;});}

// ---------- 视图切换 ----------
var TITLES = { dashboard: "概览", reagents: "试剂档案", stockin: "入库", stockout: "出库", ledger: "库存台账"};
function switchView(name) {
$$(".nav-item").forEach(function (b) { b.classList.toggle("active", b.dataset.view === name);});
$$(".view").forEach(function (v) { v.classList.toggle("active", v.id === "view-" + name);});
$("#viewTitle").textContent = TITLES[name] || name;
window.scrollTo(0, 0);
}
$$(".nav-item").forEach(function (b) { b.addEventListener("click", function () { switchView(b.dataset.view); closeDrawer(); }); });
  function closeDrawer() { $(".sidebar").classList.remove("open"); $("#drawerBackdrop").hidden = true; }
  $("#menuBtn").addEventListener("click", function () { $(".sidebar").classList.add("open"); $("#drawerBackdrop").hidden = false; });
  $("#drawerBackdrop").addEventListener("click", closeDrawer);
$$("[data-goto]").forEach(function (b) { b.addEventListener("click", function () { switchView(b.dataset.goto);});});
$("#quickInBtn").addEventListener("click", function () { gotoIn(null);});
$("#quickOutBtn").addEventListener("click", function () { gotoOut(null);});

// ---------- 预填跳转 ----------
function gotoIn(prefill) {
switchView("stockin");
if (prefill) {
setSelectValue($("#inReagent"), prefill.reagent_name);
refreshManufacturerOptions("in");
setSelectValue($("#inManufacturer"), prefill.manufacturer);
$("#inBatch").value = prefill.batch || "";
if (prefill.expiry) $("#inExpiry").value = prefill.expiry;
$("#inQty").focus();
}
}
function gotoOut(prefill) {
switchView("stockout");
if (prefill) {
setSelectValue($("#outReagent"), prefill.reagent_name);
refreshManufacturerOptions("out");
setSelectValue($("#outManufacturer"), prefill.manufacturer);
refreshBatchOptions();
if (prefill.batch) setSelectValue($("#outBatch"), prefill.batch + "|" + prefill.expiry);
onBatchChange();
$("#outQty").focus();
}
}
function setSelectValue(sel, value) {
if (!sel || value == null) return;
for (var i = 0; i < sel.options.length; i++) { if (sel.options[i].value === value) { sel.selectedIndex = i; return;}}
}

// ---------- 概览 ----------
function renderDashboard() {
var ledger = buildLedger();
var inStock = ledger.filter(function (r) { return r.balance > 0;});
var near = inStock.filter(function (r) { return r.status.key === "near";});
var expired = inStock.filter(function (r) { return r.status.key === "expired";});
var since = new Date(); since.setDate(since.getDate() - 30);
var sinceStr = since.getFullYear() + "-" + String(since.getMonth() + 1).padStart(2, "0") + "-" + String(since.getDate()).padStart(2, "0");
var in30 = state.stockIn.filter(function (r) { return r.date >= sinceStr;}).length;
var out30 = state.stockOut.filter(function (r) { return r.date >= sinceStr;}).length;
$("#statCards").innerHTML =
card("在用试剂档案", activeReagents().length, "") +
card("在库批次", inStock.length, "") +
card("临期批次", near.length, near.length? "warn": "") +
card("已过期批次", expired.length, expired.length? "danger": "") +
card("近 30 天入库 / 出库", in30 + " / " + out30, "");
function card(label, value, cls) { return '<div class="card ' + cls + '"><span>' + label + "</span><strong>" + value + "</strong></div>";}

var alerts = inStock.filter(function (r) { return r.status.key!== "ok";});
$("#alertList").innerHTML = alerts.length? alerts.map(function (r, i) {
return '<li><div class="alert-main"><strong>' + esc(r.reagent_name) + '</strong><span class="muted">批号 ' + esc(r.batch) + " · 有效期至 " + esc(r.expiry) + " · 结存 " + fmtQty(r.balance) + '</span></div><span class="badge ' + r.status.cls + '">' + r.status.label + '</span><button class="btn sm" data-alert-out="' + i + '">出库</button></li>';
}).join(""): '<li class="empty">没有临期或过期批次，库存效期健康。</li>';
$$("[data-alert-out]").forEach(function (b) { b.addEventListener("click", function () { gotoOut(alerts[Number(b.dataset.alertOut)]);});});

function recentHtml(list) {
if (!list.length) return '<li class="empty">暂无记录</li>';
return list.slice(0, 5).map(function (r) { return "<li><span>" + esc(r.date) + "</span><strong>" + esc(r.reagent_name) + '</strong><span class="muted">批号 ' + esc(r.batch) + '</span><span class="num">' + fmtQty(r.qty) + "</span></li>";}).join("");
}
$("#recentIn").innerHTML = recentHtml(state.stockIn);
$("#recentOut").innerHTML = recentHtml(state.stockOut);
}

// ---------- 试剂档案 ----------
function renderReagents() {
var kw = ($("#reagentSearch").value || "").trim().toLowerCase();
var showInactive = $("#showInactive").checked;
var rows = state.reagents.filter(function (r) {
if (!showInactive &&!r.active) return false;
if (kw && (r.name + " " + r.manufacturer).toLowerCase().indexOf(kw) < 0) return false;
return true;
});
$("#reagentRows").innerHTML = rows.length? rows.map(function (r) {
return "<tr" + (r.active? "": ' class="inactive"') + "><td><strong>" + esc(r.name) + "</strong></td><td>" + esc(r.spec || "—") + "</td><td>" + esc(r.manufacturer) + '</td><td class="num">' + fmtQty(reagentBalance(r.name, r.manufacturer)) + '</td><td><span class="badge ' + (r.active? "badge-green": "badge-grey") + '">' + (r.active? "在用": "已停用") + '</span></td><td class="num"><button class="btn sm ghost" data-edit="' + r.id + '">编辑</button> <button class="btn sm ghost" data-toggle="' + r.id + '">' + (r.active? "停用": "启用") + "</button></td></tr>";
}).join(""): '<tr><td colspan="6" class="empty">没有符合条件的试剂，点右上角「＋ 新增试剂」添加。</td></tr>';
$("#reagentFoot").textContent = "共 " + rows.length + " 条档案 · 停用只影响下拉选择，历史出入库记录保留。";
$$("[data-edit]").forEach(function (b) { b.addEventListener("click", function () { openReagentModal(b.dataset.edit);});});
$$("[data-toggle]").forEach(function (b) { b.addEventListener("click", function () { toggleReagent(b.dataset.toggle);});});
}
function openReagentModal(id) {
state.editingReagentId = id || null;
var r = id? state.reagents.filter(function (x) { return x.id === id;})[0]: null;
$("#reagentModalTitle").textContent = r? "编辑试剂": "新增试剂";
$("#rName").value = r? r.name: ""; $("#rSpec").value = r? (r.spec || ""): "";
renderManOptions(r? r.manufacturer: "");
$("#newManName").value = "";
$("#reagentModal").hidden = false;
$("#rName").focus();
}
function closeReagentModal() { $("#reagentModal").hidden = true; state.editingReagentId = null;}
$("#addReagentBtn").addEventListener("click", function () { openReagentModal(null);});
$("#reagentModalClose").addEventListener("click", closeReagentModal);
$("#reagentCancelBtn").addEventListener("click", closeReagentModal);
$("#reagentModal").addEventListener("click", function (e) { if (e.target === this) closeReagentModal();});
document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeReagentModal();});
$("#reagentForm").addEventListener("submit", function (e) {
e.preventDefault();
var manVal = $("#rManufacturer").value || $("#newManName").value.trim();
var body = { name: $("#rName").value.trim(), spec: $("#rSpec").value.trim(), manufacturer: manVal};
if (!body.name ||!body.manufacturer) { toast("请填写试剂名称，并选择或添加厂家", true); return; }
addManufacturer(body.manufacturer).then(function () { saveReagent(body); });
});
function saveReagent(body) {
var dup = state.reagents.some(function (r) { return r.name === body.name && r.manufacturer === body.manufacturer && r.id!== state.editingReagentId;});
if (dup) { toast("同名同厂家的试剂档案已存在", true); return;}
var req = state.editingReagentId? api("/sj_reagents?id=eq." + state.editingReagentId, { method: "PATCH", body: body}): api("/sj_reagents", { method: "POST", body: body});
req.then(function (rows) {
var row = rows && rows[0];
if (row) {
var idx = state.reagents.findIndex(function (r) { return r.id === row.id; });
if (idx >= 0) state.reagents[idx] = row; else state.reagents.push(row);
renderAll();
}
closeReagentModal(); toast("试剂档案已保存"); return loadAll();
}).catch(function (err) { toast(err.message, true);});
}
function toggleReagent(id) {
var r = state.reagents.filter(function (x) { return x.id === id;})[0]; if (!r) return;
api("/sj_reagents?id=eq." + id, { method: "PATCH", body: { active:!r.active}}).then(function () { toast(r.active? "已停用，历史记录保留": "已启用"); return loadAll();}).catch(function (e) { toast(e.message, true);});
}
// ---------- 常用厂家库 ----------
function manufacturerNames() {
var names = state.manufacturers.map(function (m) { return m.name; });
state.reagents.forEach(function (r) { if (names.indexOf(r.manufacturer) < 0) names.push(r.manufacturer); });
return names;
}
function renderManOptions(selected) {
var names = manufacturerNames();
var sel = $("#rManufacturer");
sel.innerHTML = '<option value="">请选择厂家</option>' + names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + "</option>"; }).join("");
if (selected) setSelectValue(sel, selected);
}
function addManufacturer(name) {
name = (name || "").trim();
if (!name) { toast("先输入厂家名称", true); return Promise.resolve(null); }
if (manufacturerNames().indexOf(name) >= 0) { toast("这个厂家已经在列表里了"); return Promise.resolve(name); }
return api("/sj_manufacturers", { method: "POST", body: { name: name } }).then(function (rows) {
var row = (rows && rows[0]) || { name: name };
state.manufacturers.push(row);
toast("厂家「" + name + "」已加入常用列表");
return name;
}).catch(function (e) { toast(e.message, true); return null; });
}
function renderManList() {
var used = {};
state.reagents.forEach(function (r) { used[r.manufacturer] = (used[r.manufacturer] || 0) + 1; });
$("#manList").innerHTML = state.manufacturers.length ? state.manufacturers.map(function (m) {
var n = used[m.name] || 0;
return "<li><strong>" + esc(m.name) + '</strong><span class="muted">' + (n ? n + " 种试剂在用" : "暂无试剂使用") + '</span><button class="btn sm ghost danger" data-man-del="' + m.id + '"' + (n ? " disabled" : "") + ">删除</button></li>";
}).join("") : '<li class="empty">还没有厂家，在上方输入添加。</li>';
$$("[data-man-del]").forEach(function (b) { b.addEventListener("click", function () {
api("/sj_manufacturers?id=eq." + b.dataset.manDel, { method: "DELETE" }).then(function () { toast("厂家已删除"); return loadAll(); }).then(function () { renderManList(); renderManOptions($("#rManufacturer").value); }).catch(function (e) { toast(e.message, true); });
}); });
}
$("#manManageBtn").addEventListener("click", function () { renderManList(); $("#manModal").hidden = false; $("#manNewName").focus(); });
$("#manModalClose").addEventListener("click", function () { $("#manModal").hidden = true; });
$("#manModal").addEventListener("click", function (e) { if (e.target === this) this.hidden = true; });
$("#manAddBtn").addEventListener("click", function () {
addManufacturer($("#manNewName").value).then(function (name) { if (name) { $("#manNewName").value = ""; renderManList(); renderManOptions($("#rManufacturer").value); } });
});
$("#addManBtn").addEventListener("click", function () {
addManufacturer($("#newManName").value).then(function (name) { if (name) { $("#newManName").value = ""; renderManOptions(name); } });
});
$("#reagentSearch").addEventListener("input", renderReagents);
$("#showInactive").addEventListener("change", renderReagents);

// ---------- 下拉联动 ----------
function refreshReagentOptions() {
var names = [];
activeReagents().forEach(function (r) { if (names.indexOf(r.name) < 0) names.push(r.name);});
var html = '<option value="">请选择试剂</option>' + names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + "</option>";}).join("");
["inReagent", "outReagent"].forEach(function (id) { var sel = $("#" + id); var cur = sel.value; sel.innerHTML = html; setSelectValue(sel, cur);});
refreshManufacturerOptions("in"); refreshManufacturerOptions("out");
}
function refreshManufacturerOptions(kind) {
var name = $("#" + kind + "Reagent").value;
var mans = [];
activeReagents().forEach(function (r) { if (r.name === name && mans.indexOf(r.manufacturer) < 0) mans.push(r.manufacturer);});
var sel = $("#" + kind + "Manufacturer"); var cur = sel.value;
sel.innerHTML = '<option value="">请选择厂家</option>' + mans.map(function (m) { return '<option value="' + esc(m) + '">' + esc(m) + "</option>";}).join("");
if (mans.length === 1) sel.selectedIndex = 1; else setSelectValue(sel, cur);
if (kind === "out") refreshBatchOptions();
}
function refreshBatchOptions() {
var name = $("#outReagent").value, man = $("#outManufacturer").value;
var batches = buildLedger().filter(function (r) { return r.reagent_name === name && r.manufacturer === man && r.balance > 0;})
.sort(function (a, b) { return a.expiry < b.expiry? -1: 1;}); // FEFO：效期近的排前面
var sel = $("#outBatch"); var cur = sel.value;
sel.innerHTML = batches.length? batches.map(function (r) {
var st = r.status.key === "expired"? "": r.status.key === "near"? "": "";
return '<option value="' + esc(r.batch + "|" + r.expiry) + '">' + esc(r.batch) + "（效期 " + esc(r.expiry) + " · 结存 " + fmtQty(r.balance) + "）" + st + "</option>";
}).join(""): '<option value="">该试剂暂无在库批次</option>';
if (cur) setSelectValue(sel, cur);
onBatchChange();
}
function onBatchChange() {
var v = $("#outBatch").value || "";
var parts = v.split("|");
$("#outExpiry").value = parts[1] || "";
var name = $("#outReagent").value, man = $("#outManufacturer").value;
var row = buildLedger().filter(function (r) { return r.reagent_name === name && r.manufacturer === man && r.batch === parts[0] && r.expiry === parts[1];})[0];
$("#outBalanceHint").textContent = row? "该批次当前结存 " + fmtQty(row.balance) + "，出库量不能超过结存。": "";
}
$("#inReagent").addEventListener("change", function () { refreshManufacturerOptions("in");});
$("#outReagent").addEventListener("change", function () { refreshManufacturerOptions("out");});
$("#outManufacturer").addEventListener("change", refreshBatchOptions);
$("#outBatch").addEventListener("change", onBatchChange);

// ---------- 入库 / 出库 ----------
function resetInForm() { $("#inDate").value = todayStr(); $("#inBatch").value = ""; $("#inExpiry").value = ""; $("#inQty").value = ""; $("#inRemark").value = "";}
function resetOutForm() { $("#outDate").value = todayStr(); $("#outQty").value = ""; $("#outRemark").value = ""; refreshBatchOptions();}
$("#inResetBtn").addEventListener("click", resetInForm);
$("#outResetBtn").addEventListener("click", resetOutForm);

$("#stockInForm").addEventListener("submit", function (e) {
e.preventDefault();
var body = { date: $("#inDate").value, reagent_name: $("#inReagent").value, manufacturer: $("#inManufacturer").value, batch: $("#inBatch").value.trim(), expiry: $("#inExpiry").value, qty: Number($("#inQty").value), remark: $("#inRemark").value.trim()};
if (!body.reagent_name ||!body.manufacturer ||!body.batch ||!(body.qty > 0)) { toast("请把试剂、厂家、批号和数量填完整", true); return;}
api("/sj_stock_in", { method: "POST", body: body}).then(function () { toast("入库已保存，台账已更新"); resetInForm(); return loadAll();}).catch(function (err) { toast(err.message, true);});
});
$("#stockOutForm").addEventListener("submit", function (e) {
e.preventDefault();
var parts = ($("#outBatch").value || "").split("|");
var body = { date: $("#outDate").value, reagent_name: $("#outReagent").value, manufacturer: $("#outManufacturer").value, batch: parts[0] || "", expiry: parts[1] || "", qty: Number($("#outQty").value), remark: $("#outRemark").value.trim()};
if (!body.reagent_name ||!body.manufacturer ||!body.batch ||!(body.qty > 0)) { toast("请把试剂、厂家、批号和数量填完整", true); return;}
var row = buildLedger().filter(function (r) { return r.reagent_name === body.reagent_name && r.manufacturer === body.manufacturer && r.batch === body.batch && r.expiry === body.expiry;})[0];
var balance = row? row.balance: 0;
if (body.qty > balance) { toast("出库量 " + fmtQty(body.qty) + " 超过该批次结存 " + fmtQty(balance) + "，已拦下", true); return;}
if (daysUntil(body.expiry) < 0 &&!confirm("该批次已过期，确认仍要出库吗？")) return;
api("/sj_stock_out", { method: "POST", body: body}).then(function () { toast("出库已保存，台账已更新"); resetOutForm(); return loadAll();}).catch(function (err) { toast(err.message, true);});
});

function filteredRecords(kind) {
var list = kind === "in"? state.stockIn: state.stockOut;
var from = $("#" + kind + "From").value, to = $("#" + kind + "To").value;
var name = ($("#" + kind + "NameFilter").value || "").trim().toLowerCase();
var batch = ($("#" + kind + "BatchFilter").value || "").trim().toLowerCase();
return list.filter(function (r) {
if (from && r.date < from) return false;
if (to && r.date > to) return false;
if (name && r.reagent_name.toLowerCase().indexOf(name) < 0) return false;
if (batch && r.batch.toLowerCase().indexOf(batch) < 0) return false;
return true;
});
}
function renderRecords(kind) {
var rows = filteredRecords(kind);
var tbody = $("#" + kind + "Rows");
tbody.innerHTML = rows.length? rows.map(function (r) {
return "<tr><td>" + esc(r.date) + "</td><td><strong>" + esc(r.reagent_name) + "</strong></td><td>" + esc(r.manufacturer) + "</td><td>" + esc(r.batch) + "</td><td>" + esc(r.expiry) + '</td><td class="num">' + fmtQty(r.qty) + "</td><td>" + esc(r.remark || "—") + '</td><td class="num"><button class="btn sm ghost danger" data-del="' + kind + "|" + r.id + '">删除</button></td></tr>';
}).join(""): '<tr><td colspan="8" class="empty">没有符合条件的记录。</td></tr>';
var total = rows.reduce(function (s, r) { return s + (Number(r.qty) || 0);}, 0);
$("#" + kind + "Foot").textContent = "共 " + rows.length + " 条 · 数量合计 " + fmtQty(total);
$$("[data-del]").forEach(function (b) { b.addEventListener("click", function () { deleteRecord(b.dataset.del);});});
}
function deleteRecord(spec) {
var parts = spec.split("|"); var kind = parts[0], id = parts[1];
if (!confirm("删除这条记录后，台账结存会重新计算。确认删除吗？")) return;
api("/sj_stock_" + kind + "?id=eq." + id, { method: "DELETE"}).then(function () { toast("已删除，台账已重新计算"); return loadAll();}).catch(function (e) { toast(e.message, true);});
}
["in", "out"].forEach(function (kind) {
["From", "To", "NameFilter", "BatchFilter"].forEach(function (f) { $("#" + kind + f).addEventListener("input", function () { renderRecords(kind);});});
$("#" + kind + "FilterReset").addEventListener("click", function () {
$("#" + kind + "From").value = ""; $("#" + kind + "To").value = ""; $("#" + kind + "NameFilter").value = ""; $("#" + kind + "BatchFilter").value = ""; renderRecords(kind);
});
$("#" + kind + "PrintBtn").addEventListener("click", function () { printRecords(kind);});
$("#" + kind + "ExportBtn").addEventListener("click", function () { exportRecords(kind);});
});

// ---------- 台账 ----------
function filteredLedger() {
var kw = ($("#ledgerSearch").value || "").trim().toLowerCase();
var st = $("#ledgerStatus").value;
var hideZero = $("#ledgerHideZero").checked;
return buildLedger().filter(function (r) {
if (hideZero && r.balance === 0) return false;
if (st && r.status.key!== st) return false;
if (kw && (r.reagent_name + " " + r.manufacturer + " " + r.batch).toLowerCase().indexOf(kw) < 0) return false;
return true;
});
}
function renderLedger() {
var rows = filteredLedger();
$("#ledgerRows").innerHTML = rows.length? rows.map(function (r, i) {
return "<tr><td><strong>" + esc(r.reagent_name) + "</strong></td><td>" + esc(r.spec || "—") + "</td><td>" + esc(r.manufacturer) + "</td><td>" + esc(r.batch) + "</td><td>" + esc(r.expiry) + '</td><td class="num">' + fmtQty(r.inQty) + '</td><td class="num">' + fmtQty(r.outQty) + '</td><td class="num"><strong>' + fmtQty(r.balance) + '</strong></td><td><span class="badge ' + r.status.cls + '">' + r.status.label + '</span></td><td class="num"><button class="btn sm ghost" data-led-in="' + i + '">入库</button> <button class="btn sm ghost" data-led-out="' + i + '">出库</button></td></tr>';
}).join(""): '<tr><td colspan="10" class="empty">没有符合条件的批次。</td></tr>';
var total = rows.reduce(function (s, r) { return s + r.balance;}, 0);
$("#ledgerFoot").textContent = "共 " + rows.length + " 个批次 · 结存合计 " + fmtQty(total) + " · 台账由出入库记录自动汇总，不用手工维护。";
$$("[data-led-in]").forEach(function (b) { b.addEventListener("click", function () { gotoIn(rows[Number(b.dataset.ledIn)]);});});
$$("[data-led-out]").forEach(function (b) { b.addEventListener("click", function () { gotoOut(rows[Number(b.dataset.ledOut)]);});});
}
["ledgerSearch", "ledgerStatus", "ledgerHideZero"].forEach(function (id) { $("#" + id).addEventListener("input", renderLedger); $("#" + id).addEventListener("change", renderLedger);});
$("#ledgerPrintBtn").addEventListener("click", printLedger);
$("#ledgerExportBtn").addEventListener("click", exportLedger);

// ---------- 打印与导出 ----------
function printTable(title, sub, headers, rowsHtml, footText) {
$("#printArea").innerHTML = "<h1>" + esc(title) + '</h1><div class="p-sub">' + esc(sub) + "</div><table><thead><tr>" + headers.map(function (h) { return "<th" + (h.num? ' class="num"': "") + ">" + esc(h.t) + "</th>";}).join("") + "</tr></thead><tbody>" + rowsHtml + '</tbody></table><div class="p-foot"><span>' + esc(footText) + "</span><span>打印日期：" + todayStr() + "</span></div>";
window.print();
}
function filterDesc(kind) {
var from = $("#" + kind + "From").value, to = $("#" + kind + "To").value, name = $("#" + kind + "NameFilter").value.trim(), batch = $("#" + kind + "BatchFilter").value.trim();
var parts = [];
if (from || to) parts.push("日期 " + (from || "…") + " 至 " + (to || "…"));
if (name) parts.push("试剂：" + name);
if (batch) parts.push("批号：" + batch);
return parts.length? parts.join(" · "): "全部记录";
}
function printRecords(kind) {
var rows = filteredRecords(kind);
var total = rows.reduce(function (s, r) { return s + (Number(r.qty) || 0);}, 0);
printTable(kind === "in"? "试剂入库记录": "试剂出库记录", filterDesc(kind),
[{ t: "日期"}, { t: "试剂名称"}, { t: "厂家"}, { t: "批号"}, { t: "有效期至"}, { t: kind === "in"? "入库数量": "出库数量", num: true}, { t: "备注"}],
rows.map(function (r) { return "<tr><td>" + esc(r.date) + "</td><td>" + esc(r.reagent_name) + "</td><td>" + esc(r.manufacturer) + "</td><td>" + esc(r.batch) + "</td><td>" + esc(r.expiry) + '</td><td class="num">' + fmtQty(r.qty) + "</td><td>" + esc(r.remark || "") + "</td></tr>";}).join(""),
"共 " + rows.length + " 条 · 数量合计 " + fmtQty(total));
}
function printLedger() {
var rows = filteredLedger();
var total = rows.reduce(function (s, r) { return s + r.balance;}, 0);
printTable("试剂库存台账", "按试剂＋厂家＋批号＋有效期汇总 · 结存＝累计入库－累计出库",
[{ t: "试剂名称"}, { t: "规格"}, { t: "厂家"}, { t: "批号"}, { t: "有效期至"}, { t: "累计入库", num: true}, { t: "累计出库", num: true}, { t: "结存", num: true}, { t: "效期状态"}],
rows.map(function (r) { return "<tr><td>" + esc(r.reagent_name) + "</td><td>" + esc(r.spec) + "</td><td>" + esc(r.manufacturer) + "</td><td>" + esc(r.batch) + "</td><td>" + esc(r.expiry) + '</td><td class="num">' + fmtQty(r.inQty) + '</td><td class="num">' + fmtQty(r.outQty) + '</td><td class="num">' + fmtQty(r.balance) + "</td><td>" + esc(r.status.label) + "</td></tr>";}).join(""),
"共 " + rows.length + " 个批次 · 结存合计 " + fmtQty(total));
}
function exportExcel(filename, headers, rows) {
var html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"></head><body><table border="1"><tr>' + headers.map(function (h) { return "<th>" + esc(h) + "</th>";}).join("") + "</tr>" + rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>";}).join("") + "</tr>";}).join("") + "</table></body></html>";
var blob = new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel"});
var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
setTimeout(function () { URL.revokeObjectURL(a.href);}, 2000);
toast("已导出 " + filename);
}
function exportRecords(kind) {
var rows = filteredRecords(kind);
exportExcel((kind === "in"? "入库记录-": "出库记录-") + todayStr() + ".xls", ["日期", "试剂名称", "厂家", "批号", "有效期至", kind === "in"? "入库数量": "出库数量", "备注"],
rows.map(function (r) { return [r.date, r.reagent_name, r.manufacturer, r.batch, r.expiry, fmtQty(r.qty), r.remark || ""];}));
}
function exportLedger() {
var rows = filteredLedger();
exportExcel("库存台账-" + todayStr() + ".xls", ["试剂名称", "规格", "厂家", "批号", "有效期至", "累计入库", "累计出库", "结存数量", "效期状态"],
rows.map(function (r) { return [r.reagent_name, r.spec, r.manufacturer, r.batch, r.expiry, fmtQty(r.inQty), fmtQty(r.outQty), fmtQty(r.balance), r.status.label];}));
}

// ---------- 初始化 ----------
function renderAll() { refreshReagentOptions(); renderDashboard(); renderReagents(); renderRecords("in"); renderRecords("out"); renderLedger();}
var d = new Date();
$("#todayLabel").textContent = d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日";
$("#inDate").value = todayStr(); $("#outDate").value = todayStr();
loadAll();
})();
