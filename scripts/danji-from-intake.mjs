/**
 * 모아 둔 재료(data/review/danji-intake/<번호>) → 카드 데이터셋 항목.
 *
 *   node scripts/danji-from-intake.mjs <공고번호> --id <id> --slug <slug> --hook 반포 [--photo 01.jpg] [--logo theh.png] [--dry]
 *
 * ── 오보 0 을 코드로 지킨다
 *  · 주택형·세대수·최고가는 **청약홈 API(주택형별)** 에서 온다. 손으로 옮기지 않는다.
 *  · 그 값을 **공고문 가격표와 따로 대조**한다. 층별 행의 세대수를 타입 순서대로 먹어 가며
 *    타입 합이 정확히 맞고, 그 타입의 가장 비싼 행이 API 최고가와 같아야 `price.verified: true`.
 *    하나라도 어긋나면 false 로 두고 이유를 말한다 — 그때는 세션이 공고문을 직접 읽는다.
 *  · 동수·층수·총세대는 공고문 「공급규모」 한 줄에서만 읽는다. 못 읽으면 비운다.
 *
 * 줍줍(remndr)은 골격만 채운다 — 옵션 승계·안전마진 비교 시세는 사람이 판단할 일이다.
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = (p) => join(ROOT, p);
const arg = (f) => { const i = process.argv.indexOf(f); return i >= 0 ? process.argv[i + 1] : null; };
const no = process.argv[2];
const dir = `data/review/danji-intake/${no}`;
if (!existsSync(P(`${dir}/api.json`))) { console.error(`❌ ${dir} 재료가 없습니다 — data/danji-intake-queue.txt 로 먼저 받으세요`); process.exit(1); }
const api = JSON.parse(readFileSync(P(`${dir}/api.json`), "utf8"));
const res = JSON.parse(readFileSync(P(`${dir}/result.json`), "utf8"));
const txt = existsSync(P(`${dir}/notice.txt`)) ? readFileSync(P(`${dir}/notice.txt`), "utf8") : "";
if (!api.detail?.length) { console.error("❌ 청약홈 API 원본이 비어 있습니다"); process.exit(1); }
const row = api.detail[0];
const num = (s) => Number(String(s).replace(/[^\d]/g, ""));
const look = [];                                   // 세션이 직접 봐야 할 것

/* ── 주택형 ── */
export const typeOf = (ty) => { const m = String(ty).trim().match(/^0*(\d+)\.\d+\s*([A-Za-z0-9-]*)$/); return m ? { m2: Number(m[1]), sfx: m[2], type: m[1] + m[2] } : null; };
const types = (api.models || []).map((m) => {
  const t = typeOf(m.HOUSE_TY);
  if (!t) { look.push(`주택형 이름을 못 읽음: ${m.HOUSE_TY}`); return null; }
  return { ...t, units: num(m.SUPLY_HSHLDCO ?? 0) + num(m.SPSPLY_HSHLDCO ?? 0), won: num(m.LTTOT_TOP_AMOUNT ?? 0) * 10000 || null };
}).filter(Boolean);
const total = num(row.TOT_SUPLY_HSHLDCO);
const sum = types.reduce((a, t) => a + t.units, 0);
if (sum !== total) look.push(`주택형 세대수 합 ${sum} ≠ 총 공급 ${total}`);

/* ── 공고문 가격표 대조 ── 「세대수 대지비 건축비 [부가세|재분양비] 공급금액 계약금…」 꼴의 행.
 *   셋째 항목 칸은 단지마다 있기도 없기도 하다. 어느 쪽이든 **더해서 공급금액이 되는 줄만**
 *   가격 행으로 친다 — 옵션표·감리비 같은 남의 숫자가 섞이지 않는다. */
const priceRows = [];
for (const line of txt.split("\n")) {
  const t = line.trim().split(/\s+/);
  for (let i = 0; i + 3 < t.length; i++) {
    if (!/^\d{1,4}$/.test(t[i])) continue;
    const v = t.slice(i + 1, i + 5).map((x) => (x === "-" ? 0 : /^\d{1,3}(,\d{3})+$/.test(x) ? num(x) : null));
    if (!(v[0] >= 1e7 && v[1] >= 1e7)) continue;
    const w = v[0] + v[1] === v[2] ? v[2] : v[2] != null && v[3] != null && v[0] + v[1] + v[2] === v[3] ? v[3] : null;
    if (w) { priceRows.push({ units: num(t[i]), won: w }); break; }
  }
}
let checked = false;
if (types.length && types.every((t) => t.won) && priceRows.length) {
  let i = 0; const bad = [];
  for (const t of types) {
    let left = t.units, top = 0;
    while (left > 0 && i < priceRows.length) { left -= priceRows[i].units; top = Math.max(top, priceRows[i].won); i++; }
    if (left !== 0) { bad.push(`${t.type} 세대수가 안 맞음(${left})`); break; }
    if (Math.floor(top / 10000) !== t.won / 10000 && Math.round(top / 10000) !== t.won / 10000) bad.push(`${t.type} 최고가 공고문 ${top} ≠ API ${t.won}`);
    else t.wonExact = top;
  }
  if (!bad.length && i === priceRows.length) checked = true;
  else look.push(`가격표 자동 대조 실패 — ${bad.join(" · ") || `남은 행 ${priceRows.length - i}개`}`);
} else look.push(priceRows.length ? "API 에 분양가가 없음 — 공고문에서 직접 읽을 것" : "공고문 가격표를 자동으로 못 읽음");

/* ── 규모 ── */
const sc = txt.replace(/\s+/g, " ").match(/공급규모\s*:?\s*(.{0,260})/)?.[1] || "";
const under = sc.match(/지하\s*(\d+)\s*층/)?.[1], top = sc.match(/지상\s*(?:\d+\s*층?\s*~\s*)?(\d+)\s*층/)?.[1];
const dong = sc.match(/(\d+)\s*개\s*동/)?.[1], whole = sc.match(/총\s*([\d,]+)\s*세대/)?.[1];
if (!dong || !top) look.push("공급규모에서 동수·층수를 못 읽음");

/* ── 면적대 ── 밴드는 4칸까지. 넘치면 세대수가 적은 순으로 빼서 아래 한 줄이 받는다(정보는 안 버린다) */
const areas = [];
for (const t of types) { let a = areas.find((x) => x.m2 === t.m2); if (!a) areas.push((a = { m2: t.m2, units: 0, types: [] })); a.units += t.units; a.types.push(t.sfx || "-"); }
areas.sort((a, b) => a.m2 - b.m2);
const main = areas.length ? areas.reduce((a, b) => (b.units > a.units ? b : a)) : null;
const carry = areas.length > 4 ? [...areas].sort((a, b) => a.units - b.units).slice(0, areas.length - 4).map((a) => a.m2).sort((a, b) => a - b) : [];
const wonOf = (t) => t.wonExact ?? t.won;

const remndr = api.kind === "remndr";
const src = `입주자모집공고(${row.RCRIT_PBLANC_DE} · ${no})`;
const id = arg("--id") || `ah-${no}`, slug = arg("--slug") || `ah${no}`;
const SIDO = { 서울특별시: "서울", 인천광역시: "인천", 경기도: "경기" };
const addr = String(row.HSSPLY_ADRES || "").split(/\s+/);
const DS = "data/datasets/bunyang-danji-2026.json";
const doc = JSON.parse(readFileSync(P(DS), "utf8"));
const old = doc.danji.find((x) => x.id === id) || {};
const d = {
  id, slug, kind: remndr ? "remndr" : "presale", name: row.HOUSE_NM,
  location: [SIDO[addr[0]] || addr[0], ...addr.slice(1).filter((x) => /[시군구읍면동가]$/.test(x)).slice(0, 2)].join(" "),
  hook: arg("--hook") || old.hook, applyhomeNo: no, total,
  ...(whole ? { totalComplex: num(whole) } : {}), buildings: dong ? Number(dong) : null, topFloor: top ? Number(top) : null, ...(under ? { underFloor: Number(under) } : {}),
  _scaleNote: `${src} 공급규모: ${sc.slice(0, 150)}`,
  moveIn: String(row.MVN_PREARNGE_YM || "").replace(/^(\d{4})(\d{2})$/, "$1-$2") || null,
  company: String(row.CNSTRCT_ENTRPS_NM || "").replace(/\(주\)|주식회사/g, "").trim() || undefined,
  logo: arg("--logo") || old.logo || null,
  areas, ...(main ? { mainArea: { m2: main.m2, units: main.units } } : {}),
  ...(carry.length && !remndr ? { carryAreas: carry } : {}),
  source: { name: "청약홈 입주자모집공고", via: `청약홈 API(일정·주택형·최고가) + ${src} PDF 자동 대조`, url: row.PBLANC_URL },
  price: {
    verified: checked,
    ...(remndr ? {} : { headline: { note: "최고가 기준" } }),
    verifiedAgainst: checked
      ? `${src} 공급금액 표 ${priceRows.length}행을 코드가 읽어 청약홈 API 와 대조 — 타입 ${types.length}개 모두 세대수 합과 최고가가 일치(합 ${sum}). PDF sha256 ${res.notice?.sha256?.slice(0, 16)}`
      : `자동 대조 실패 — ${look.join(" / ")}`,
    ...(remndr
      ? { byType: types.map((t) => ({ type: t.type, units: t.units, won: wonOf(t) })) }
      : { byArea: areas.map((a) => ({ m2: a.m2, won: Math.max(...types.filter((t) => t.m2 === a.m2).map(wonOf)) })), byTypeAll: types.map((t) => ({ type: t.type, m2: t.m2, units: t.units, won: wonOf(t) })) }),
  },
};
const ph = arg("--photo");
if (ph) {
  const c = res.photos.candidates.find((x) => x.file === ph);
  const file = `${id}.jpg`;
  mkdirSync(P("templates/_shared/photos/_source"), { recursive: true });
  copyFileSync(P(`${dir}/photos/${ph}`), P(`templates/_shared/photos/${file}`));
  copyFileSync(P(`${dir}/photos/${ph}`), P(`templates/_shared/photos/_source/${file}`));
  d.photo = { file, credit: `출처. ${row.HOUSE_NM} 홈페이지`, creditOnCard: true, provided: `${res.collectedAt} 공식 홈페이지에서 자동 수집 — ${c?.src} (${c?.w}×${c?.h})` };
} else if (old.photo) d.photo = old.photo;

/* 접수가 끝나면 청약홈 목록에서 빠져 카드가 다시 안 그려진다 — 오늘 판본을 미리 굳혀 둔다(빌더가 그때만 쓴다) */
const latest = JSON.parse(readFileSync(P("data/datasets/applyhome-latest.json"), "utf8"));
const live = latest.notices.find((n) => n.pblancNo === no);
if (live) d._applyhomeSnapshot = live; else look.push("오늘 수집분에 이 공고가 없음 — 일정은 schedule·scheduleSource 로 적을 것");

/* 손으로 다듬은 칸(제목·한줄평 등)은 다시 돌려도 지우지 않는다 */
const merged = { ...old, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) };
console.log(JSON.stringify({ name: merged.name, total, 규모: `${dong}개동 ${top}층 총 ${whole}`, 가격대조: checked ? "일치" : "실패", 표에서뺀면적: carry, 직접볼것: look }, null, 1));
if (!process.argv.includes("--dry")) {
  const i = doc.danji.findIndex((x) => x.id === id);
  if (i >= 0) doc.danji[i] = merged; else doc.danji.push(merged);
  writeFileSync(P(DS), JSON.stringify(doc, null, 2) + "\n");
}
