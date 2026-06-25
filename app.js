/* ============================================================
   帳簿アプリ — 収入の部 / 支出の部 + サブ帳簿（経費の部・景品の部 等）
   データはこの端末の localStorage にのみ保存される
   ============================================================ */

const APP_VERSION = 'ver.1.2.0';

const LS_LEDGERS = 'cb_ledgers';
const LS_CURRENT = 'cb_current';
const LS_VIEW    = 'cb_view';

let ledgers = [];
let currentId = null;
let currentView = 'list';   // 'list' | 'detail'
let _idc = 0;

function uid(prefix){
  return prefix + '_' + Date.now().toString(36) + '_' + (_idc++);
}

/* ── persistence ── */
function loadAll(){
  try{ ledgers = JSON.parse(localStorage.getItem(LS_LEDGERS) || '[]'); }catch(e){ ledgers = []; }
  if(!Array.isArray(ledgers)) ledgers = [];
  currentId = localStorage.getItem(LS_CURRENT) || (ledgers[0] && ledgers[0].id) || null;
  currentView = localStorage.getItem(LS_VIEW) || 'list';
}
function saveAll(){
  localStorage.setItem(LS_LEDGERS, JSON.stringify(ledgers));
  if(currentId) localStorage.setItem(LS_CURRENT, currentId);
  localStorage.setItem(LS_VIEW, currentView);
}
function getCurrentLedger(){
  return ledgers.find(l => l.id === currentId) || null;
}

/* ── model factories ── */
function newRow(){
  return { id: uid('r'), name:'', detail:'', unitPrice:'', qty:1, confirmed:false, linkSubledgerId:null };
}
function createLedger(name){
  const l = {
    id: uid('l'), name: name || '新しい帳簿',
    createdAt: Date.now(), updatedAt: Date.now(),
    income: [], expense: [], subledgers: []
  };
  ledgers.push(l);
  currentId = l.id;
  saveAll();
  return l;
}

/* ── calculations ── */
function num(v){ const n = parseFloat(v); return isNaN(n) ? 0 : n; }

function calcSubledgerTotal(sub){
  return sub.rows.reduce((sum, r) => sum + num(r.unitPrice) * num(r.qty), 0);
}
function calcSubtotal(row, ledger){
  if(row.linkSubledgerId){
    const sub = ledger.subledgers.find(s => s.id === row.linkSubledgerId);
    return sub ? calcSubledgerTotal(sub) : 0;
  }
  return num(row.unitPrice) * num(row.qty);
}
function calcTableTotal(rows, ledger){
  return rows.reduce((sum, r) => sum + calcSubtotal(r, ledger), 0);
}
function formatYen(n){
  const r = Math.round(n || 0);
  return (r < 0 ? '-¥' : '¥') + Math.abs(r).toLocaleString('ja-JP');
}
function esc(s){
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* ── focus preservation across full re-renders ── */
function withFocusPreserved(fn){
  const ae = document.activeElement;
  let sel = null, selStart = null, selEnd = null;
  if(ae && ae.dataset && ae.dataset.rowid){
    sel = `[data-table="${ae.dataset.table||''}"][data-subid="${ae.dataset.subid||''}"][data-rowid="${ae.dataset.rowid}"][data-field="${ae.dataset.field}"]`;
    if(typeof ae.selectionStart === 'number'){ selStart = ae.selectionStart; selEnd = ae.selectionEnd; }
  }
  fn();
  if(sel){
    const el = document.querySelector(sel);
    if(el){
      el.focus();
      if(selStart != null && el.setSelectionRange){
        try{ el.setSelectionRange(selStart, selEnd); }catch(e){}
      }
    }
  }
}

/* ── generic modal (replaces native prompt/confirm/alert) ── */
let _modalResolve = null;   // 現在開いているモーダルのresolver
let _modalIsInput = false;
let _modalWired = false;

function wireModalOnce(){
  if(_modalWired) return;
  _modalWired = true;
  const okBtn = document.getElementById('modal-ok');
  const cancelBtn = document.getElementById('modal-cancel');
  const inputEl = document.getElementById('modal-input');
  const overlay = document.getElementById('modal-overlay');
  okBtn.addEventListener('click', () => settleModal(_modalIsInput ? inputEl.value : true));
  cancelBtn.addEventListener('click', () => settleModal(_modalIsInput ? null : false));
  inputEl.addEventListener('keydown', e => {
    if(e.key === 'Enter'){ e.preventDefault(); settleModal(_modalIsInput ? inputEl.value : true); }
    else if(e.key === 'Escape'){ settleModal(_modalIsInput ? null : false); }
  });
  // 背景タップでキャンセル（シート部分のタップは無視）
  overlay.addEventListener('click', e => { if(e.target === overlay) settleModal(_modalIsInput ? null : false); });
}
function settleModal(result){
  if(!_modalResolve) return;          // 既に閉じている＝多重発火を無視
  const resolve = _modalResolve;
  _modalResolve = null;
  document.getElementById('modal-overlay').classList.remove('open');
  resolve(result);
}
function showModal({ title, message, input, defaultValue, okText, cancelText, danger, hideCancel }){
  wireModalOnce();
  // 既存のモーダルが開いていればキャンセル扱いで閉じてから開き直す
  if(_modalResolve) settleModal(_modalIsInput ? null : false);
  return new Promise(resolve => {
    _modalResolve = resolve;
    _modalIsInput = !!input;
    const overlay = document.getElementById('modal-overlay');
    document.getElementById('modal-title').textContent = title || '';
    const msgRow = document.getElementById('modal-message-row');
    msgRow.style.display = message ? 'block' : 'none';
    document.getElementById('modal-message').textContent = message || '';
    const inputRow = document.getElementById('modal-input-row');
    const inputEl = document.getElementById('modal-input');
    inputRow.style.display = input ? 'block' : 'none';
    inputEl.value = defaultValue || '';
    const okBtn = document.getElementById('modal-ok');
    const cancelBtn = document.getElementById('modal-cancel');
    okBtn.textContent = okText || 'OK';
    cancelBtn.textContent = cancelText || 'キャンセル';
    cancelBtn.style.display = hideCancel ? 'none' : '';
    okBtn.classList.toggle('danger', !!danger);
    overlay.classList.add('open');
    if(input) setTimeout(() => { inputEl.focus(); inputEl.select(); }, 30);
  });
}
function askText(title, defaultValue){
  return showModal({ title, input: true, defaultValue });
}
function askConfirm(title, message, danger){
  return showModal({ title, message, danger, okText: danger ? '削除する' : 'OK' });
}
function showAlert(title, message){
  return showModal({ title, message, hideCancel: true });
}

/* ── view navigation ── */
function showList(){
  currentView = 'list';
  saveAll();
  renderView();
}
function openLedger(id){
  currentId = id;
  currentView = 'detail';
  saveAll();
  renderView();
}
function renderView(){
  const listScreen = document.getElementById('screen-list');
  const detailScreen = document.getElementById('screen-detail');
  if(currentView === 'detail' && getCurrentLedger()){
    listScreen.classList.remove('active');
    detailScreen.classList.add('active');
    render();
  } else {
    currentView = 'list';
    detailScreen.classList.remove('active');
    listScreen.classList.add('active');
    renderList();
  }
  window.scrollTo(0, 0);
}

/* ── ledger management ── */
function formatDate(ts){
  if(!ts) return '';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth()+1)}/${p(d.getDate())}`;
}
function renderList(){
  const wrap = document.getElementById('ledger-cards');
  if(ledgers.length === 0){
    wrap.innerHTML = '<div class="list-empty">帳簿がありません。<br>「新しい帳簿を作成」から始めましょう。</div>';
    return;
  }
  const sorted = [...ledgers].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  wrap.innerHTML = sorted.map(l => {
    const income = calcTableTotal(l.income, l);
    const expense = calcTableTotal(l.expense, l);
    const balance = income - expense;
    return `
    <div class="ledger-card" onclick="openLedger('${l.id}')">
      <div class="ledger-card-body">
        <div class="ledger-card-name">${esc(l.name)}</div>
        <div class="ledger-card-stats">
          <span class="lc-stat lc-income">収入 <b>${formatYen(income)}</b></span>
          <span class="lc-stat lc-expense">支出 <b>${formatYen(expense)}</b></span>
          <span class="lc-stat lc-balance">残金 <b class="${balance<0?'negative':''}">${formatYen(balance)}</b></span>
        </div>
        <div class="ledger-card-meta">更新: ${formatDate(l.updatedAt)}</div>
      </div>
      <div class="ledger-card-ops">
        <button class="icon-btn" title="名前を変更" onclick="event.stopPropagation();renameLedger('${l.id}')"><i class="ti ti-edit"></i></button>
        <button class="icon-btn" title="削除" onclick="event.stopPropagation();deleteLedger('${l.id}')"><i class="ti ti-trash"></i></button>
      </div>
      <i class="ti ti-chevron-right ledger-card-arrow"></i>
    </div>`;
  }).join('');
}
async function newLedger(){
  const name = await askText('新しい帳簿の名前を入力してください', '新しい帳簿');
  if(name === null) return;
  const l = createLedger(name.trim() || '新しい帳簿');
  openLedger(l.id);   // 作成したらそのまま開く
}
async function renameLedger(id){
  const l = id ? ledgers.find(x => x.id === id) : getCurrentLedger();
  if(!l) return;
  const name = await askText('帳簿名を変更', l.name);
  if(name === null) return;
  l.name = name.trim() || l.name;
  l.updatedAt = Date.now();
  saveAll();
  renderView();
}
async function deleteLedger(id){
  const l = id ? ledgers.find(x => x.id === id) : getCurrentLedger();
  if(!l) return;
  const ok = await askConfirm('帳簿を削除', `帳簿「${l.name}」を削除します。元に戻せません。よろしいですか？`, true);
  if(!ok) return;
  const wasCurrent = (l.id === currentId);
  ledgers = ledgers.filter(x => x.id !== l.id);
  if(wasCurrent) currentId = ledgers[0] ? ledgers[0].id : null;
  // 帳簿を消したら一覧へ戻す（残り0でも一覧に空状態を表示）
  currentView = 'list';
  saveAll();
  renderView();
}

/* ── row management ── */
function getRowsArray(tableType, subledgerId, ledger){
  if(tableType === 'income') return ledger.income;
  if(tableType === 'expense') return ledger.expense;
  if(tableType === 'sub'){
    const sub = ledger.subledgers.find(s => s.id === subledgerId);
    return sub ? sub.rows : null;
  }
  return null;
}
function addRow(tableType, subledgerId){
  const l = getCurrentLedger();
  const rows = getRowsArray(tableType, subledgerId, l);
  if(!rows) return;
  rows.push(newRow());
  l.updatedAt = Date.now();
  saveAll();
  render();
}
async function addExpenseRowWithSubledger(){
  const l = getCurrentLedger();
  const defaultName = await askText('サブ帳簿の名前を入力してください（例: 経費の部）', 'サブ帳簿');
  if(defaultName === null) return;
  const subName = defaultName.trim() || 'サブ帳簿';
  const sub = { id: uid('s'), name: subName, rows: [newRow()] };
  l.subledgers.push(sub);
  const row = newRow();
  row.name = subName;
  row.detail = `${subName}を参照`;
  row.linkSubledgerId = sub.id;
  l.expense.push(row);
  l.updatedAt = Date.now();
  saveAll();
  render();
}
async function deleteRow(tableType, subledgerId, rowId){
  const l = getCurrentLedger();
  if(tableType === 'sub'){
    const sub = l.subledgers.find(s => s.id === subledgerId);
    if(!sub) return;
    sub.rows = sub.rows.filter(r => r.id !== rowId);
  } else {
    const rows = tableType === 'income' ? l.income : l.expense;
    const row = rows.find(r => r.id === rowId);
    if(!row) return;
    if(row.linkSubledgerId){
      const sub = l.subledgers.find(s => s.id === row.linkSubledgerId);
      const ok = await askConfirm('行を削除', `この行を削除すると、リンクされたサブ帳簿「${sub ? sub.name : ''}」も削除されます。よろしいですか？`, true);
      if(!ok) return;
      l.subledgers = l.subledgers.filter(s => s.id !== row.linkSubledgerId);
    }
    const idx = rows.indexOf(row);
    if(idx > -1) rows.splice(idx, 1);
  }
  l.updatedAt = Date.now();
  saveAll();
  render();
}
function onCellInput(el){
  const { table, subid, rowid, field } = el.dataset;
  const l = getCurrentLedger();
  const rows = getRowsArray(table, subid, l);
  if(!rows) return;
  const row = rows.find(r => r.id === rowid);
  if(!row) return;
  if(field === 'confirmed') row.confirmed = el.checked;
  else row[field] = el.value;
  l.updatedAt = Date.now();
  saveAll();
  withFocusPreserved(render);
}

/* ── subledger management ── */
function renameSubledger(id, value){
  const l = getCurrentLedger();
  const sub = l.subledgers.find(s => s.id === id);
  if(!sub) return;
  sub.name = value.trim() || sub.name;
  l.updatedAt = Date.now();
  saveAll();
  render();
}
async function deleteSubledger(id){
  const l = getCurrentLedger();
  const sub = l.subledgers.find(s => s.id === id);
  if(!sub) return;
  const ok = await askConfirm('サブ帳簿を削除', `サブ帳簿「${sub.name}」を削除します。リンクしている支出行は通常入力に戻ります。よろしいですか？`, true);
  if(!ok) return;
  l.expense.forEach(r => { if(r.linkSubledgerId === id) r.linkSubledgerId = null; });
  l.subledgers = l.subledgers.filter(s => s.id !== id);
  l.updatedAt = Date.now();
  saveAll();
  render();
}

/* ── rendering ── */
function renderTable(containerId, rows, ledger, tableType, subledgerId, numberBase){
  const el = document.getElementById(containerId);
  if(!el) return;
  const total = calcTableTotal(rows, ledger);

  let html = `<thead><tr>
    <th class="col-no">番号</th><th class="col-name">名前</th><th class="col-detail">詳細</th>
    <th class="col-num">単価</th><th class="col-num">個数</th><th class="col-num">小計</th>
    <th class="col-ratio">割合</th><th class="col-check">確定</th><th class="col-op"></th>
  </tr></thead><tbody>`;

  rows.forEach((row, idx) => {
    const no = numberBase + idx + 1;
    const subtotal = calcSubtotal(row, ledger);
    const ratioStr = total ? ((subtotal / total * 100).toFixed(1) + '%') : '—';
    const ds = `data-table="${tableType}" data-subid="${subledgerId||''}" data-rowid="${row.id}"`;

    let priceCell, qtyCell;
    if(row.linkSubledgerId){
      const sub = ledger.subledgers.find(s => s.id === row.linkSubledgerId);
      priceCell = `<td class="col-num link-note" colspan="2"><a href="#sub-${row.linkSubledgerId}" class="link-jump">🔗${esc(sub ? sub.name : 'サブ帳簿')}の合計</a></td>`;
      qtyCell = '';
    } else {
      priceCell = `<td class="col-num"><input type="number" inputmode="decimal" ${ds} data-field="unitPrice" value="${esc(row.unitPrice)}" oninput="onCellInput(this)"></td>`;
      qtyCell = `<td class="col-num"><input type="number" inputmode="decimal" ${ds} data-field="qty" value="${esc(row.qty)}" oninput="onCellInput(this)"></td>`;
    }

    html += `<tr>
      <td class="col-no">${no}</td>
      <td class="col-name"><input type="text" ${ds} data-field="name" value="${esc(row.name)}" oninput="onCellInput(this)" placeholder="名前"></td>
      <td class="col-detail"><input type="text" ${ds} data-field="detail" value="${esc(row.detail)}" oninput="onCellInput(this)" placeholder="詳細"></td>
      ${priceCell}${qtyCell}
      <td class="col-num subtotal${subtotal<0?' negative':''}">${formatYen(subtotal)}</td>
      <td class="col-ratio">${ratioStr}</td>
      <td class="col-check"><input type="checkbox" ${ds} data-field="confirmed" ${row.confirmed?'checked':''} onchange="onCellInput(this)"></td>
      <td class="col-op"><button class="icon-btn-sm" title="削除" onclick="deleteRow('${tableType}','${subledgerId||''}','${row.id}')"><i class="ti ti-trash"></i></button></td>
    </tr>`;
  });

  html += `</tbody><tfoot><tr class="total-row">
    <td colspan="5">合計</td>
    <td class="col-num">${formatYen(total)}</td>
    <td colspan="3"></td>
  </tr></tfoot>`;

  el.innerHTML = html;
}

function renderSubledgers(ledger){
  const container = document.getElementById('section-subledgers');
  if(ledger.subledgers.length === 0){ container.innerHTML = ''; return; }
  container.innerHTML = ledger.subledgers.map(sub => {
    const linkedRow = ledger.expense.find(r => r.linkSubledgerId === sub.id);
    return `
    <div class="subledger-card" id="sub-${sub.id}">
      <div class="subledger-header">
        <i class="ti ti-folder"></i>
        <input type="text" class="subledger-name-input" value="${esc(sub.name)}" onchange="renameSubledger('${sub.id}', this.value)">
        ${linkedRow ? `<span class="subledger-link-badge">支出「${esc(linkedRow.name||'無題')}」にリンク中</span>` : '<span class="subledger-link-badge">未リンク</span>'}
        <button class="icon-btn-sm" title="サブ帳簿を削除" onclick="deleteSubledger('${sub.id}')"><i class="ti ti-trash"></i></button>
      </div>
      <div class="table-wrap"><table class="data-table sub" id="table-sub-${sub.id}"></table></div>
      <button class="btn-add-row" onclick="addRow('sub','${sub.id}')"><i class="ti ti-plus"></i>行を追加</button>
    </div>`;
  }).join('');
  ledger.subledgers.forEach((sub, i) => {
    renderTable(`table-sub-${sub.id}`, sub.rows, ledger, 'sub', sub.id, (i + 2) * 100);
  });
}

function render(){
  const l = getCurrentLedger();
  if(!l) return;
  document.getElementById('detail-title').textContent = l.name;
  const incomeTotal = calcTableTotal(l.income, l);
  const expenseTotal = calcTableTotal(l.expense, l);
  const balance = incomeTotal - expenseTotal;

  document.getElementById('sum-income').textContent = formatYen(incomeTotal);
  document.getElementById('sum-expense').textContent = formatYen(expenseTotal);
  const balEl = document.getElementById('sum-balance');
  balEl.textContent = formatYen(balance);
  balEl.classList.toggle('negative', balance < 0);

  renderTable('table-income', l.income, l, 'income', null, 0);
  renderTable('table-expense', l.expense, l, 'expense', null, 100);
  renderSubledgers(l);
}

/* ── export: section builder shared by CSV / XLSX ── */
function buildSection(title, rows, ledger, numberBase){
  const total = calcTableTotal(rows, ledger);
  const header = ['番号', '名前', '詳細', '単価', '個数', '小計', '割合', '確定'];
  const body = rows.map((row, idx) => {
    const subtotal = calcSubtotal(row, ledger);
    const ratio = total ? (subtotal / total * 100) : 0;
    let detail = row.detail || '';
    let unitPrice = row.unitPrice, qty = row.qty;
    if(row.linkSubledgerId){
      const sub = ledger.subledgers.find(s => s.id === row.linkSubledgerId);
      if(!detail) detail = `${sub ? sub.name : ''}を参照`;
      unitPrice = ''; qty = '';
    }
    return [numberBase + idx + 1, row.name || '', detail, unitPrice, qty, Math.round(subtotal), ratio.toFixed(1) + '%', row.confirmed ? '〇' : ''];
  });
  const totalRow = ['合計', '', '', '', '', Math.round(total), '', ''];
  return { title, header, body, totalRow, total };
}
function sanitizeSheetName(name){
  const cleaned = String(name || 'sheet').replace(/[\\\/\?\*\[\]:]/g, '_').trim();
  return (cleaned || 'sheet').slice(0, 31);
}

/* ── CSV export ── */
function csvCell(v){
  let s = String(v ?? '');
  if(/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function toCSV(rows){
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function downloadBlob(filename, content, mime){
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
function exportCSV(){
  const l = getCurrentLedger();
  if(!l) return;
  const incomeSec = buildSection('収入の部', l.income, l, 0);
  const expenseSec = buildSection('支出の部', l.expense, l, 100);
  const subSecs = l.subledgers.map((sub, i) => buildSection(sub.name, sub.rows, l, (i + 2) * 100));
  const balance = incomeSec.total - expenseSec.total;

  const rows = [[l.name], []];
  [incomeSec, expenseSec, ...subSecs].forEach(sec => {
    rows.push([sec.title]);
    rows.push(sec.header);
    sec.body.forEach(r => rows.push(r));
    rows.push(sec.totalRow);
    rows.push([]);
  });
  rows.push(['残金', '', '', '', '', Math.round(balance)]);

  downloadBlob(`${l.name}.csv`, '﻿' + toCSV(rows), 'text/csv;charset=utf-8;');
}

/* ── XLSX export ── */
async function exportXLSX(){
  if(typeof XLSX === 'undefined'){
    await showAlert('Excel出力に失敗しました', 'インターネット接続が必要です（ライブラリの読み込みに失敗しました）。CSV出力をお試しください。');
    return;
  }
  const l = getCurrentLedger();
  if(!l) return;
  const incomeSec = buildSection('収入の部', l.income, l, 0);
  const expenseSec = buildSection('支出の部', l.expense, l, 100);
  const balance = incomeSec.total - expenseSec.total;

  const mainAOA = [
    [l.name], [],
    [incomeSec.title], incomeSec.header, ...incomeSec.body, incomeSec.totalRow, [],
    [expenseSec.title], expenseSec.header, ...expenseSec.body, expenseSec.totalRow, [],
    ['残金', '', '', '', '', Math.round(balance)]
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mainAOA), '本表');

  const usedNames = new Set(['本表']);
  l.subledgers.forEach((sub, i) => {
    const sec = buildSection(sub.name, sub.rows, l, (i + 2) * 100);
    const aoa = [[sec.title], sec.header, ...sec.body, sec.totalRow];
    let name = sanitizeSheetName(sub.name || `サブ帳簿${i+1}`);
    let n = 2;
    while(usedNames.has(name)){ name = sanitizeSheetName(name).slice(0, 28) + n; n++; }
    usedNames.add(name);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  });

  XLSX.writeFile(wb, `${l.name}.xlsx`);
}

/* ── full backup (all ledgers) ── */
function dateStr(){
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}`;
}
function exportBackup(){
  const data = { ledgers, currentId, exportedAt: Date.now() };
  downloadBlob(`chobo_backup_${dateStr()}.json`, JSON.stringify(data, null, 2), 'application/json');
}
function importBackup(fileInput){
  const file = fileInput.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = async e => {
    try{
      const data = JSON.parse(e.target.result);
      if(!Array.isArray(data.ledgers)) throw new Error('invalid format');
      const ok = await askConfirm('バックアップ読込', '現在のすべての帳簿データを、読み込んだバックアップの内容に置き換えます。よろしいですか？', true);
      if(!ok) return;
      ledgers = data.ledgers;
      currentId = data.currentId || (ledgers[0] && ledgers[0].id) || null;
      currentView = 'list';   // 読み込み後は一覧を表示
      saveAll();
      renderView();
      await showAlert('読み込み完了', 'バックアップを読み込みました。');
    }catch(err){
      await showAlert('読み込み失敗', 'ファイルが正しい帳簿バックアップ（.json）か確認してください。');
    }
  };
  reader.readAsText(file);
  fileInput.value = '';
}

/* ── init ── */
function init(){
  loadAll();
  document.getElementById('header-ver').textContent = APP_VERSION;
  // 起動時は一覧を表示（帳簿が無ければ空状態の一覧）
  if(!getCurrentLedger()) currentId = ledgers[0] ? ledgers[0].id : null;
  renderView();
}
window.addEventListener('DOMContentLoaded', init);
