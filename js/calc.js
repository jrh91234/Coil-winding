// ==========================================
// เครื่องคิดเลข แปลง ชิ้น ⇄ กิโล ตามรุ่น (section-calc / เมนู tab-calc)
// - ใช้ค่า WPP กลางจาก js/charts/helpers.js (getWppStrict / getKgFromPcs / getPcsFromKg) — ห้ามมีตาราง WPP ซ้ำในไฟล์นี้
// - พิมพ์ช่องไหนก็ได้ อีกช่องคำนวณให้ทันที + ตารางเทียบทุกรุ่น
// ==========================================
(function () {
    let calcModel = '';
    let lastSide = 'pcs'; // ช่องที่ผู้ใช้พิมพ์ล่าสุด: 'pcs' | 'kg'

    function models() {
        const list = (typeof productList !== 'undefined' && Array.isArray(productList)) ? productList : [];
        return list.filter(p => window.getWppStrict(p) !== null);
    }
    function fmtPcs(n) { return Math.round(n).toLocaleString('en-US'); }
    function fmtKg(n) { return n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
    function num(id) {
        const v = parseFloat(String(document.getElementById(id).value).replace(/,/g, ''));
        return isFinite(v) && v > 0 ? v : 0;
    }

    function render() {
        const sec = document.getElementById('calc-content');
        if (!sec) return;
        const list = models();
        if (!calcModel || !list.includes(calcModel)) calcModel = list[0] || '';
        sec.innerHTML = `
        <div class="bg-white rounded-xl shadow-lg p-4 border border-sky-100">
            <h2 class="text-lg font-bold text-sky-700">🧮 คำนวณ ชิ้น ⇄ กิโล</h2>
            <div class="text-xs text-gray-500">แปลงน้ำหนัก Coil เป็นจำนวนชิ้น หรือจำนวนชิ้นเป็นกิโล ตามน้ำหนักต่อชิ้น (WPP) ของแต่ละรุ่น</div>
        </div>
        <div class="bg-white rounded-xl shadow-lg p-4 space-y-4">
            <div>
                <div class="text-sm font-bold text-gray-700 mb-2">1. เลือกรุ่น</div>
                <div class="grid grid-cols-2 md:grid-cols-4 gap-2" id="calc-models">
                    ${list.map(p => `<button type="button" data-calc-model="${p}" class="calc-model-btn border-2 rounded-lg px-3 py-2 text-sm font-bold transition-colors ${p === calcModel ? 'border-sky-600 bg-sky-50 text-sky-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}">${p}<div class="text-[11px] font-normal text-gray-500">${(window.getWppStrict(p) * 1000).toFixed(3)} g/ชิ้น</div></button>`).join('')}
                </div>
            </div>
            <div>
                <div class="text-sm font-bold text-gray-700 mb-2">2. กรอกจำนวนช่องใดช่องหนึ่ง</div>
                <div class="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end">
                    <label class="block">
                        <span class="text-sm text-gray-600">จำนวนชิ้น (pcs)</span>
                        <input id="calc-pcs" type="number" inputmode="numeric" min="0" step="1" placeholder="0" class="mt-1 w-full border-2 border-gray-300 rounded-lg px-3 py-3 text-2xl font-bold text-right focus:border-sky-500 outline-none">
                    </label>
                    <div class="text-center text-3xl text-sky-500 pb-2 select-none">⇄</div>
                    <label class="block">
                        <span class="text-sm text-gray-600">น้ำหนัก (kg)</span>
                        <input id="calc-kg" type="number" inputmode="decimal" min="0" step="0.001" placeholder="0.000" class="mt-1 w-full border-2 border-gray-300 rounded-lg px-3 py-3 text-2xl font-bold text-right focus:border-sky-500 outline-none">
                    </label>
                </div>
                <div id="calc-summary" class="mt-3 text-sm text-gray-600 bg-sky-50 rounded-lg px-3 py-2 min-h-[2.5rem]"></div>
                <div class="mt-2 text-right"><button type="button" id="calc-clear" class="text-sm text-gray-500 hover:text-red-600 underline">ล้างค่า</button></div>
            </div>
        </div>
        <div class="bg-white rounded-xl shadow-lg p-4">
            <div class="text-sm font-bold text-gray-700 mb-2">เทียบทุกรุ่น (จากค่าที่กรอก)</div>
            <div class="overflow-x-auto">
                <table class="w-full text-sm">
                    <thead><tr class="bg-gray-100 text-gray-600">
                        <th class="text-left px-3 py-2">รุ่น</th>
                        <th class="text-right px-3 py-2">g/ชิ้น</th>
                        <th class="text-right px-3 py-2">1 kg ≈ ชิ้น</th>
                        <th class="text-right px-3 py-2" id="calc-col-result">ผลลัพธ์</th>
                    </tr></thead>
                    <tbody id="calc-table"></tbody>
                </table>
            </div>
        </div>`;

        sec.querySelectorAll('[data-calc-model]').forEach(btn => btn.addEventListener('click', () => {
            calcModel = btn.getAttribute('data-calc-model');
            const pcs = document.getElementById('calc-pcs').value, kg = document.getElementById('calc-kg').value;
            render();
            document.getElementById('calc-pcs').value = pcs;
            document.getElementById('calc-kg').value = kg;
            recalc(lastSide);
        }));
        document.getElementById('calc-pcs').addEventListener('input', () => recalc('pcs'));
        document.getElementById('calc-kg').addEventListener('input', () => recalc('kg'));
        document.getElementById('calc-clear').addEventListener('click', () => {
            document.getElementById('calc-pcs').value = '';
            document.getElementById('calc-kg').value = '';
            recalc(lastSide);
        });
        recalc(lastSide);
    }

    function recalc(side) {
        lastSide = side;
        const pcsEl = document.getElementById('calc-pcs');
        const kgEl = document.getElementById('calc-kg');
        const sumEl = document.getElementById('calc-summary');
        if (!pcsEl || !kgEl) return;
        const val = side === 'pcs' ? num('calc-pcs') : num('calc-kg');

        if (side === 'pcs') kgEl.value = val ? window.getKgFromPcs(calcModel, val).toFixed(3) : '';
        else pcsEl.value = val ? window.getPcsFromKg(calcModel, val) : '';

        if (!val || !calcModel) {
            sumEl.innerHTML = '<span class="text-gray-400">กรอกจำนวนชิ้น หรือ น้ำหนัก (kg) เพื่อคำนวณ</span>';
        } else if (side === 'pcs') {
            sumEl.innerHTML = `<b>${calcModel}</b> : ${fmtPcs(val)} ชิ้น = <b class="text-sky-700 text-lg">${fmtKg(window.getKgFromPcs(calcModel, val))} kg</b>`;
        } else {
            sumEl.innerHTML = `<b>${calcModel}</b> : ${fmtKg(val)} kg ≈ <b class="text-sky-700 text-lg">${fmtPcs(window.getPcsFromKg(calcModel, val))} ชิ้น</b>`;
        }

        document.getElementById('calc-col-result').textContent = side === 'pcs' ? 'น้ำหนัก (kg)' : 'จำนวนชิ้น';
        document.getElementById('calc-table').innerHTML = models().map(p => {
            const w = window.getWppStrict(p);
            const res = !val ? '-' : side === 'pcs' ? fmtKg(window.getKgFromPcs(p, val)) : fmtPcs(window.getPcsFromKg(p, val));
            const cls = p === calcModel ? 'bg-sky-50 font-bold text-sky-800' : '';
            return `<tr class="border-b ${cls}"><td class="px-3 py-2">${p}</td><td class="text-right px-3 py-2">${(w * 1000).toFixed(3)}</td><td class="text-right px-3 py-2">${fmtPcs(1 / w)}</td><td class="text-right px-3 py-2">${res}</td></tr>`;
        }).join('');
    }

    window.loadCalcModule = function () {
        if (!document.getElementById('calc-models')) render();
    };
})();
