/**
 * 🏭 「오늘의 신고가」 **하루치 한 번에** — 재료 확인 → 빌드 → 등록 → 캡션 → 묶음 → 미리보기
 *
 *   node scripts/singo-daily-build.mjs [--date 2026-09-03]
 *                                      [--also singo-어느단지-84 …]   지난날 못 낸 장 붙이기
 *                                      [--max 20]                     캐러셀 상한
 *                                      [--dry]                        재료만 재고 아무것도 안 고친다
 *
 * ── 왜 이 파일인가 (2026-09-03 오너 "최종적으로는 제작까지 자동화 예약작업으로")
 *
 * 하루 11장을 내는 데 **사람 손이 44번** 갔다:
 *   대장 열쇠 찾기 11 · builders.json 항목 11 · sets.json 항목 11 · 캡션 11 · 그 밖에 대여섯.
 * 그리고 그 손길마다 조용히 틀릴 자리가 있었다 — 09-03 하루에만 두 번 밟았다:
 *   · `produces` 를 빠뜨려 묶음 세트의 확정이 통째로 막혔다
 *   · 세트 제목의 평을 손으로 적어 카드와 갈릴 뻔했다(배관 점검 ⑫ 가 보는 값이다)
 * **손이 가는 횟수와 오보 확률은 같이 움직인다.** 그래서 손을 줄이는 것이 곧 검수다.
 *
 * 이 저장소는 이미 노선 카드(`line-card.mjs`)와 청약 카드(`danji-card.mjs`)를
 * 원커맨드로 돌리고 있었다. **신고가만 없었다.**
 *
 * ── 이 스크립트가 지키는 것
 * ① **숫자를 만들지 않는다.** 전부 `singo-log` 와 빌더가 계산한 값을 읽어 옮긴다.
 *    세트 제목의 평·가격도 **만들어진 카드에서** 뽑는다 — 사람이 옮겨 적지 않는다.
 * ② **조용히 빠뜨리지 않는다.** 못 만든 장은 이유와 함께 끝에 다시 나온다.
 *    (「no silent caps」 — CARD_CHECKLIST)
 * ③ **멱등이다.** 두 번 돌려도 같은 결과다. 이미 있는 빌더는 `produces` 로 찾아 고쳐 쓴다.
 * ④ **확정은 안 한다.** 미리보기까지가 끝이다 — 확정은 오너가 그림을 보고 하는 일이다.
 *
 * ── 두 번 돌리는 것이 정상이다
 * 재료(공급면적·곡선·역·주차)가 없으면 **대기열에 줄을 쓰고 거기서 멈춘다.**
 * Actions 가 받아 오면 같은 명령을 한 번 더 돌린다. 두 번째 판에서 카드가 나온다.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = (p) => join(ROOT, p);
const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (n) => process.argv.includes(`--${n}`);
const list = (n) => {
  const out = [];
  for (let i = 0; i < process.argv.length; i++)
    if (process.argv[i] === `--${n}`)
      for (let j = i + 1; j < process.argv.length && !process.argv[j].startsWith("--"); j++) out.push(process.argv[j]);
  return out;
};

const DATE = arg("date") ?? new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
/* ⚠️ **지난날을 만들 때는 빌더에게도 그 날짜를 넘긴다** (2026-09-20)
 *
 * 빌더(`build-singo-record.mjs`)의 `--publish` 는 **자기 기준 오늘** 폴더에 쓴다.
 * 그래서 `--date 2026-09-19` 로 돌리면 카드가 `data/content/2026-09-20/` 에 떨어지고,
 * 이 스크립트는 `data/content/2026-09-19/` 를 읽으러 가 **ENOENT 로 죽었다**
 * (09-20 에 어제치 7장을 만들다 실제로 그랬다 — 빌드는 7장 다 됐는데 등록에서 터졌다).
 * 등록하는 인자에도 같이 박아 둔다. 안 그러면 나중에 재생산할 때 또 엉뚱한 폴더로 간다. */
const TODAY = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const DATE_ARGS = DATE === TODAY ? [] : ["--date", DATE];
const MAX = arg("max");
const ALSO = list("also");
const DRY = flag("dry");
/* ── ⏱️ `--enqueue-only` — 재료만 걸고 멈춘다 (2026-09-04 오너 "오전 중에 제작 완료")
 *
 * 지금까지 재료 수집은 **세션이 대기열을 밀어야** 시작됐다. 그래서 아침이 이렇게 흘렀다:
 *   07:10 신고가 판정 → (30분 빈다) → 07:40 세션 시작 → 07:43 재료 부족을 발견하고 그제야 푸시
 * 수집이 늦게 시작하니 카드도 늦다. **재료는 사람을 기다릴 이유가 없다.**
 * 판정이 끝나면 Actions 가 이 모드로 돌려 대기열만 채우고, 수집기들이 바로 움직인다.
 * 세션은 재료가 다 찬 뒤에 와서 만들기만 하면 된다. */
const ENQUEUE_ONLY = flag("enqueue-only");
/* `--skip <대장열쇠|단지명> …` — 오늘만 빼는 건(오너 판단). 아래 ② 에서 쓴다. */
const SKIP = list("skip");
const skippedByOwner = [];

/* 이름 정규화 — 빌더(`build-singo-record.mjs` 의 `full`)와 **같은 규칙**이어야 한다.
   여기서 다르게 만들면 슬러그가 갈려 「만든 카드를 못 찾는」 일이 난다. */
const full = (s) =>
  String(s ?? "")
    .replace(/[()[\]]/g, "")
    .replace(/[\s·.\-_,]/g, "")
    .trim();

const sh = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", stdio: opts.inherit ? "inherit" : "pipe" });

/* ── ⓪ **이미 확정한 날은 다시 묶지 않는다** ───────────────────────────────
 *
 * ⚠️ 이 문지기가 없을 때 실제로 벌어진 일 (2026-09-03, 이 스크립트를 만들며 시험하다 겪었다):
 * 오늘치를 이미 오너가 확정해 ZIP 까지 냈는데 같은 명령을 한 번 더 돌렸더니,
 * `singo-daily-set` 이 묶음을 새로 만들면서 **`state: 오너 확정` 과 확정 md5 11건이
 * 통째로 사라졌다.** 화면엔 초록불만 떴다 — 아무도 안 알려 줬다.
 *
 * 확정은 **오너가 그림을 보고 준 승인**이고 md5 는 그 증거다. 기계가 조용히 지울 것이 아니다.
 * 예약으로 매일 돌 스크립트라 이 사고는 **언젠가 반드시 난다** — 재시도든, 두 번 눌림이든.
 *
 * → 이미 확정된 날은 여기서 멈춘다. 정말 다시 만들 거면 `--force` 로 사람이 뜻을 밝힌다.
 *   (그때도 확정이 사라진다는 것을 화면에 적어 준다 — 모르고 지우는 일이 없게.) */
const dailyLabel = `singo-daily-${DATE}`;
{
  const sp = P("data/review/sets.json");
  if (existsSync(sp)) {
    const S0 = JSON.parse(readFileSync(sp, "utf8"));
    const prev = (S0.sets ?? S0).find((s) => s.label === dailyLabel);
    /* `--dry` 는 아무것도 안 고치므로 막을 이유가 없다 — 확정된 날도 재료는 재 볼 수 있어야 한다 */
    if (prev && String(prev.state ?? "").includes("확정") && !flag("force") && !DRY) {
      console.error(
        `⛔ ${dailyLabel} 은 이미 **${prev.state}** 입니다(${prev.confirmedAt ?? "날짜 미기재"} · 확정 md5 ${prev.confirmedMd5?.length ?? 0}건).\n` +
          `   여기서 다시 묶으면 그 확정과 md5 증거가 **사라집니다.**\n` +
          `   · 카드 한 장만 고칠 거면 → 그 빌더만 다시 돌리고 node scripts/confirm.mjs ${dailyLabel} 로 재확정합니다\n` +
          `   · 정말 하루치를 새로 만들 거면 → --force 를 붙이세요(확정이 지워지는 것을 아신다는 뜻입니다)`,
      );
      process.exit(3);
    }
    if (prev && String(prev.state ?? "").includes("확정") && flag("force"))
      console.log(`⚠️ --force — 이미 확정된 ${dailyLabel} 을 새로 만듭니다. 확정 md5 ${prev.confirmedMd5?.length ?? 0}건이 사라집니다.\n`);
  }
}

/* ── ① 그날 드러난 신고가를 읽는다 ─────────────────────────────────────────── */
const logDir = P("data/datasets/singo-log");
if (!existsSync(logDir)) {
  console.error("::error::신고가 로그가 없습니다 — 아침 수집이 아직 안 돌았습니다");
  process.exit(1);
}
const hits = [];
for (const f of readdirSync(logDir).filter((x) => x.endsWith(".json")))
  for (const h of JSON.parse(readFileSync(join(logDir, f), "utf8")).hits ?? [])
    /* ⚠️ `excluded` 줄은 건너뛴다 — 나가지 말았어야 할 알림이다(아래 참고).
       기록은 지우지 않되 **카드로는 두 번 다시 안 나가게** 한다(2026-09-14 상록마을(라이프2차)). */
    if (h.foundOn === DATE && !h.excluded) hits.push(h);

if (!hits.length) {
  console.log(`ⓘ ${DATE} 에 드러난 신고가가 없습니다 — 만들 카드가 없습니다.`);
  process.exit(0);
}
/* 거래가 큰 순 — 캐러셀 첫 장이 표지다 */
hits.sort((a, b) => b.priceManwon - a.priceManwon);
console.log(`📋 ${DATE} 신고가 ${hits.length}건\n`);

/* ── ② 재료가 다 있나 — 없으면 대기열에 줄을 쓴다 ──────────────────────────── */
/* 띠로 정한다(2026-12-03) — 59·84 밖은 반올림한 전용면적(주력 타입, 예: "95") */
const areaType = (a) => (a >= 56 && a <= 62 ? "59" : a >= 82 && a <= 85.5 ? "84" : String(Math.round(a)));
const need = { supply: [], hist: [], station: [], detail: [] };
const noKey = [];
const targets = [];

/* ── 🔖 이미 발행한 이름표는 다시 쓰지 않는다 (오너 2026-09-04 "동아에코빌은 새 카드로 만들어")
 *
 * 카드 이름표에는 날짜가 없다(`singo-<단지>-<타입>`). 그래서 같은 단지·같은 타입이 **또**
 * 신고가를 쓰면 새 카드가 **지난 카드를 덮는다.** 09-04 에 실제로 났다 —
 * 성북 동아에코빌 59 는 08-26 에 8.82억으로 발행됐는데, 08-13 계약 9.4억이 9월에 신고되자
 * 그날 카드의 캡션이 9.4억으로 덮였다. **인스타에 올라간 그림과 저장소가 갈렸다.**
 *
 * → 이름표가 **이미 「오너 확정」 세트에 들어 있으면** 날짜를 붙여 **새 카드**로 만든다.
 *   지난 카드는 건드리지 않는다(그 빌더는 `frozen` 으로 굳힌다).
 * ⚠️ 「확정」이라는 사실 하나로만 가른다 — 그 사실은 `confirm.mjs` 만 만들고 md5 가 함께 박힌다. */
const confirmedSlugs = (() => {
  try {
    const S = JSON.parse(readFileSync(P("data/review/sets.json"), "utf8"));
    const out = new Set();
    for (const s of S.sets ?? []) if (s.state === "오너 확정") for (const c of s.cards ?? []) out.add(c);
    return out;
  } catch {
    return new Set();
  }
})();

for (const h of hits) {
  const type = String(h.type);
  const base = `singo-${full(h.aptNm)}-${type}`;
  const slug = confirmedSlugs.has(base) ? `${base}-${DATE.slice(5).replace("-", "")}` : base;
  if (slug !== base)
    console.log(`🔖 ${h.aptNm} 전용${type} — 「${base}」는 이미 발행한 카드라 새 이름표로 만듭니다: ${slug}`);
  /* 대장 열쇠가 없는 건은 **사람이 짚어야 한다.** 여기서 이름으로 갖다 붙이지 않는다
     — 그게 상록마을 사고(2026-08-13)의 경로다. 명령을 찍어 주고 넘어간다. */
  if (!h.kaptCode) {
    noKey.push({ h, slug, type });
    continue;
  }
  /* ── ⏭ **오너가 오늘은 빼기로 한 건** (2026-09-16 오너 "8장만 먼저 내고 … 내일 작업에 포함")
   *
   * 재료 하나가 안 와서 하루치 전체가 멈추는 날이 있다. 09-16 이 그랬다 —
   * 아홉 건 중 여덟 건이 다 준비됐는데 상계주공3(고층) 공급면적 하나가 아침부터
   * 계속 「fetch failed」였다. 그 한 건을 기다리느라 여덟 장을 못 내는 건 말이 안 된다.
   *
   * ⚠️ **조용히 빠지지 않는다.** 뺀 건은 끝에서 이유와 함께 다시 나오고,
   *    다음 날 `--also <슬러그>` 로 그날 묶음에 붙인다(지난날 못 낸 장을 붙이는 길).
   * ⚠️ 이건 **사람의 판단**이다 — 코드가 스스로 빼지 않는다. 명령에 적어야만 빠진다. */
  if (SKIP.includes(h.kaptCode) || SKIP.includes(h.aptNm)) {
    skippedByOwner.push({ h, slug, type });
    console.log(`⏭ ${h.aptNm} 전용${type} — 오너 지시로 오늘은 뺍니다(--skip). 다음 날 --also ${slug} 로 붙입니다.`);
    continue;
  }
  const t = { h, slug, type, kapt: h.kaptCode, base };
  targets.push(t);

  const sup = `data/datasets/apt-supply/${h.kaptCode}-${areaType(h.area)}.json`;
  /* 대장이 끝내 못 주는 단지는 사람이 짚은 값(overrides · exclusiveM2+supplyM2)이 있으면 재료가 있는 것으로 본다
     (2026-10-01 · build-singo-record 와 같은 규칙). 없으면 예전처럼 대기열에 건다. */
  const ovHas = (() => {
    try {
      const o = JSON.parse(readFileSync(P("data/review/apt-supply-overrides.json"), "utf8")).overrides ?? {};
      const v = o[`${h.kaptCode}-${areaType(h.area)}`];
      return !!(v && Number.isFinite(v.supplyM2) && Number.isFinite(v.exclusiveM2));
    } catch {
      return false;
    }
  })();
  if (!existsSync(P(sup)) && !ovHas) {
    need.supply.push(`kapt=${h.kaptCode} area=${h.area}   # ${h.aptNm} 전용${type}`);
    t.short = true;
  }

  /* ── ⚠️⚠️ **곡선은 「없을 때」만이 아니라 「낡았을 때」도 다시 받아야 한다** (2026-09-15)
   *
   * 예전엔 파일이 **없을 때만** 대기열에 걸었다. 그런데 곡선 수집기는 파일이 이미 있으면
   * `force=1` 없이는 **그냥 건너뛴다**("이미 있음"). 그래서 **한 번 카드를 낸 단지가
   * 다시 신고가를 쓰면 곡선이 영영 옛 값에 멈춰 있다.**
   *
   * 09-15 에 22건 중 **7건**이 이것 하나로 막혔다 — 전부 「이미 발행한 카드라 새 이름표로
   * 만듭니다」로 표시된 재발 단지였다(이편한세상센트레빌 · 평촌더샵아이파크 ·
   * 광주역자연앤자이 · 병점역아이파크캐슬 · 부영 · 수원하늘채더퍼스트1단지 · 원천레이크파크).
   * 빌더는 「곡선의 최고가와 신고가 판정이 다르다」며 정확히 멈춰 세웠다 — 그 문지기는
   * 제 일을 했고, **재료를 거는 이 자리가 틀렸다.**
   *
   * 재는 법은 추측이 아니다: 곡선이 스스로 적어 둔 `meta.peak.manwon` 이 오늘 판정한
   * 신고가보다 **낮으면** 그 곡선은 이 거래를 아직 모른다 → `force=1` 로 다시 받는다.
   * (같거나 높으면 그대로 둔다 — 쓸데없이 호출을 태우지 않는다.) */
  const hp = `data/datasets/singo-history/${h.lawdCd}-${full(h.aptNm)}-${type}.json`;
  const histLine = `lawd=${h.lawdCd} umd=${h.umdNm} type=${type} apt="${h.aptNm}"`;
  if (!existsSync(P(hp))) {
    need.hist.push(histLine);
    t.short = true;
  } else {
    let peak = null;
    let cachedMonths = null; // 최근 달을 「구×월」 캐시로 메웠다면 그 사실
    try {
      const hm = JSON.parse(readFileSync(P(hp), "utf8"))?.meta ?? {};
      peak = hm?.peak?.manwon ?? null;
      /* ⚠️ **다시 받아도 소용없는 날이 있다** (2026-09-23)
       *
       * 국토부 실거래 API 가 최근 달을 거절하면 수집기는 `readMonthFallback` 으로
       * **「구×월」 캐시**(어제 아침이 접어 둔 것)를 꺼내 메운다. 그 자체는 옳다 —
       * 「모르는 달」보다 낫다. 그런데 그렇게 메운 달에는 **오늘 뜬 거래가 없다.**
       * 그래서 곡선 최고가가 신고가보다 낮고, force 로 다시 받아도 **같은 캐시를 또 읽어**
       * 결과가 똑같다. 09-23 오전에 17건 전부 이 상태로 두 시간을 돌았다.
       * 수집기가 meta.note 에 남긴 그 사실을 여기서 읽어 **사람에게 말한다** —
       * 기다릴 일인지(문이 닫혔다) 다시 밀 일인지(그냥 못 받았다)가 갈린다. */
      const m = String(hm?.note ?? "").match(/API 가 거절해 「구×월」 캐시로 메운 달: ([^.]*)/);
      if (m) {
        const recent = m[1].split("·").map((x) => x.trim()).filter((x) => /^20\d{4}←/.test(x));
        const last = recent[recent.length - 1];
        if (last) cachedMonths = last;
      }
    } catch {
      peak = null; // 깨진 파일은 낡은 것과 같게 본다 — 다시 받으면 된다
    }
    if (peak != null && peak < h.priceManwon && cachedMonths) {
      console.log(
        `   ⏳ ${h.aptNm} — 이 곡선의 최근 달은 **국토부가 거절해 캐시로 메운 것**입니다(${cachedMonths}).\n` +
          `      지금 다시 받아도 같은 캐시를 다시 읽습니다. 국토부가 다시 답할 때까지 기다리세요.`,
      );
    }
    if (peak == null || peak < h.priceManwon) {
      console.log(
        `🔄 ${h.aptNm} 전용${type} — 곡선의 최고가(${peak == null ? "읽을 수 없음" : `${(peak / 10000).toFixed(2)}억`})가 ` +
          `오늘 신고가(${(h.priceManwon / 10000).toFixed(2)}억)보다 낮습니다 — force=1 로 다시 받습니다`,
      );
      need.hist.push(`${histLine} force=1`);
      t.short = true;
    }
  }

  if (!existsSync(P(`data/datasets/apt-station/${h.kaptCode}.json`)))
    need.station.push(`kapt=${h.kaptCode}   # ${h.aptNm}`);
  if (!existsSync(P(`data/datasets/apt-detail/${h.kaptCode}.json`)))
    need.detail.push(`kapt=${h.kaptCode}   # ${h.aptNm}`);
}

const QUEUES = [
  ["공급면적", "data/apt-supply-queue.txt", need.supply, true],
  ["곡선", "data/singo-history-queue.txt", need.hist, true],
  ["가까운 역", "data/apt-station-queue.txt", need.station, false],
  ["주차", "data/apt-detail-queue.txt", need.detail, false],
];
let blocked = false;
for (const [name, path, lines, required] of QUEUES) {
  if (!lines.length) {
    console.log(`✅ ${name} — 다 있습니다`);
    continue;
  }
  console.log(`${required ? "⛔" : "⚠️"} ${name} — ${lines.length}건 없음${required ? " (이게 없으면 카드를 못 만듭니다)" : " (없어도 카드는 나옵니다 — 그 줄만 빠집니다)"}`);
  if (required) blocked = true;
  if (!DRY) {
    /* ⚠️ **이미 있는 줄은 다시 쓰지 않는다** (2026-09-04).
       재료가 안 와 exit 2 로 멈출 때마다 같은 줄을 또 붙였다 — 세 번 돌리면 42줄이 됐고
       09-04 에는 세션이 매번 `git checkout --` 로 지웠다. 사람이 없는 예약에서는
       그 손이 없으니 대기열이 끝없이 부푼다. 수집기는 대기열 **전체**를 훑으므로
       부푼 대기열은 곧 느린 아침이다. */
    const have = new Set(
      (existsSync(P(path)) ? readFileSync(P(path), "utf8") : "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#")),
    );
    const fresh = lines.filter((l) => !have.has(l.trim()));
    if (!fresh.length) {
      console.log(`   → ${path} — 이미 걸려 있는 줄뿐이라 더 쓰지 않았습니다`);
    } else {
      /* ── ⚡ **오늘 줄은 맨 위에 쓴다** (2026-09-15 실측 → 2026-09-16 코드로)
       *
       * 수집기는 대기열을 **위에서 아래로** 훑는다. 그런데 여기서 뒤에 붙이니 오늘 카드에
       * 꼭 필요한 줄이 늘 **맨 아래**에 놓였다 — 대기열이 300줄을 넘은 뒤로는 그게 곧
       * 「오늘 것이 제일 늦게 온다」가 됐다. 09-15 에 239줄 중 맨 아래 7줄에 닿는 데
       * **한 시간을 넘겼고**, 사람이 손으로 올려 옮기자 2분 만에 끝났다.
       *
       * 급한 것이 먼저다. 지난 줄들은 어차피 「이미 있음」으로 빠르게 지나간다.
       * ⚠️ 머리말 주석(파일 첫 설명 블록)은 건드리지 않는다 — 맨 앞의 연속된 `#` 줄 뒤에 끼운다. */
      const cur = existsSync(P(path)) ? readFileSync(P(path), "utf8") : "";
      const curLines = cur.split("\n");
      let head = 0;
      while (head < curLines.length && (curLines[head].trim() === "" || curLines[head].trim().startsWith("#"))) head++;
      const block = [`# ⚡ ${DATE} singo-daily-build 가 채운 줄 — 오늘 카드에 필요한 줄이라 맨 위에 둔다`, ...fresh, ""];
      writeFileSync(P(path), [...curLines.slice(0, head), ...block, ...curLines.slice(head)].join("\n"), "utf8");
      console.log(`   → ${path} **맨 위**에 ${fresh.length}줄 썼습니다${fresh.length < lines.length ? ` (${lines.length - fresh.length}줄은 이미 있었습니다)` : ""}`);
    }
  }
}
if (noKey.length) {
  console.log(`\n⚠️ 대장 열쇠를 못 물린 ${noKey.length}건 — **사람이 짚어야 합니다**(이름으로 붙이지 않습니다)`);
  for (const n of noKey)
    console.log(`   · ${n.h.gu} ${n.h.aptNm} 전용${n.type} — kaptCode 를 찾아 이렇게 만드세요:\n     node scripts/build-singo-record.mjs --apt "${n.h.aptNm}" --type ${n.type} --kapt <코드> --publish`);
}

if (ENQUEUE_ONLY) {
  /* ⚠️ **단지 수로 센다.** 예전엔 대기열 줄 수를 뺐는데, 공급면적과 곡선이 **둘 다** 없는
     단지는 두 번 빠져 「만들 수 있는 것 -4장」 같은 음수가 나왔다(2026-09-05 실제로 봤다).
     화면에 음수가 나오면 읽는 사람은 그 줄 전체를 안 믿게 된다. */
  const short = targets.filter((t) => t.short).length;
  console.log(
    `\n(--enqueue-only) 대기열까지만 채웠습니다. 만들 수 있는 것 ${targets.length - short}장 / 대상 ${targets.length}장\n` +
      (short ? `   재료 ${short}건이 오면 세션이 만듭니다.` : `   재료가 이미 다 있습니다 — 세션이 바로 만들 수 있습니다.`),
  );
  process.exit(0);
}
if (DRY) {
  console.log(
    `\n(--dry) 아무것도 안 고쳤습니다. 만들 수 있는 것 ${targets.filter((t) => !t.short).length}장 / 대상 ${targets.length}장`,
  );
  process.exit(0);
}
if (blocked) {
  console.log(
    `\n⛔ 재료가 덜 왔습니다 — 대기열에 줄을 썼습니다.\n` +
      `   커밋·푸시하면 GitHub Actions 가 받아 옵니다. 받아 온 뒤 **같은 명령을 한 번 더** 돌리세요.\n` +
      `   (결과는 Actions 로그가 아니라 data/apt-supply-last.md · data/singo-history-last.md 에서 봅니다)`,
  );
  process.exit(2);
}

/* ── ③ 카드 만들기 ────────────────────────────────────────────────────────── */
/* ⚠️ **이미 등록된 빌더에 사람이 붙여 둔 손잡이를 여기서도 이어받는다** (2026-09-05)
 *
 * 아래 ④ 는 등록할 때 `--name`·`--accept-supply-warn` 같은 사람의 판단을 지키는데,
 * **만드는 여기서는 안 봤다.** 그래서 오너가 「그래도 내자」고 통과시킨 카드(산성역·석수)를
 * 다시 돌릴 때마다 가드가 또 막고, 화면에는 「못 만든 2건」으로 나왔다 —
 * 세트에는 멀쩡히 들어 있는데도. **사람의 판단은 한 곳에서만 지키면 새는 곳이 생긴다.** */
const humanFlags = (() => {
  try {
    const B = JSON.parse(readFileSync(P("data/review/builders.json"), "utf8"));
    const map = new Map();
    for (const b of B.builders ?? []) {
      const a = b.args ?? [];
      const keep = [];
      const ni = a.indexOf("--name");
      if (ni >= 0 && a[ni + 1]) keep.push("--name", a[ni + 1]);
      const di = a.indexOf("--drop-ym"); // 오너가 짚은 「그래프에서 뺄 달」(2026-10-21) — 같은 단지 새 이름표에도 따라간다
      if (di >= 0 && a[di + 1]) keep.push("--drop-ym", a[di + 1]);
      for (const f of ["--accept-supply-warn", "--accept-cycle-guard", "--merge-blocks", "--short", "--allow-linecross"]) if (a.includes(f)) keep.push(f);
      if (keep.length) for (const pr of b.produces ?? []) map.set(pr, keep);
    }
    return map;
  } catch {
    return new Map();
  }
})();

/* 날짜 꼬리 이름표가 옛 이름표의 손잡이를 이어받을 때 **`--name` 은 빼고** 받는다(2026-11-13).
   이름은 이름 사전(apt-names.json)이 정본이다 — 옛 빌더에 박힌 `--name` 을 따라가면, 그 뒤 오너가
   사전에서 바꾼 이름(예: 「평촌 초원마을대림」)이 옛 이름으로 되돌아간다. */
const baseFlags = (slug) => {
  const own = humanFlags.get(slug);
  if (own) return own;
  const f = humanFlags.get(slug.replace(/-\d{4}(-[b-z])?$/, "")) ?? [];
  const out = [];
  for (let i = 0; i < f.length; i++) {
    if (f[i] === "--name") { i++; continue; }
    out.push(f[i]);
  }
  return out;
};
const made = [];
const skipped = [];
for (const t of targets) {
  /* 이미 낸 카드라 이름표에 날짜가 붙은 경우(…-1107)에도 같은 단지에 붙여 둔 손잡이를 이어받는다(2026-11-07 —
     포스코더샵2차 84 가 10-01 에 사이클 가드를 넘겨 나갔는데, 새 이름표에서 손잡이를 못 찾아 또 막혔다). */
  const carried = baseFlags(t.slug);
  if (carried.length) console.log(`   ⓘ ${t.h.aptNm} — 사람이 붙여 둔 손잡이를 이어받습니다: ${carried.join(" ")}`);
  const r = sh("node", [
    "scripts/build-singo-record.mjs",
    "--apt", t.h.aptNm, "--type", t.type, "--kapt", t.kapt,
    /* 이름표를 가른 건만 `--slug` 를 넘긴다 — 안 가른 건은 빌더 기본값 그대로다 */
    ...(t.slug === `singo-${full(t.h.aptNm)}-${t.type}` ? [] : ["--slug", t.slug]),
    ...carried,
    ...DATE_ARGS,
    "--publish",
  ]);
  if (r.status === 0) {
    made.push(t);
    console.log(`✅ ${t.h.aptNm} 전용${t.type}`);
  } else {
    /* ⚠️ 빌더가 멈추는 것은 대개 **옳은 일**이다(이력이 짧다 · 지난 고점과 붙었다 ·
       공급면적에 경고가 있다). 이유를 그대로 들고 나와 끝에서 다시 말한다. */
    const why = (r.stderr || r.stdout || "").split("\n").find((l) => /^Error:/.test(l)) ?? `종료코드 ${r.status}`;
    skipped.push({ ...t, why: why.replace(/^Error:\s*/, "").slice(0, 160) });
    console.log(`⏭ ${t.h.aptNm} 전용${t.type} — ${why.replace(/^Error:\s*/, "").slice(0, 90)}`);
  }
}
if (!made.length) {
  console.error("\n::error::한 장도 못 만들었습니다 — 위 이유를 보세요");
  process.exit(1);
}

/* ── ④ 빌더·세트 등록 (멱등) ──────────────────────────────────────────────── */
const bPath = "data/review/builders.json", sPath = "data/review/sets.json";
const B = JSON.parse(readFileSync(P(bPath), "utf8"));
const S = JSON.parse(readFileSync(P(sPath), "utf8"));
const barr = B.builders ?? B, sarr = S.sets ?? S;

for (const t of made) {
  const card = JSON.parse(readFileSync(P(`data/content/${DATE}/${t.slug}.json`), "utf8"));
  /* 제목·가격은 **카드에서** 뽑는다. 손으로 옮겨 적으면 배관 점검 ⑫ 가 잡는 그 어긋남이 난다. */
  const plain = card.title.replace(/<[^>]+>/g, "");
  const args = [
    "--apt", t.h.aptNm, "--type", t.type, "--kapt", t.kapt,
    ...(t.slug === `singo-${full(t.h.aptNm)}-${t.type}` ? [] : ["--slug", t.slug]),
    ...DATE_ARGS,
    "--publish",
  ];

  /* 이미 있는 빌더는 **`produces` 로 찾는다** — 라벨은 사람이 지은 것이 이미 있을 수 있다.
     찾으면 인자만 갱신하고 라벨은 그대로 둔다(세트가 그 라벨을 가리키고 있을 수 있다). */
  let b = barr.find((x) => Array.isArray(x.produces) && x.produces.includes(t.slug));
  if (b) {
    /* ⚠️ **사람이 붙여 둔 손잡이는 지우지 않는다.**
       `--name`(오너가 고친 제목) · `--accept-supply-warn`(사람이 대조하고 통과시킨 것) ·
       `--merge-blocks`(한 단지가 맞다고 확인한 것) — 셋 다 **사람의 판단**이다.
       기계가 다시 쓰면서 이걸 날리면 오너가 고친 제목이 다음 날 조용히 되돌아간다. */
    const old = b.args ?? [];
    const nameIdx = old.indexOf("--name");
    const carry = [];
    if (nameIdx >= 0 && old[nameIdx + 1]) carry.push("--name", old[nameIdx + 1]);
    const dropIdx = old.indexOf("--drop-ym"); // 오너가 짚은 「그래프에서 뺄 달」(2026-10-21)
    if (dropIdx >= 0 && old[dropIdx + 1]) carry.push("--drop-ym", old[dropIdx + 1]);
    for (const f of ["--accept-supply-warn", "--accept-cycle-guard", "--merge-blocks", "--short", "--allow-linecross"]) if (old.includes(f)) carry.push(f);
    b.args = [...args.slice(0, -1), ...carry, "--publish"];
  } else {
    /* 새 빌더의 라벨은 **대장 열쇠로 짓는다** — 기계가 지어도 겹치지 않고, 한글 카드 이름과
       달리 로마자라 파일·URL 어디에 놔도 안전하다. 읽기 좋은 이름은 사람이 나중에 바꿔도 된다
       (`produces` 가 짝을 들고 있으므로 라벨을 바꿔도 안 깨진다).
       ⚠️ **같은 단지가 새 이름표로 또 올 때 라벨이 겹친다.** 09-05 에 실제로
          `singo-A44347023-59` 가 **두 개** 생겼다 — 라벨은 세트가 빌더를 찾는 열쇠 중 하나라
          겹치면 어느 쪽이 잡힐지 알 수 없다. 이미 있으면 뒤에 날짜를 붙인다. */
    let label = `singo-${t.kapt}-${t.type}`;
    if (barr.some((x) => x.label === label)) label = `${label}-${DATE.slice(5).replace("-", "")}`;
    /* 같은 날 같은 대장 코드로 두 신고명이 오면(2026-10-31 벽적골한신·벽적골우성 = A44347025) 날짜를 붙인 라벨도 겹친다 → b, c… */
    for (let n = 0; barr.some((x) => x.label === label); n++) label = `${label.replace(/-[a-z]$/, "")}-${String.fromCharCode(98 + n)}`;
    /* 날짜 꼬리 새 이름표(…-1107)도 같은 단지에 붙여 둔 손잡이를 이어받는다(2026-11-07 포스코더샵2차 —
       만들 때는 이어받고 등록할 때는 빠뜨려서, 렌더 단계에서 가드가 또 막았다). */
    const inherited = baseFlags(t.slug);
    b = {
      label,
      cmd: "scripts/build-singo-record.mjs",
      args: [...args.slice(0, -1), ...inherited, "--publish"],
      produces: [t.slug],
      note: "⚠️ --publish 필수 — 빼면 재생산·확정이 옛 판본을 본다(2026-08-16). ⚠️ produces 필수 — 빼면 묶음 세트가 이 빌더를 못 찾는다(2026-09-03).",
    };
    barr.push(b);
  }

  /* ── ❄️ 새 이름표를 만들었으면 **옛 빌더를 굳힌다** (2026-09-05)
   *
   * 새 이름표 규칙(09-04)의 머리말은 *"지난 카드는 건드리지 않는다(그 빌더는 frozen 으로
   * 굳힌다)"* 고 적었는데 **굳히는 코드가 없었다.** 그래서 09-05 에 이렇게 됐다:
   *   · 옛 빌더 `singo-벽적골9단지주공-59` 가 그대로 살아 있어 **오늘 값(7.3억)으로 다시 그려졌다**
   *   · 그 카드는 09-04 에 오너가 **확정해 발행한** 카드다 — 픽셀 불변이 깨졌다
   *   · 게다가 그 카드의 판정일이 오늘이 되어 **오늘 묶음에 같은 단지가 두 장** 들어갔다
   *
   * 카드 이름표에는 날짜가 없다. 그래서 굳히지 않으면 **어제 그림이 오늘 숫자로 덮인다** —
   * 인스타에 올라간 것과 저장소가 갈리는 자리다(08-26 동아에코빌과 같은 사고).
   *
   * ⚠️ 굳히는 이유를 반드시 적는다. 이유 없는 `frozen` 은 몇 주 뒤 「왜 이건 안 그리지」가 되고,
   *    그러면 누군가 무심코 푼다. */
  /* ⚠️ **기본 이름표만이 아니라 날짜 꼬리 이름표(…-0930 등)도 굳힌다** (2026-10-16)
   *    롯데캐슬 59 가 09-30 에 「-0930」으로 나간 뒤 그 빌더가 안 굳어 있어서, 10-16 아침에
   *    다른 세트를 확정하며 돈 전체 재빌드가 그 카드를 **오늘 값으로 오늘 폴더에** 다시 그렸다.
   *    그 결과 오늘 묶음에 같은 단지가 두 장(-0930·-1016) 들어갔다. 같은 base 로 시작하는
   *    옛 이름표는 전부 굳힌다. */
  if (t.slug !== t.base) {
    const olds = barr.filter(
      (x) =>
        Array.isArray(x.produces) &&
        x.produces.some((p) => p !== t.slug && (p === t.base || new RegExp(`^${t.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d{4}$`).test(p))),
    );
    for (const oldB of olds) {
      if (oldB.frozen) continue;
      oldB.frozen = `${DATE}: 같은 단지·타입이 또 신고가를 써 새 이름표(${t.slug})로 냈다. 이 빌더를 그대로 두면 **이미 발행한 카드가 새 값으로 덮인다**(카드 이름표에 날짜가 없다). 그날의 판본을 그대로 둔다.`;
      console.log(`❄️ 옛 빌더를 굳혔습니다 — ${oldB.label} (${oldB.produces.join(",")})`);
    }
  }

  /* ── ⚠️ **하루 묶음을 「그 카드의 세트」로 착각하면 안 된다** (2026-09-14)
   *
   * 이 줄은 「카드 한 장짜리 세트」를 찾는다. 그런데 **그날 신고가가 한 곳뿐이면
   * 하루 묶음(`singo-daily-YYYY-MM-DD`)도 카드가 한 장**이다 — 그래서 두 번째 실행부터
   * 묶음이 여기 걸린다. 그러면:
   *   ① 낱장 세트가 안 만들어진다
   *   ② 묶음의 제목이 낱장 제목으로 덮인다
   *   ③ 아래 렌더가 `produce-card <빌더라벨>` 을 부르는데 그 라벨의 **세트가 없어** 멈춘다
   * 09-14(태릉해링턴플레이스 한 장)에서 실제로 그렇게 멈췄다.
   *
   * 묶음은 낱장들을 **모아 놓은 것**이지 낱장이 아니다. 라벨로 갈라 본다. */
  let st = sarr.find(
    (x) => !/^singo-daily-/.test(x.label ?? "") && (x.cards ?? []).length === 1 && x.cards[0] === t.slug,
  );
  if (!st) {
    st = { label: b.label, cards: [t.slug], caption: b.label };
    sarr.push(st);
  }
  st.title = `🔥 ${plain}, ${card.price} 신고가`;
  st.caption = st.caption ?? b.label;
  st.state = st.state ?? "시안";
  st.note = `${t.h.foundOn} 판정 신고가. 대장 열쇠 ${t.kapt} (${card.meta?.hhld?.keyFrom ?? "출처 미기재"}). 기준은 docs/guides/신고가-카드-기준.md`;
  /* ⚠️ "정기물" 이라는 **문자열**이 반드시 들어가야 한다 — 배관 점검 ⑩ 이 이 글자를 보고
     픽셀 차이를 실패로 셀지 알림으로 넘길지 정한다. 빠뜨리면 수집일마다 빨간불이 뜬다. */
  st.pixelPolicy =
    "정기물 — singo-history·molit·apt-station·apt-detail·apt-supply 갱신 시 다시 그려진다. pixel-baselines 에 넣지 않는다";
}
writeJson(bPath, B);
writeJson(sPath, S);
console.log(`\n📝 빌더·세트 등록 ${made.length}건 (produces·pixelPolicy 포함)`);

function writeJson(rel, obj) {
  writeFileSync(P(rel), JSON.stringify(obj, null, 2) + "\n", "utf8");
}

/* ── ⑤ 캡션 → 렌더·검수 ──────────────────────────────────────────────────── */
for (const t of made) {
  const b = barr.find((x) => Array.isArray(x.produces) && x.produces.includes(t.slug));
  const r = sh("node", ["scripts/gen-singo-caption.mjs", `data/content/${DATE}/${t.slug}.json`, "--out", b.label]);
  if (r.status !== 0) {
    console.error(`::error::캡션 생성 실패 — ${t.slug}\n${(r.stderr || r.stdout || "").slice(-400)}`);
    process.exit(1);
  }
}
sh("node", ["scripts/apply-signature.mjs"]);
console.log(`💬 캡션 ${made.length}건`);

for (const t of made) {
  const b = barr.find((x) => Array.isArray(x.produces) && x.produces.includes(t.slug));
  const r = sh("node", ["scripts/produce-card.mjs", b.label]);
  if (r.status !== 0) {
    console.error(`::error::렌더·검수 실패 — ${b.label}\n${(r.stdout || "").slice(-1200)}`);
    process.exit(1);
  }
}
console.log(`🖼  렌더·검수 ${made.length}장`);

/* ── ⑥ 하루 묶음 → 미리보기 ──────────────────────────────────────────────── */
const setArgs = ["scripts/singo-daily-set.mjs", "--date", DATE];
if (MAX) setArgs.push("--max", MAX);
if (ALSO.length) setArgs.push("--also", ...ALSO);
const grouped = sh("node", setArgs, { inherit: true });
if (grouped.status !== 0) process.exit(grouped.status ?? 1);


const prevRun = sh("node", ["scripts/preview-html.mjs", "--set", dailyLabel], { inherit: true });

/* ── ⑦ 못 만든 것을 **다시** 말한다 ─────────────────────────────────────────
   화면을 위로 스크롤해야 보이는 경고는 안 읽힌다. 끝에서 한 번 더 모아 준다. */
console.log("\n────────────────────────────────────────");
console.log(`🏭 ${DATE} — 만든 카드 ${made.length}장`);
if (skipped.length || noKey.length) {
  console.log(`\n⚠️ 못 만든 ${skipped.length + noKey.length}건 — **조용히 빠뜨리지 않습니다**`);
  for (const s of skipped) console.log(`   · ${s.h.gu} ${s.h.aptNm} 전용${s.type} — ${s.why}`);
  for (const n of noKey) console.log(`   · ${n.h.gu} ${n.h.aptNm} 전용${n.type} — 대장 열쇠를 못 물렸습니다(사람이 짚어야 합니다)`);
}
/* 오너가 오늘만 뺀 건은 **따로** 적는다 — 「못 만든 것」과 섞으면 다음 날 세션이
   「이건 못 만드는 소재구나」로 잘못 읽는다. 여기 적힌 명령을 그대로 쓰면 붙는다. */
if (skippedByOwner.length) {
  console.log(`\n⏭ 오너 지시로 **오늘만 뺀** ${skippedByOwner.length}건 — 다음 날 붙입니다`);
  for (const s of skippedByOwner)
    console.log(
      `   · ${s.h.gu} ${s.h.aptNm} 전용${s.type} (${(s.h.priceManwon / 10000).toFixed(2)}억 · ${s.h.foundOn} 판정)\n` +
        `     내일: node scripts/build-singo-record.mjs --apt "${s.h.aptNm}" --type ${s.type} --kapt ${s.h.kaptCode} --publish\n` +
        `           → 그 다음 node scripts/singo-daily-build.mjs --also ${s.slug}`,
    );
}
console.log(
  `\n다음: 미리보기를 오너에게 보내 확정을 받습니다.\n` +
    `  · 제목을 고치면 → 그 빌더 args 에 --name 을 넣고 다시 돌립니다\n` +
    `  · 확정되면    → node scripts/confirm.mjs ${dailyLabel} --note "..."\n` +
    `  · 그 다음     → node scripts/deliver-set.mjs --set ${dailyLabel}\n` +
    `  · 카톡 문구   → node scripts/gen-kakao-caption.mjs --set ${dailyLabel} --areas "…"`,
);
process.exit(prevRun.status ?? 0);
