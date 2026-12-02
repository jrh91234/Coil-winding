// ==========================================
// 🌐 เปลี่ยนภาษาหน้าเว็บ: ไทย / English / 中文
// ==========================================
// หน้าเว็บเขียนเป็นภาษาไทย ไฟล์นี้แปลตอนแสดงผลโดยไม่ต้องแก้โค้ดส่วนอื่น:
//   - ข้อความ + placeholder/title ใน DOM (MutationObserver แปลส่วนที่ JS สร้างทีหลังด้วย)
//   - ตัวหนังสือบน canvas (กราฟ Chart.js) ผ่าน fillText/measureText
//   - alert / confirm / prompt
//   - ไฟล์ที่ส่งออก: CSV (Blob text/csv) และหน้าพิมพ์/PDF ที่เปิดด้วย window.open + document.write
// แปลจาก I18N_DICT (ทั้งประโยค) ก่อน ถ้าไม่ตรงจะแทนทีละวลี/คำ (I18N_DICT + I18N_GLOSSARY)
// ข้อมูลที่ผู้ใช้พิมพ์ (input/textarea) ไม่ถูกแปล · ใส่ data-no-i18n หรือ translate="no" เพื่อยกเว้นส่วนใดก็ได้
(function() {
    const LANGS = { th: 'ไทย', en: 'English', zh: '中文' };
    const STORE_KEY = 'CWM_LANG';
    const THAI = /[ก-ฺเ-๛]/; // ไม่รวม ฿ (U+0E3F)
    const THAI_G = /[ก-ฺเ-๛]/g;
    const ATTRS = ['placeholder', 'title', 'aria-label'];
    const SKIP_ATTR_SEL = 'script,style,[data-no-i18n],[translate="no"],[contenteditable="true"]';
    const SKIP_SEL = SKIP_ATTR_SEL + ',textarea'; // ข้อความใน textarea = ที่ผู้ใช้พิมพ์ (แต่ placeholder แปลได้)

    let lang = 'th';
    try { lang = localStorage.getItem(STORE_KEY) || 'th'; } catch (e) {}
    if (!LANGS[lang]) lang = 'th';

    const dict = () => window.I18N_DICT || {};
    const cache = { en: new Map(), zh: new Map() };
    let longRe = null, shortRe = null, phraseMap = null;

    // regex รวมทุกวลี (ยาวก่อน) ใช้แทนทีละส่วนเมื่อไม่ตรงทั้งประโยค
    //   longRe  = วลี ≥ 4 ตัวอักษรไทย แทนได้ทุกที่
    //   shortRe = คำสั้น 2-3 ตัวอักษรไทย แทนเฉพาะเมื่อยืนเดี่ยว (ไม่ติดตัวอักษรไทยที่ยังไม่ได้แปล) — กันการหั่นกลางคำ
    function buildPhrases() {
        phraseMap = Object.assign({}, window.I18N_GLOSSARY || {}, dict());
        const thaiLen = k => (k.match(THAI_G) || []).length;
        const toRe = list => list.length ? new RegExp(list.sort((a, b) => b.length - a.length)
            .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null;
        const keys = Object.keys(phraseMap);
        longRe = toRe(keys.filter(k => thaiLen(k) >= 4));
        shortRe = toRe(keys.filter(k => { const n = thaiLen(k); return n >= 2 && n < 4; }));
    }

    function translatePhrases(text, li) {
        if (!phraseMap) buildPhrases();
        const A = '\u0001', B = '\u0002';
        const wrap = m => A + phraseMap[m][li] + B;
        let out = longRe ? text.replace(longRe, wrap) : text;
        if (shortRe) out = out.replace(shortRe, (m, offset, whole) => {
            const before = whole[offset - 1], after = whole[offset + m.length];
            if ((before && THAI.test(before)) || (after && THAI.test(after))) return m;
            return wrap(m);
        });
        if (li === 0) {
            // ภาษาไทยไม่เว้นวรรค — เติมช่องว่างรอบคำอังกฤษที่แทนเข้าไป
            out = out.replace(/\u0002\u0001/g, ' ')
                     .replace(/([^\s(\[\/\-\u0001])\u0001/g, '$1 ')
                     .replace(/\u0002([^\s)\]\/\-.,:;!?%\u0002])/g, ' $1');
        }
        return out.replace(/[\u0001\u0002]/g, '');
    }

    // แปลเป็นภาษาที่ระบุ (ค่าเริ่มต้น = ภาษาหน้าเว็บ) — PowerPoint ใช้แปลตามภาษาของสไลด์
    function tr(str, toLang) {
        const target = toLang || lang;
        if (target === 'th' || !cache[target] || typeof str !== 'string' || !THAI.test(str)) return str;
        const c = cache[target];
        const hit = c.get(str);
        if (hit !== undefined) return hit;
        const li = target === 'en' ? 0 : 1;
        const m = str.match(/^(\s*)([\s\S]*?)(\s*)$/);
        const core = m[2].replace(/\s+/g, ' ');
        const exact = dict()[core];
        const out = m[1] + (exact ? exact[li] : translatePhrases(core, li)) + m[3];
        if (c.size > 20000) c.clear();
        c.set(str, out);
        return out;
    }

    // ---------- DOM ----------
    const origText = new WeakMap(), setText = new WeakMap();
    const origAttr = new WeakMap();

    function skipped(el, sel) {
        return !el || (el.closest && el.closest(sel || SKIP_SEL));
    }

    function doText(node) {
        const parent = node.parentElement;
        if (parent ? skipped(parent) : !node.parentNode) return; // ไม่มี parent element = อยู่บนสุดของ fragment (แปลได้)
        let orig = origText.get(node);
        if (orig === undefined || node.nodeValue !== setText.get(node)) {
            orig = node.nodeValue; // ข้อความใหม่จากแอป
            if (lang !== 'th' && !THAI.test(orig)) return;
            origText.set(node, orig);
        }
        const out = lang === 'th' ? orig : tr(orig);
        if (node.nodeValue !== out) node.nodeValue = out;
        setText.set(node, out);
    }

    function doAttrs(el) {
        if (skipped(el, SKIP_ATTR_SEL)) return;
        let rec = origAttr.get(el);
        const names = ATTRS.slice();
        if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type)) names.push('value');
        names.forEach(name => {
            const cur = el.getAttribute(name);
            if (cur === null) return;
            const r = rec && rec[name];
            if (r && cur === r.set) {
                const out = lang === 'th' ? r.orig : tr(r.orig);
                if (cur !== out) { el.setAttribute(name, out); r.set = out; }
                return;
            }
            if (!THAI.test(cur)) return;
            if (!rec) { rec = {}; origAttr.set(el, rec); }
            const out = lang === 'th' ? cur : tr(cur);
            rec[name] = { orig: cur, set: out };
            if (cur !== out) el.setAttribute(name, out);
        });
    }

    function walk(root) {
        if (!root) return;
        if (root.nodeType === 3) { doText(root); return; }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        if (root.nodeType === 1) { doAttrs(root); if (skipped(root)) return; }
        const tw = (root.nodeType === 9 ? root : root.ownerDocument || document).createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = tw.nextNode())) doText(n);
        if (root.querySelectorAll) root.querySelectorAll('[placeholder],[title],[aria-label],input[type=button],input[type=submit]').forEach(doAttrs);
    }

    // แปลข้อความ HTML ทั้งก้อน (เอกสารเต็มหรือบางส่วน) — ใช้กับหน้าพิมพ์/PDF ที่ไม่ได้อยู่ในหน้าเว็บหลัก
    function translateHtml(html) {
        if (lang === 'th' || typeof html !== 'string' || !THAI.test(html)) return html;
        try {
            if (/<html[\s>]/i.test(html)) {
                const doc = new DOMParser().parseFromString(html, 'text/html');
                walk(doc);
                const dt = /^\s*<!doctype[^>]*>/i.exec(html);
                return (dt ? dt[0] + '\n' : '') + doc.documentElement.outerHTML;
            }
            const tpl = document.createElement('template');
            tpl.innerHTML = html;
            walk(tpl.content);
            return tpl.innerHTML;
        } catch (e) { return html; }
    }

    // แปลไฟล์ CSV ทีละช่อง (คงเครื่องหมายคำพูด/ตัวคั่น/บรรทัดเดิมไว้)
    function translateCsv(text) {
        if (lang === 'th' || typeof text !== 'string' || !THAI.test(text)) return text;
        let out = '', i = 0;
        const n = text.length;
        if (text[0] === '\ufeff') { out = '\ufeff'; i = 1; } // BOM ให้ Excel อ่านภาษาไทย/จีนถูก
        while (i <= n) {
            if (text[i] === '"') {
                let j = i + 1, val = '';
                while (j < n) {
                    if (text[j] === '"' && text[j + 1] === '"') { val += '"'; j += 2; continue; }
                    if (text[j] === '"') break;
                    val += text[j++];
                }
                out += '"' + tr(val).replace(/"/g, '""') + '"';
                i = j + 1;
            } else {
                let j = i;
                while (j < n && text[j] !== ',' && text[j] !== '\n' && text[j] !== '\r') j++;
                const val = tr(text.slice(i, j));
                out += /[",\r\n]/.test(val) ? '"' + val.replace(/"/g, '""') + '"' : val;
                i = j;
            }
            if (i >= n) break;
            out += text[i++]; // ตัวคั่น , หรือขึ้นบรรทัด
        }
        return out;
    }

    // ไฟล์ CSV ที่ดาวน์โหลด (ปุ่ม Excel / Export) — แปลก่อนสร้างไฟล์
    if (window.Blob) {
        const OrigBlob = window.Blob;
        window.Blob = class extends OrigBlob {
            constructor(parts, opts) {
                if (lang !== 'th' && Array.isArray(parts) && opts && /text\/csv/i.test(opts.type || '')) {
                    parts = parts.map(p => typeof p === 'string' ? translateCsv(p) : p);
                }
                super(parts, opts);
            }
        };
    }

    // หน้าพิมพ์/PDF ที่เปิดเป็นหน้าต่างใหม่แล้วเขียน HTML ลงไป — แปลก่อนเขียน
    const origOpen = window.open;
    if (typeof origOpen === 'function') {
        window.open = function(url) {
            const w = origOpen.apply(window, arguments);
            if (w && (!url || url === 'about:blank')) {
                try {
                    const d = w.document;
                    ['write', 'writeln'].forEach(fn => {
                        const orig = d[fn];
                        d[fn] = function() {
                            const args = Array.prototype.slice.call(arguments).map(a => translateHtml(a));
                            return orig.apply(d, args);
                        };
                    });
                } catch (e) {}
            }
            return w;
        };
    }

    let observer = null;
    function observe(on) {
        if (!on) { if (observer) observer.disconnect(); observer = null; return; }
        if (observer || !document.body) return;
        observer = new MutationObserver(muts => {
            for (const m of muts) {
                if (m.type === 'characterData') doText(m.target);
                else if (m.type === 'attributes') doAttrs(m.target);
                else m.addedNodes.forEach(walk);
            }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat('value') });
    }

    let origTitle = null, touched = false;
    function applyDocument() {
        document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
        if (origTitle === null) origTitle = document.title;
        document.title = lang === 'th' ? origTitle : tr(origTitle);
        if (lang !== 'th' || touched) walk(document.body); // เปิดเป็นภาษาไทยตั้งแต่แรก ไม่ต้องไล่ทั้งหน้า
        if (lang !== 'th') touched = true;
        observe(lang !== 'th');
        document.querySelectorAll('select.lang-switcher').forEach(s => { s.value = lang; });
        if (window.Chart && window.Chart.instances) {
            Object.values(window.Chart.instances).forEach(ch => { try { ch.update('none'); } catch (e) {} });
        }
    }

    // ---------- canvas (กราฟ) ----------
    const C2D = window.CanvasRenderingContext2D && window.CanvasRenderingContext2D.prototype;
    if (C2D) {
        ['fillText', 'strokeText', 'measureText'].forEach(fn => {
            const orig = C2D[fn];
            C2D[fn] = function(text) {
                if (lang !== 'th' && typeof text === 'string' && THAI.test(text)) {
                    const args = Array.prototype.slice.call(arguments);
                    args[0] = tr(text);
                    return orig.apply(this, args);
                }
                return orig.apply(this, arguments);
            };
        });
    }

    // ---------- alert / confirm / prompt ----------
    ['alert', 'confirm', 'prompt'].forEach(fn => {
        const orig = window[fn];
        if (typeof orig !== 'function') return;
        window[fn] = function(msg) {
            const args = Array.prototype.slice.call(arguments);
            if (typeof msg === 'string') args[0] = tr(msg);
            return orig.apply(window, args);
        };
    });

    // ---------- API ----------
    window.i18n = {
        languages: LANGS,
        get lang() { return lang; },
        t: (str) => tr(str),
        tIn: (str, toLang) => tr(str, toLang),
        html: translateHtml,
        csv: translateCsv,
        setLang(next) {
            if (!LANGS[next] || next === lang) return;
            lang = next;
            try { localStorage.setItem(STORE_KEY, lang); } catch (e) {}
            applyDocument();
            // ให้ส่วนอื่นที่มีภาษาของตัวเอง (เช่น PowerPoint) เปลี่ยนตาม
            try { document.dispatchEvent(new CustomEvent('cwm:langchange', { detail: { lang: lang } })); } catch (e) {}
        }
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyDocument);
    else applyDocument();
})();
