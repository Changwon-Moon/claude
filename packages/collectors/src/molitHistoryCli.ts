/**
 * 한 단지·한 타입의 **월별 최고가 이력** 수집 CLI (네트워크·키 필요 → GitHub Actions).
 *
 *   MOLIT_API_KEY=xxx tsx src/molitHistoryCli.ts \
 *     --lawd 41135 --apt "상록마을(라이프2차)" --umd 정자동 --type 84 [--from 202001] [--to 202608]
 *
 * ── 왜 따로 만드나
 * 매일 도는 인덱스(`molit-peak`)는 **단지·타입별 최고가 한 줄만** 남긴다. 저장소를 키우지
 * 않으려는 설계라 "2020년부터 어떻게 올라왔나" 하는 **곡선을 그릴 수 없다.**
 * 카드에 곡선을 그리려면 그 단지만 다시 훑어야 한다 — 한 구 × 79개월 ≈ 80회 호출이면 된다.
 *
 * ── 오보를 막는 두 가지
 * ① 단지 판정은 `sameApt` 이 한다 — 괄호 안까지 보고 형제 단지를 가른다
 *    (2026-08-13 `상록마을(라이프2차)` 가 `정자상록마을우성` 에 붙었던 사고).
 * ② **한 달이라도 수집에 실패하면 그 달은 `null` 로 남긴다.** 0으로 채우면 곡선이
 *    바닥을 찍고 올라오는 그림이 되어 그 자체가 오보다.
 *
 * 결과: `data/datasets/singo-history/{lawdCd}-{슬러그}-{타입}.json`
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fetchAptTradesMonth } from "./sources/molit.js";
import { validTrades, explainApiError } from "./parse/molit.js";
import { tradeType, setExtraTypes, sameApt, fullAptName, BASELINE_FROM, manwonToEok } from "./parse/singo.js";
import { loadExtraTypes } from "./sources/extraTypes.js";
import { pickRow, foldMonth } from "./parse/monthCache.js";
import { readMonth, writeMonth, readMonthFallback } from "./monthCacheIo.js";
import { buildUniverseLookup } from "./universeIndex.js";
import { monthRange } from "./sources/singoRegions.js";

const CWD = process.env.INIT_CWD || process.cwd();
const R = (p: string) => resolve(CWD, p);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

interface MonthPoint {
  ym: string;
  /** 그달 최고가(만원). 거래가 없으면 null, **수집 실패도 null** — `ok` 로 구분한다 */
  maxManwon: number | null;
  count: number;
  area: number | null;
  floor: number | null;
  date: string | null;
  /** 그달을 실제로 받아왔나. false 면 "거래 없음"이 아니라 "모른다" */
  ok: boolean;
}

async function main() {
  const key = process.env.MOLIT_API_KEY || process.env.DATA_GO_KR_API_KEY;
  if (!key) {
    console.error("MOLIT_API_KEY 환경변수가 없습니다 (GitHub Secrets에 등록).");
    process.exit(1);
  }
  const lawdCd = arg("lawd");
  const aptNm = arg("apt");
  const umdNm = arg("umd");
  const type = arg("type") as string | undefined;
  /* 🧩 주력 타입(59·84 밖, 2026-12-03) — 등록부로 어느 단지의 몇 ㎡ 인지 가린다.
     월 캐시(molit-monthly)에는 59·84 만 접혀 있으므로 **주력 타입은 캐시를 안 읽고 API 로 받는다** —
     캐시에 그 달이 있다고 해서 주력 타입이 「거래 없음」인 것은 아니다(빈 곡선은 틀린 곡선이다). */
  const isExtra = !!type && type !== "59" && type !== "84";
  if (isExtra) setExtraTypes(loadExtraTypes(CWD));
  if (!lawdCd || !aptNm || !type) {
    console.error('사용법: --lawd 41135 --apt "상록마을(라이프2차)" [--umd 정자동] --type 84');
    process.exit(1);
  }
  /* ⚠️ 이미 받아 둔 곡선은 다시 훑지 않는다 — 한 단지가 80회 호출이라, 대기열을 여러 줄
     처리하게 되면서(2026-08-16) 이미 있는 것까지 다시 받으면 실행이 몇 배로 늘어난다.
     새로 받고 싶으면 대기열 줄에 `force=1` 을 붙인다(워크플로가 `--force` 로 넘긴다). */
  if (!process.argv.includes("--force")) {
    const slugExist = fullAptName(aptNm);
    const outExist = R(`data/datasets/singo-history/${lawdCd}-${slugExist}-${type}.json`);
    if (existsSync(outExist)) {
      console.log(`⏭ 이미 있음 — ${outExist.split("/").pop()} (다시 받으려면 force=1)`);
      return;
    }
  }

  const from = arg("from") ?? BASELINE_FROM;
  const kst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const to = arg("to") ?? `${kst.slice(0, 4)}${kst.slice(5, 7)}`;
  const months = monthRange(from, to);

  console.log(`${aptNm} · 전용 ${type}타입 · ${lawdCd} · ${from}~${to} (${months.length}개월)`);

  // 문이 닫히는 창이 있다(UND_ERR_CONNECT_TIMEOUT). 초 단위 재시도로는 못 넘어 분 단위로 기다린다.
  const FAIL_STREAK_WAIT = 3;
  const DOOR_WAIT_MS = 60_000;
  const MAX_DOOR_WAITS = 5;
  let failStreak = 0;
  let doorWaits = 0;

  /* 캐시는 **명부 단지만** 담는다(scope: "universe"). 그래서 담을 때도 그 조건으로 거른다 —
     조회판을 못 만들면 캐시에 **쓰지 않는다.** 덜 담긴 캐시는 「거래가 없던 달」로 읽혀 오보가 된다. */
  const uniLookup = buildUniverseLookup();

  const points: MonthPoint[] = [];
  let failed = 0;
  let fromCache = 0;
  let fromApi = 0;
  /** API 가 거절해 **캐시로 메운** 달들 — meta 에 그대로 적는다(조용히 메우지 않는다) */
  const patched: string[] = [];

  for (const ym of months) {
    /* ── 📦 캐시 먼저 본다 (2026-09-02)
     *
     * 국토부에는 「그 단지의 이력」 창구가 없어서, 이 수집기는 **그 구의 그 달 전체 거래**를
     * 받아 우리 단지만 골라낸다. 그 말은 **같은 (구, 달)을 단지마다 다시 받는다**는 뜻이고,
     * 그래서 카드 19장에 약 1,500회가 들었다(아침 알림 전체가 122회다).
     * 09-02 에 그것 하나가 하루 예산을 태워 낮에는 모든 국토부 배관이 막혔다.
     *
     * 아침 알림이 매일 그 응답을 이미 받아 **월별로 접어 두므로**(molitSingoCli),
     * 여기서는 그것을 읽기만 하면 된다. 과거 달의 값은 변하지 않는다.
     * 캐시에 없는 달만 물어본다 — 캐시가 다 차면 **호출 0회**가 된다. */
    const cached = isExtra ? null : readMonth(lawdCd, ym);
    if (cached) {
      const r = pickRow(cached, aptNm, type, umdNm, sameApt);
      points.push({
        ym,
        maxManwon: r ? r.max : null,
        count: r ? r.count : 0,
        area: r ? r.area : null,
        floor: r ? r.floor : null,
        date: r ? r.date : null,
        ok: true,
      });
      fromCache++;
      continue;
    }
    let done = false;
    while (!done) {
      try {
        const raw = await fetchAptTradesMonth(lawdCd, ym, key);
        fromApi++;
        failStreak = 0;
        const tx = validTrades(raw).filter(
          (t) =>
            tradeType(t.area, lawdCd, t) === type &&
            (!umdNm || t.umdNm === umdNm) &&
            sameApt(t.aptNm, aptNm) &&
            t.dealingGbn !== "직거래",
        );
        let best: (typeof tx)[number] | null = null;
        for (const t of tx) if (!best || t.priceManwon > best.priceManwon) best = t;
        points.push({
          ym,
          maxManwon: best ? best.priceManwon : null,
          count: tx.length,
          area: best ? best.area : null,
          floor: best ? best.floor : null,
          date: best ? best.date : null,
          ok: true,
        });
        /* 받아 온 김에 **캐시에도 담는다** — 같은 대기열의 다음 단지가 같은 구·같은 달이면
           그 단지는 이 달을 안 받는다. 09-02 에 카드 19장의 구는 14곳뿐이었고
           광명시 하나에 3단지가 있어 광명시 81개월치를 **세 번** 받았다. */
        try {
          if (uniLookup)
            writeMonth(lawdCd, ym, foldMonth(raw, (umd, apt, jb) => !!uniLookup(lawdCd, umd, apt, jb)));
        } catch { /* 캐시는 거들 뿐 — 실패해도 곡선은 그대로 간다 */ }
        done = true;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`⚠️ ${ym} 수집 실패: ${explainApiError(msg).slice(0, 200)}`);
        if (++failStreak >= FAIL_STREAK_WAIT && doorWaits < MAX_DOOR_WAITS) {
          doorWaits++;
          failStreak = 0;
          console.warn(`   ⏸ 문이 닫힌 것으로 보고 ${DOOR_WAIT_MS / 1000}초 기다립니다 (${doorWaits}/${MAX_DOOR_WAITS})`);
          await new Promise((r) => setTimeout(r, DOOR_WAIT_MS));
          continue; // 같은 달 재시도
        }
        /* ⚠️ **문이 닫혔으면 여기서 접는다** (2026-08-26).
         *
         * 예전엔 5번(약 5분) 기다린 뒤에도 남은 달을 **하나씩 끝까지 두드렸다.** 그래서
         * 08-26 아침 실거래 API 장애 때 **한 단지가 60분 잡 타임아웃을 통째로 먹고**
         * 대기열 19줄 중 1줄에서 잘렸다 — 수집한 것은 0건이었다.
         * (그날 `molit.ts` 에 「연결 실패도 3번 재시도」를 넣은 직후라 한 달이 더 오래 걸렸다.
         *  재시도는 옳지만, **안 열리는 문 앞에서는 재시도가 시간을 태운다.**)
         *
         * `molitSingoCli` 는 2026-08-12 에 같은 것을 이미 배웠다 — 「5번 쉬고도 안 열리면
         * 접고 **왜 접었는지 말한다**」. 이쪽만 그 교훈이 빠져 있었다.
         *
         * 문이 닫힌 것은 **이 단지의 문제가 아니라 API 의 문제**다. 다음 줄로 넘어가 봐야
         * 똑같이 태운다 → **프로세스를 끝낸다.** 대기열은 남으므로 다시 밀면 이어서 간다. */
        if (doorWaits >= MAX_DOOR_WAITS) {
          console.error(
            `\n⛔ ${DOOR_WAIT_MS / 1000}초씩 ${MAX_DOOR_WAITS}번 기다렸는데도 안 열립니다 — 여기서 접습니다.\n` +
              `   (남은 ${months.length - points.length}개월을 계속 두드리면 잡 시간만 태우고 결과는 같습니다)\n` +
              `   대기열은 그대로 남습니다. API 가 열린 뒤 다시 미세요.`,
          );
          process.exit(1);
        }
        /* ── 📦 **마지막 수단: 캐시** (2026-09-10)
         *
         * 여기까지 왔다는 것은 그 달을 **못 받았다**는 뜻이다. 예전엔 그대로 「모르는 달」로
         * 뒀는데, 09-10 남양주 41360 에서 그 대가가 드러났다 — 최근 세 달을 API 가 세 번 다
         * 거절해 곡선이 9.45억에서 멈췄고, 오늘 신고가 10.8억이 곡선 위로 튀어나와 카드가 막혔다.
         * **그 세 달 값은 캐시에 이미 있었다**(어제 아침 알림이 접어 둔 것 · 10.8억까지 들어 있었다).
         *
         * 「모르는 달」보다 어제 접어 둔 값이 낫다. 대신 **숨기지 않는다** —
         * 어느 달을 캐시로 메웠고 그 캐시가 언제 것인지 meta 에 적는다.
         * ⚠️ 이건 **API 가 실패했을 때만** 도는 길이다. 평소엔 최근 달을 늘 새로 받는다(09-04 사고).
         */
        const fb = readMonthFallback(lawdCd, ym);
        const fr = fb ? pickRow(fb.rows, aptNm, type, umdNm, sameApt) : null;
        if (fb && fr) {
          console.warn(`   📦 ${ym} 은 캐시로 메웁니다(${fb.savedAt} 접음) — API 가 안 열렸습니다`);
          patched.push(`${ym}←${fb.savedAt}`);
          points.push({ ym, maxManwon: fr.max, count: fr.count, area: fr.area, floor: fr.floor, date: fr.date, ok: true });
          done = true;
          break;
        }
        // ⚠️ 실패한 달을 0 이나 직전값으로 메우지 않는다 — 곡선이 거짓말을 하게 된다.
        failed++;
        points.push({ ym, maxManwon: null, count: 0, area: null, floor: null, date: null, ok: false });
        done = true;
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  const traded = points.filter((p) => p.maxManwon != null);
  const okMonths = points.filter((p) => p.ok).length;
  /* ⚠️ "거래가 없다"와 "받아오질 못했다"를 같은 문구로 말하면 엉뚱한 곳을 고치게 된다.
     2026-08-16 에 실제로 80개월 전부 수집 실패했는데 문구는 "단지명·법정동을 확인하세요"였다 —
     이름은 멀쩡했고 API 가 그 시간대에 죽어 있었던 것이다. 둘을 갈라 말한다. */
  if (!okMonths) {
    console.error(
      `⛔ ${months.length}개월을 **한 달도 받지 못했습니다** — 단지명 문제가 아니라 실거래 API 가 응답하지 않았습니다.\n` +
        `   잠시 뒤 대기열에 같은 줄을 다시 밀어 넣으세요(문이 닫히는 시간대가 있습니다).`,
    );
    process.exit(1);
  }
  if (failed) {
    console.warn(`⚠️ ${failed}/${months.length}개월을 못 받았습니다 — 그 달은 곡선에서 끊깁니다.`);
  }
  if (!traded.length) {
    console.error(
      `⛔ ${okMonths}개월을 받았지만 ${aptNm} 전용 ${type}타입 거래가 한 건도 없습니다 — ` +
        `단지명·법정동 표기를 확인하세요(실거래 신고 표기 그대로여야 합니다).`,
    );
    process.exit(1);
  }
  const peak = traded.reduce((a, b) => ((b.maxManwon as number) > (a.maxManwon as number) ? b : a));

  const outDir = R("data/datasets/singo-history");
  mkdirSync(outDir, { recursive: true });
  const slug = fullAptName(aptNm);
  const outPath = join(outDir, `${lawdCd}-${slug}-${type}.json`);
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        meta: {
          lawdCd,
          umdNm: umdNm ?? null,
          aptNm,
          type,
          from,
          to,
          monthsTried: months.length,
          monthsFailed: failed,
          monthsTraded: traded.length,
          peak: { manwon: peak.maxManwon, date: peak.date, area: peak.area, floor: peak.floor },
          source: "국토교통부 아파트 매매 실거래가 상세자료",
          note:
            "월별 최고가. maxManwon=null 은 그달 거래가 없었다는 뜻이고, ok=false 면 " +
            "수집을 못 한 달이라 **거래 유무를 모른다** — 곡선에서 이 둘을 같게 그리지 않는다. " +
            "직거래 제외. 단지 판정은 sameApt(괄호 안까지 대조)." +
            (patched.length
              ? ` API 가 거절해 「구×월」 캐시로 메운 달: ${patched.join(", ")} (연월←캐시 접은 날).`
              : ""),
        },
        points,
      },
      null,
      2,
    ) + "\n",
  );

  console.log(
    `${outPath}\n` +
      `거래 있던 달 ${traded.length}/${months.length} · 수집 실패 ${failed}개월\n` +
      `📦 캐시에서 ${fromCache}개월 · 국토부에 물은 것 ${fromApi}개월` +
      (fromApi === 0 ? "  ← **호출 0회**" : "") + `\n` +
      `최고가 ${manwonToEok(peak.maxManwon as number)} (${peak.date} · 전용 ${peak.area}㎡ ${peak.floor}층)`,
  );
  if (existsSync(outPath)) process.exitCode = 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
