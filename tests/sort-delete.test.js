// Node: node --test tests/sort-delete.test.js
// Runs DELETE_SORTING / EDIT_SORTING / UPDATE_SORTING / GET_SORTING from scr/backend.gs against an in-memory sheet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'scr', 'backend.gs'), 'utf8');
const HEAD = ['Timestamp', 'Job_ID', 'Date', 'Product', 'Symptom', 'Qty', 'Remark', 'Recorder', 'Status', 'Closed_By', 'Closed_Date', 'FG_Qty', 'NG_Qty', 'Sorter', 'Job_Order', 'Found_At'];
const job = (id, status) => ['', id, '2026-12-19 11:19', 'CWM-06 : S1B29292-JR (20A)', 'Sym', '100 ชิ้น', '', 'Rec', status, '', '', '', '', '', 'MO-1', 'FG'];

function makeSheet(rows) {
  const width = () => Math.max(...rows.map(r => r.length));
  const cell = (r, c) => (rows[r] && rows[r][c] !== undefined ? rows[r][c] : '');
  const range = (r, c, nr = 1, nc = 1) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, k) => cell(r - 1 + i, c - 1 + k))),
    getValue: () => cell(r - 1, c - 1),
    setValue(v) { while (rows[r - 1].length < c) rows[r - 1].push(''); rows[r - 1][c - 1] = v; return this; },
    setNumberFormat() { return this; },
  });
  return { rows, getLastRow: () => rows.length, getLastColumn: width, getRange: range, getDataRange: () => range(1, 1, rows.length, width()), appendRow: r => rows.push(r) };
}

function setup(...jobs) {
  const sheets = { Sorting_Data: makeSheet([HEAD.slice(), ...jobs]), Logs: makeSheet([['Timestamp', 'Username', 'Role', 'Action', 'Details']]) };
  const context = vm.createContext({
    console, Logger: { log() {} },
    Utilities: { formatDate: () => '2026-12-23 15:00:00' },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) },
  });
  vm.runInContext(source, context);
  const post = data => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(data) } }).t);
  const list = () => JSON.parse(context.doGet({ parameter: { action: 'GET_SORTING' } }).t).data.map(j => j.jobId);
  const field = (row, name) => sheets.Sorting_Data.rows[row][sheets.Sorting_Data.rows[0].indexOf(name)];
  return { sheets, context, post, list, field };
}
const del = (jobId, role = 'Production') => ({ action: 'DELETE_SORTING', jobId, role, deletedBy: 'Tester', reason: 'ลงผิด' });

test('a Pending job is marked Deleted, kept in the sheet, logged, and no longer listed or counted', () => {
  const s = setup(job('J1', 'Pending'), job('J2', 'Pending'));
  assert.equal(s.post(del('J1')).status, 'success');
  assert.equal(s.sheets.Sorting_Data.rows.length, 3);
  assert.equal(s.field(1, 'Status'), 'Deleted');
  assert.equal(s.field(1, 'Deleted_By'), 'Tester');
  assert.equal(s.field(1, 'Delete_Reason'), 'ลงผิด');
  assert.equal(s.field(1, 'Qty'), '100 ชิ้น');
  assert.equal(s.field(2, 'Status'), 'Pending');
  assert.equal(s.sheets.Logs.rows.at(-1)[3], 'DELETE_SORTING');
  assert.deepEqual(s.list(), ['J2']);
  const agg = vm.runInContext('getSortingByJobOrder_()', s.context);
  assert.equal(agg['MO-1'].pendingPcs, 100);
  assert.equal(agg['MO-1'].pendingJobs, 1);
});

test('jobs already sent to QC cannot be deleted', () => {
  for (const status of ['Wait QC', 'Rejected', 'Completed']) {
    const s = setup(job('J1', status));
    assert.equal(s.post(del('J1')).status, 'error');
    assert.equal(s.field(1, 'Status'), status);
  }
});

test('QC role and unknown ids are refused', () => {
  const s = setup(job('J1', 'Pending'));
  assert.equal(s.post(del('J1', 'QC')).status, 'error');
  assert.equal(s.post(del('NOPE')).status, 'error');
  assert.equal(s.post(del('')).status, 'error');
  assert.equal(s.field(1, 'Status'), 'Pending');
});

test('a stale page cannot edit a deleted job or send it to QC', () => {
  const s = setup(job('J1', 'Pending'));
  s.post(del('J1'));
  assert.equal(s.post({ action: 'UPDATE_SORTING', jobId: 'J1', status: 'Wait QC', fgQty: '1 ชิ้น', closedBy: 'X' }).status, 'error');
  assert.equal(s.post({ action: 'EDIT_SORTING', jobId: 'J1', data: { qty: '5 ชิ้น' } }).status, 'error');
  assert.equal(s.field(1, 'Status'), 'Deleted');
  assert.equal(s.field(1, 'Qty'), '100 ชิ้น');
});
