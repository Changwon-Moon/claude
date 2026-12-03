/**
 * 최고가 인덱스 구축 CLI (네트워크·키 필요 → GitHub Actions).
 *
 *   MOLIT_API_KEY=xxx tsx src/molitPeakCli.ts --from 202001 --to 202607 --budget 5000
 *
 * ── 무엇을 만드나
 * `data/datasets/molit-peak/{lawdCd}.json` — **단지별 전용 59·84 타입 최고가 한 줄씩**.
 * 원본 거래는 저장하지 않는다. 전 거래를 그대로 담으면 저장소가 GB 단위가 되는데,
 * 신고가 판정에 필요한 건 "지금까지의 최고가" 하나뿐이다.
 *
 * ── 기준선은 2020-01 이후다 (2026-08-12 오너)
 * 2006-01 부터면 61곳 × 247개월 = 15,067회라 며칠~몇 주가 걸린다. 2020-01 부터면
 * **79개월 × 61곳 = 4,819회** — 하루면 찬다. 정본은 `parse/singo.ts` 의 `BASELINE_FROM`.
 *
 * ── 왜 한 번에 안 끝내나
 * 공공데이터포털 일일 트래픽 한도에 걸리므로
 * `--budget` 만큼만 하고 멈춘다. **어디까지 했는지는 각 지역 파일의 `meta.doneMonths` 가 안다** —
 * 별도 진행판을 두면 파일과 진행판이 어긋나는 날이 온다. 진실은 한 곳에만 둔다.
 * 다시 실행하면 안 한 데부터 이어서 한다. 다 끝나면 아무것도 안 하고 끝난다(멱등).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fetchAptTradesMonth } from "./sources/molit.js";
import { validTrades } from "./parse/molit.js";
import { foldPeaks, PEAK_SCHEMA, BASELINE_FROM, baselineLabel, setExtraTypes, extraTypesOf, type PeakIndex } from "./parse/singo.js";
import { loadExtraTypes, extraSignature } from "./sources/extraTypes.js";
import { singoRegions, monthRange } from "./sources/singoRegions.js";

const CWD = process.env.INIT_CWD || process.cwd();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** 기준선 시작월 — 정본은 parse/singo.ts 의 BASELINE_FROM(2026-08-12 오너: 2020-01 이후). */
const FIRST_MONTH = BASELINE_FROM;

function prevMonth(d: Date): string {
  const y = d.getFullYear();
  const m = d.getMonth(); // 0-based → 이미 '지난달'
  const yy = m === 0 ? y - 1 : y;
  const mm = m === 0 ? 12 : m;
  return `${yy}${String(mm).padStart(2, "0")}`;
}

async function main() {
  const key = process.env.MOLIT_API_KEY || process.env.DATA_GO_KR_API_KEY;
  if (!key) {
    console.error("MOLIT_API_KEY 환경변수가 없습니다 (GitHub Secrets에 등록).");
    process.exit(1);
  }
  const from = arg("from") ?? FIRST_MONTH;
  const to = arg("to") ?? prevMonth(new Date());
  const budget = Number(arg("budget") ?? 7000);
  const outDir = resolve(CWD, arg("out") ?? "data/datasets/molit-peak");
  mkdirSync(outDir, { recursive: true });

  const regions = singoRegions();
  const months = monthRange(from, to);
  /* 🧩 주력 타입(2026-12-03) — 59·84 없는 단지의 세대수 최다 타입도 같은 인덱스에 접는다.
   *    그 구에 등록된 묶음(서명)이 바뀌면 그 구만 **주력 타입 몫으로** 기준선부터 다시 받는다.
   *    59·84 칸은 다시 접어도 값이 안 바뀐다(같은 거래의 최댓값) — 그래서 따로 가르지 않는다. */
  setExtraTypes(loadExtraTypes(CWD));
  console.log(`최고가 인덱스(${baselineLabel(from)}) — 지역 ${regions.length}곳 × ${months.length}개월, 이번 실행 예산 ${budget}회`);

  // 속도 제한 대응 — 값은 실측으로 조정한다(2026-08-12: 296회쯤에서 처음 막혔다)
  const gapMs = Number(arg("gap-ms") ?? 250);
  const coolOffSec = Number(arg("cool-off") ?? 90);
  const maxCoolOffs = Number(arg("max-cool-offs") ?? 4);
  let coolOffs = 0;
  let stopped = false;

  let used = 0;
  let foldedTotal = 0;
  let regionsTouched = 0;
  const failures: string[] = [];

  for (const { gu, lawdCd } of regions) {
    if (used >= budget || stopped) break;
    const path = join(outDir, `${lawdCd}.json`);
    const fresh = (): PeakIndex => ({
      meta: {
        lawdCd,
        gu,
        schemaVersion: PEAK_SCHEMA,
        doneMonths: [],
        updatedAt: "",
        source:
          `국토교통부 아파트 매매 실거래가 상세자료 (getRTMSDataSvcAptTradeDev) — 단지별 전용 59·84 타입 최고가만 보관 (${baselineLabel(from)})`,
      },
      peaks: {},
    });
    let idx: PeakIndex = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fresh();
    // ⚠️ 판정 단위가 바뀌면 옛 인덱스는 **다른 것을 잰 것**이다. 이어 쓰면 조용히 섞인다.
    //    판번호가 다르면 그 지역만 처음부터 다시 채운다(2026-08-12: 평형대 → 전용 59·84).
    if ((idx.meta.schemaVersion ?? 1) !== PEAK_SCHEMA) {
      console.log(`· ${gu} 인덱스 판번호 ${idx.meta.schemaVersion ?? 1} → ${PEAK_SCHEMA} · 처음부터 다시 채웁니다`);
      idx = fresh();
    }
    const done = new Set(idx.meta.doneMonths);
    const xHere = extraTypesOf(lawdCd);
    const xm = idx.meta as typeof idx.meta & { extraSig?: string; extraDoneMonths?: string[] };
    const sig = extraSignature(xHere);
    if (xHere.length && xm.extraSig !== sig) {
      console.log(`· ${gu} 주력 타입 묶음이 바뀌었습니다(${xHere.length}곳) — 주력 타입 몫을 기준선부터 다시 받습니다`);
      xm.extraSig = sig;
      xm.extraDoneMonths = [];
    }
    const xDone = new Set(xHere.length ? xm.extraDoneMonths ?? [] : months);
    const todo = months.filter((m) => !done.has(m) || !xDone.has(m));
    if (!todo.length) continue;

    let touched = false;
    for (const ym of todo) {
      if (used >= budget || stopped) break;
      try {
        const raw = await fetchAptTradesMonth(lawdCd, ym, key);
        used++;
        const tx = validTrades(raw);
        foldedTotal += foldPeaks(idx.peaks, lawdCd, tx);
        if (!done.has(ym)) idx.meta.doneMonths.push(ym);
        if (xHere.length && !xDone.has(ym)) { (xm.extraDoneMonths ??= []).push(ym); xDone.add(ym); }
        touched = true;
      } catch (e) {
        used++;
        const msg = e instanceof Error ? e.message : String(e);
        failures.push(`${gu} ${ym}: ${msg}`);
        // ── 403/키 오류는 두 가지가 섞여 온다 (2026-08-12 실측)
        // 종로구 247개월이 **전부 성공한 뒤** 중구에서 SERVICE_KEY_IS_NOT_REGISTERED 가 났다.
        // 키가 진짜 미등록이면 첫 호출부터 났어야 한다 — 즉 이건 **속도 제한**에 가깝다.
        // 그래서 바로 접지 않고 한 번 길게 쉬어 본다. 쉬고도 같으면 그때 접는다.
        if (/LIMITED_NUMBER|SERVICE_KEY|HTTP 40[13]/i.test(msg)) {
          if (coolOffs < maxCoolOffs) {
            coolOffs++;
            console.warn(`⏸ ${gu} ${ym} — ${msg}\n   속도 제한으로 보고 ${coolOffSec}초 쉽니다 (${coolOffs}/${maxCoolOffs})`);
            await new Promise((r) => setTimeout(r, coolOffSec * 1000));
            continue; // 같은 달을 다시 시도한다
          }
          console.error(`⛔ ${gu} ${ym} — ${msg}\n   ${maxCoolOffs}번 쉬고도 같습니다 · 이번 실행은 여기까지 (지금까지 받은 것은 커밋됩니다)`);
          stopped = true;
          break;
        }
      }
      await new Promise((r) => setTimeout(r, gapMs));
    }
    if (touched) {
      idx.meta.doneMonths.sort();
      xm.extraDoneMonths?.sort();
      idx.meta.gu = gu;
      idx.meta.updatedAt = new Date().toISOString().slice(0, 10);
      writeFileSync(path, JSON.stringify(idx, null, 0) + "\n");
      regionsTouched++;
      console.log(`· ${gu} ${idx.meta.doneMonths.length}/${months.length}개월 · 칸 ${Object.keys(idx.peaks).length}`);
    }
  }

  // ── 남은 일이 얼마인지 한 줄로 (이게 없으면 "다 됐나?"를 사람이 세게 된다)
  let remaining = 0;
  let ready = 0;
  for (const { lawdCd } of regions) {
    const p = join(outDir, `${lawdCd}.json`);
    let n = 0;
    if (existsSync(p)) {
      const f = JSON.parse(readFileSync(p, "utf8")) as PeakIndex;
      // 판번호가 다른 인덱스는 "채워진 것"으로 세지 않는다 — 다른 것을 잰 파일이다
      if ((f.meta.schemaVersion ?? 1) === PEAK_SCHEMA) {
        // ⚠️ **창 안에 있는 달만 센다.** 2026-08-12 사고: 기준선을 2006→2020 으로 줄였더니
        //    옛 방식으로 채운 종로구(247개월)가 창(79개월)보다 커서 `remaining` 이 **-217** 이 됐고,
        //    `complete = remaining === 0` 이 영영 참이 되지 않았다. 61/61 이 다 찼는데도
        //    "이어서 진행 필요"라고 말하고 있었다 — 다 된 일을 안 됐다고 말하는 것이
        //    안 된 일을 됐다고 말하는 것만큼 나쁘다.
        const want = new Set(months);
        n = f.meta.doneMonths.filter((m) => want.has(m)).length;
      }
    }
    remaining += Math.max(0, months.length - n);
    if (n >= months.length) ready++;
  }
  const summary = {
    from,
    baselineLabel: baselineLabel(from),
    to,
    regions: regions.length,
    monthsPerRegion: months.length,
    regionsComplete: ready,
    monthsRemaining: remaining,
    complete: remaining === 0,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  writeFileSync(join(outDir, "_progress.json"), JSON.stringify(summary, null, 2) + "\n");

  console.log(
    `\n실제 호출 ${used}회${stopped ? " (속도 제한으로 조기 중단)" : ""} · 쉬어감 ${coolOffs}회 · ` +
      `갱신된 칸 ${foldedTotal} · 손댄 지역 ${regionsTouched}곳\n` +
      `완료 지역 ${ready}/${regions.length} · 남은 월 ${remaining} · ${summary.complete ? "✅ 전부 완료" : "⏳ 이어서 진행 필요"}`,
  );
  if (failures.length) {
    console.log(`\n실패 ${failures.length}건 (다음 실행에서 다시 시도합니다):`);
    for (const f of failures.slice(0, 20)) console.log(`  · ${f}`);
  }
  // 실패가 있어도 진행분은 살린다 — 커밋되지 않으면 다음 실행이 처음부터 다시 한다
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
