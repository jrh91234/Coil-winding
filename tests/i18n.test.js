const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
const THAI = /[ก-ฺเ-๛]/;

function env(lang) {
  const win = {};
  const store = { CWM_LANG: lang };
  const localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
  const document = { readyState: 'complete', documentElement: {}, title: '', querySelectorAll: () => [], body: null };
  win.window = win;
  const ctx = vm.createContext({ window: win, localStorage, document, console });
  vm.runInContext(read('i18n-dict.js'), ctx);
  vm.runInContext('(function(window){' + read('i18n.js') + '})(window)', ctx);
  return win;
}

test('dictionary entries are [en, zh] with no Thai left', () => {
  const win = env('th');
  for (const [k, v] of Object.entries(Object.assign({}, win.I18N_DICT, win.I18N_GLOSSARY))) {
    assert.ok(Array.isArray(v) && v.length === 2, k);
    assert.ok(!THAI.test(v[0]) && !THAI.test(v[1]), k);
  }
});

test('Thai mode leaves text unchanged', () => {
  assert.equal(env('th').i18n.t('ยอดผลิต FG (ชิ้น)'), 'ยอดผลิต FG (ชิ้น)');
});

test('exact, phrase and spacing translation', () => {
  const en = env('en').i18n, zh = env('zh').i18n;
  assert.equal(en.t('ยอดผลิต FG (ชิ้น)'), 'FG output (pcs)');
  assert.equal(zh.t('ยอดผลิต FG (ชิ้น)'), 'FG 产量 (件)');
  assert.equal(en.t('  กำลังโหลด...  '), '  Loading...  ');
  assert.equal(en.t('รวม 15 ชิ้น'), 'Total 15 pcs');
  assert.equal(en.t('ยอดผลิตรวม'), 'Output Total');
  assert.equal(en.t('CWM-06'), 'CWM-06');
});

test('short words are not replaced inside other Thai words', () => {
  assert.equal(env('en').i18n.t('บังคับซ่อนเด็ดขาด'), 'บังคับซ่อนเด็ดขาด');
});

test('CSV export: translates cells, keeps BOM, quotes and separators', () => {
  const en = env('en').i18n;
  const src = '﻿"วันที่","กะ","หมายเหตุ"\r\n2026-12-01,เช้า,"เปลี่ยนม้วน, ""x"""\r\n2026-12-02,,ปกติ\r\n';
  assert.equal(en.csv(src), '﻿"Date","Shift","Remark"\r\n2026-12-01,Day,"Roll change, ""x"""\r\n2026-12-02,,Normal\r\n');
  assert.equal(env('th').i18n.csv(src), src);
});

test('tIn translates into a given language regardless of page language', () => {
  const th = env('th').i18n;
  assert.equal(th.t('งานขาเอียง'), 'งานขาเอียง');
  assert.equal(th.tIn('งานขาเอียง', 'en'), 'Tilted leg');
  assert.equal(th.tIn('งานขาเอียง', 'zh'), '引脚歪斜');
  assert.equal(th.tIn('งานขาเอียง', 'th'), 'งานขาเอียง');
});
