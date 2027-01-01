/**
 * 아침 청약 카드 제안 — 오늘 새로 만들 만한 단지를 고른다 (오너 2026-12-31).
 *
 *   node scripts/danji-propose.mjs                 # 오늘 제안할 목록(JSON)
 *   node scripts/danji-propose.mjs --mark          # 위 목록을 「제안함」으로 적는다
 *   node scripts/danji-propose.mjs --pick 2026000608   # 오너가 골랐다
 *   node scripts/danji-propose.mjs --skip 2026000608   # 오너가 안 만든다고 했다
 *
 * ── 오너 결정 (2026-12-31)
 *  · 수도권(서울·경기·인천) 새 공고는 **점수로 자르지 않고 전부** 보여 준다.
 *    텔레그램 문턱 45점을 쓰면 오너가 직접 만든 아크메르 동탄(41점)이 빠진다.
 *  · 순서만 추천순이다. 고르는 것은 오너다.
 *
 * ── 한 번 제안한 공고는 「새 공고」로 다시 안 올린다. 접수가 안 끝났고 아직 답이 없으면
 *    open 에 남겨 「아직 고를 수 있는 단지」로만 보여 준다.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = (p) => join(ROOT, p);
const read = (p, d) => (existsSync(P(p)) ? JSON.parse(readFileSync(P(p), "utf8")) : d);
const LOG = "data/review/danji-proposals.json";
const argOf = (f) => { const i = process.argv.indexOf(f); return i >= 0 ? process.argv[i + 1] : null; };
const now = new Date(Date.now() + 9 * 3600e3).toISOString();
const today = argOf("--today") || now.slice(0, 10);

const log = read(LOG, { _: ["아침 제안 기록. scripts/danji-propose.mjs 가 쓴다. state: 제안함 · 선택 · 안 만듦"], items: {} });
const save = () => writeFileSync(P(LOG), JSON.stringify(log, null, 1) + "\n");

for (const [flag, state] of [["--pick", "선택"], ["--skip", "안 만듦"]]) {
  const no = argOf(flag);
  if (!no) continue;
  log.items[no] = { ...(log.items[no] || {}), state, at: today };
  save();
  console.log(`${no} → ${state}`);
  process.exit(0);
}

const doc = read("data/datasets/applyhome-latest.json", null);
if (!doc) { console.error("❌ 청약홈 수집분이 없습니다"); process.exit(1); }

/* 이미 카드가 있는 단지 — 데이터셋 항목의 공고번호(블록 여럿이면 '·'로 이어져 있다) */
const madeNos = new Set(read("data/datasets/bunyang-danji-2026.json", { danji: [] }).danji
  .flatMap((d) => `${d.applyhomeNo ?? ""} ${d.noticeNo ?? ""}`.match(/20\d{8}/g) || []));

const CAPITAL = ["서울", "경기", "인천"];
const days = (iso) => (iso ? Math.round((Date.parse(iso) - Date.parse(today)) / 864e5) : null);
const md = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "미정");

/** 추천 순서용 가감 — 수집기 점수에 「오너가 실제로 고른 것」의 경향을 얹는다. 자르는 데는 쓰지 않는다. */
function weight(n) {
  let s = n.score;
  if (n.kind === "remndr" && n.supply <= 10) s += 10;                 // 소량 줍줍 = 안전마진 카드
  if (n.kind === "remndr" && /\((\d+)차\)/.test(n.name) && Number(n.name.match(/\((\d+)차\)/)[1]) >= 4) s -= 40;  // 여러 번 남은 물량
  if (/공공분양|신혼희망타운|행복주택/.test(n.name)) s -= 15;
  return s;
}

const cand = doc.notices
  .filter((n) => CAPITAL.some((c) => n.areaName.includes(c)))
  .filter((n) => ![n.pblancNo, ...(n.blockNos || [])].some((x) => madeNos.has(x)))
  .filter((n) => { const l = days(n.receiptTo); return l === null || l >= 0; })
  .map((n) => ({
    no: n.pblancNo, nos: n.blockNos || [n.pblancNo], name: n.name, type: n.kind === "remndr" ? "줍줍" : "청약",
    area: `${n.areaName} ${(n.address.match(/[가-힣]+[시군구](?=\s)/g) || []).filter((x) => !/특별시|광역시|지구$|역세권/.test(x)).slice(0, 2).join(" ")}`.trim(),
    supply: n.supply, notice: md(n.noticeDate), receipt: n.receiptFrom === n.receiptTo ? md(n.receiptFrom) : `${md(n.specialFrom && n.specialFrom < n.receiptFrom ? n.specialFrom : n.receiptFrom)}~${md(n.receiptTo)}`,
    dday: days(n.receiptTo), tags: n.reasons.filter((r) => !/^D-|오늘 마감|^서울$|수도권|무순위|가구/.test(r)),
    homepage: n.homepage || null, weight: weight(n), state: log.items[n.pblancNo]?.state || null,
  }))
  .sort((a, b) => b.weight - a.weight || (a.dday ?? 999) - (b.dday ?? 999));

const out = {
  today, collectedFor: doc.meta.collectedFor,
  /* 오늘 수집이 아직이면 「새 공고 없음」과 구분해야 한다 (2026-12-11 0건 사고) */
  stale: doc.meta.collectedFor !== today, empty: !doc.notices.length || Object.values(doc.meta.totals || {}).some((v) => v === 0),
  fresh: cand.filter((c) => !c.state),
  open: cand.filter((c) => c.state === "제안함"),
};
if (process.argv.includes("--mark")) {
  for (const c of out.fresh) log.items[c.no] = { name: c.name, state: "제안함", at: today };
  save();
  console.log(`제안함으로 적음 — ${out.fresh.length}건`);
} else console.log(JSON.stringify(out, null, 1));
