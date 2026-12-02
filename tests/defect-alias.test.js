const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function env() {
  const win = {};
  const ctx = vm.createContext({ window: win, localStorage: { getItem() { return null; }, setItem() {} },
    document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] }, console: { log() {}, warn() {} } });
  win.window = win;
  // capitalizeFirst อยู่ใน globals.js (โหลดก่อน helpers.js ในหน้าเว็บ)
  const g = fs.readFileSync(path.join(__dirname, '..', 'js', 'globals.js'), 'utf8');
  vm.runInContext(g.match(/function capitalizeFirst[\s\S]*?\n\}/)[0], ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'charts', 'helpers.js'), 'utf8'), ctx);
  return win;
}

test('ปอกไม่ตรงตำแหน่ง counts as insulation skinning length error, with its Setup part', () => {
  const win = env();
  const sep = win.separateSetupData({
    'ระยะปอกลวดไม่ได้ตามสเปค ( Insulation skinning length error)': 6233,
    'Setup - ระยะปอกลวดไม่ได้ตามสเปค ( insulation skinning length error )': 1791,
    'ปอกไม่ตรงตำแหน่ง': 375,
    'Setup - ปอกไม่ตรงตำแหน่ง': 225,
    'ลวดถลอก (Scratched)': 1331
  });
  assert.equal(sep.labels.length, 2, sep.labels.join(' | '));
  const i = sep.labels.indexOf('ระยะปอกลวดไม่ได้ตามสเปค ( insulation skinning length error )');
  assert.ok(i >= 0);
  assert.equal(sep.total[i], 6233 + 1791 + 375 + 225);
  assert.equal(sep.setup[i], 1791 + 225);
});

test('other names are unchanged', () => {
  const win = env();
  assert.equal(win.canonicalDefectName('ลวดถลอก (Scratched)'), 'ลวดถลอก (Scratched)');
  assert.deepEqual({ ...win.parseSetupType('Setup') }, { base: 'Setup', isSetup: true });
});
