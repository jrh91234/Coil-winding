# AI Development Guide

Read `.ai/PROJECT_CONTEXT.md` for full project structure, rules, and data flow.

## Claude-specific
- Always push to branch starting with `claude/` and matching session ID
- Retry push on network error up to 4 times with exponential backoff

## Workflow Rules (ALWAYS follow)
- Before editing chart files: check `.ai/PROJECT_CONTEXT.md` for which file to edit
- Before merging main: run `git fetch origin main && git merge origin/main`, resolve conflicts keeping BOTH sides
- After commit that changes js/charts/: hook auto-updates section map
- NEVER read entire large files — use Grep to find line, then Read with offset/limit
- NEVER use Explore Agent if PROJECT_CONTEXT.md already has the answer
- getWppStrict/getKgFromPcs defined ONLY in helpers.js — never duplicate locally

## Quick File Reference
| Task | File |
|------|------|
| Pareto chart | `js/charts/main.js` |
| NG Rate Trend | `js/charts/main.js` |
| NG Symptom Trend | `js/charts/ng-trend.js` |
| Audit export | `js/charts/audit.js` |
| Popup/breakdown | `js/charts/popups.js` |
| Table + machine detail | `js/charts/table-machine.js` |
| Model charts, simulator | `js/charts/models.js` |
| Shared helpers (WPP) | `js/charts/helpers.js` |
| NG input form | `js/form.js` |
| แผนการผลิต / Job Order | `js/planning.js` |
| Auto report content | `js/report/auto-report.js` |
| Print/CSV export | `js/report/export.js` |
| Widget manager | `js/report/widgets.js` |
| Dashboard loader | `js/report/dashboard.js` |
| TV ยอดผลิต (จอหน้าไลน์) | `js/report/tv-production.js` (สลับกับสไลด์กะ A/B ทุก 5 นาที: `CrewEval.tvShow` ใน crew-eval.js) |
| เปรียบเทียบกะ A/B + ตัดเกรดพนักงาน | `js/report/crew-eval.js` (backend `GET_CREW_EVAL`/`SAVE_CREW_EVAL`) |
| Parts tracking | `js/parts.js` |
| Daily Check (OK 1st Part) | `js/dailycheck.js` |
| Daily Check Machine (AM) | `js/machinecheck.js` |
| 5ส. หลังเลิกงาน | `js/fives.js` |
| คำนวณ ชิ้น ⇄ กิโล | `js/calc.js` |
| ภาษา TH/EN/中文 (คำแปล) | `js/i18n-dict.js` (engine: `js/i18n.js`) |
| Menu/role access | `js/globals.js` |
| Backend data | `scr/backend.gs` |
