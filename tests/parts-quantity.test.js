const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// รันบล็อก SAVE_PARTS_MASTER จริงจาก backend.gs กับชีตจำลอง
const src = fs.readFileSync(path.join(__dirname, '..', 'scr', 'backend.gs'), 'utf8');
const block = src.slice(src.indexOf('if (action === "SAVE_PARTS_MASTER")'), src.indexOf('if (action === "DELETE_PARTS_MASTER")'));

const HEAD = ['Part_ID', 'Part_Name', 'Category', 'Life_Shots', 'Unit_Cost', 'Supplier', 'Remark', 'Check_Interval_Shots'];
function env(masterIds, installIds, lockBusy) {
  const sheet = rows => ({
    rows,
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
    getLastColumn: () => rows[0].length,
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)),
      setValue: v => { rows[r - 1][c - 1] = v; },
    }),
    appendRow: r => rows.push(r),
  });
  const sheets = {
    Parts_Master: sheet([HEAD.slice(), ...masterIds.map(id => [id, 'x', '', 0, 0, '', '', 0])]),
    Parts_Installation: sheet([['Install_ID', 'Part_ID'], ...installIds.map(id => ['i', id])]),
  };
  const cache = {}, st = { held: false };
  const ctx = vm.createContext({
    ss: { getSheetByName: n => sheets[n] || null },
    SpreadsheetApp: { flush() {} }, logUserAction() {},
    ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() { if (lockBusy) throw new Error('busy'); st.held = true; }, releaseLock() { st.held = false; } }) },
  });
  const run = vm.runInContext('(function(action, data) {' + block + '})', ctx);
  return { rows: sheets.Parts_Master.rows, st, save: d => JSON.parse(run('SAVE_PARTS_MASTER', Object.assign({ mode: 'new' }, d))) };
}
const part = { Part_Name: 'Stripper cutter', Category: 'Cutting', Life_Shots: '150000', Unit_Cost: '12.5', Supplier: 'YHM', Remark: 'r', Check_Interval_Shots: '5000' };

test('quantity N adds N identical rows with consecutive IDs', () => {
  const e = env(['SC-00T1', 'SC-001', 'SC-009'], ['SC-010']);
  const r = e.save({ part, quantity: 3 });
  assert.deepEqual(r.partIds, ['SC-011', 'SC-012', 'SC-013']);
  assert.equal(e.rows.length, 7);
  for (const row of e.rows.slice(-3)) assert.deepEqual([...row.slice(1)], ['Stripper cutter', 'Cutting', 150000, 12.5, 'YHM', 'r', 5000]);
  assert.equal(e.st.held, false);
});

test('no quantity (old page) still adds one', () => {
  const e = env([], []);
  assert.equal(e.save({ part }).partId, 'SC-001');
  assert.equal(e.rows.length, 2);
});

test('invalid quantity writes nothing', () => {
  const e = env([], []);
  for (const quantity of [0, -1, 1.5, 51, 'abc']) assert.equal(e.save({ part, quantity }).status, 'error');
  assert.equal(e.rows.length, 1);
});

test('same requestId is not added twice; busy lock writes nothing', () => {
  const e = env([], []);
  const a = e.save({ part, quantity: 2, requestId: 'q1' });
  assert.deepEqual(e.save({ part, quantity: 2, requestId: 'q1' }), a);
  assert.equal(e.rows.length, 3);
  const b = env([], [], true);
  assert.equal(b.save({ part, quantity: 2 }).code, 'BUSY');
  assert.equal(b.rows.length, 1);
});

test('name with regex characters works', () => {
  assert.deepEqual(env(['B(-004'], []).save({ part: { Part_Name: 'Bearing (6204)' }, quantity: 2 }).partIds, ['B(-005', 'B(-006']);
});

test('custom prefix sets the ID and continues its own numbering', () => {
  const e = env(['SD-004', 'SC-048'], ['SDR-002']);
  const p = { Part_Name: 'Retractable Spindle 25/32 A' };
  assert.deepEqual(e.save({ part: p, prefix: 'sdr', quantity: 2 }).partIds, ['SDR-003', 'SDR-004']);
  assert.equal(e.save({ part: p, prefix: 'SD' }).partId, 'SD-005');
  assert.equal(e.save({ part: p, prefix: 'S-D' }).status, 'error');
  assert.equal(e.rows.length, 6);
});

test('suggested prefix: agreed codes, existing name first, else initials', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'js', 'parts.js'), 'utf8');
  const code = js.slice(js.indexOf('const PART_PREFIX_RULES'), js.indexOf('let partPrefixTouched'));
  const ctx = vm.createContext({ window: {}, partsCache: [{ Part_ID: 'SC-046', Part_Name: 'Stopper cutter' }, { Part_ID: 'SC-001', Part_Name: 'Stripper Cutter' }] });
  vm.runInContext(code, ctx);
  for (const [name, want] of [
    ['Body fixed tool PF250 Type / K05', 'BF'], ['Cutter PF-250 25/32A Type/K03', 'CT'],
    ['Bending tool for front leg PF250 Type / K04', 'BT'], ['Spindle 25-32A.', 'SD'],
    ['Retractable Spindle 25/32 A', 'SDR'], ['Spindle 16A. Retractable', 'SDR'],
    ['stripper cutter', 'SC'], ['Stopper cutter', 'SC'], ['Guide Roller', 'GR'], ['ตัวดันขาสั้น', ''],
  ]) assert.equal(ctx.window.suggestPartPrefix(name), want, name);
});
