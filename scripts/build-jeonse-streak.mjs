/**
 * 서울 아파트 매매·전세 **동반 78주 연속 상승** — 두 곡선을 나란히. streak-line@1.
 * 제목: "서울 아파트 매매도 전세도 / 나란히 78주 연속 상승" ('78주 연속' 레드)
 *
 * ── 데이터: 원자료에서 코드가 계산한다 (오보 0)
 * data/datasets/reb-weekly-index.json (부동산원 R-ONE 주간 매매·전세 지수)만 읽는다.
 * 서울 매매·전세 각 계열에서 **마지막 주까지 이어진 연속 상승 run**(전주比 상승)을 코드가 찾아
 * 두 국면의 **주별 누적 상승률** 곡선을 겹쳐 그린다. 주수·누적률·시작주는 전부 계산값 — 손으로 적은 숫자 0개.
 *
 * 실행: node scripts/build-jeonse-streak.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeRebCalendar } from "./lib/reb-week.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const d = JSON.parse(readFileSync(join(ROOT, "data/datasets/reb-weekly-index.json"), "utf8"));
const SEOUL = d.meta.seoulCode;

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

/* 시점키(YYYYWW) → 그 주 월요일 = 부동산원 기준일. 환산은 lib/reb-week.mjs 정본 (매매 카드와 동일) */
const cal = makeRebCalendar(Object.keys(d.mae[SEOUL]));
const mondayOf = (key) => cal.monday(key);
const weekLabel = (key) => cal.label(key);
const isoDate = (key) => cal.iso(key);

/* 각 계열의 '마지막 주까지 이어진 연속 상승 run' */
function currentRun(series, { allowEnded = false } = {}) {
  const ks = Object.keys(series).sort();
  const v = ks.map((k) => series[k]);
  const runs = [];
  /* 부동산원 발표 기준(소수 둘째 자리)으로 센다 — 0.00% 보합은 연속을 끊는다(매매 카드와 동일 교정 2026-09-24) */
  const pubRate = (i) => Math.round(((v[i] / v[i - 1] - 1) * 100) * 100) / 100;
  for (let i = 1; i < ks.length; ) {
    if (pubRate(i) > 0) { const base = i - 1; let j = i; while (j < ks.length && pubRate(j) > 0) j++; runs.push({ base, end: j - 1, weeks: (j - 1) - base }); i = j + 1; } else i++;
  }
  const last = ks.length - 1;
  let run = runs.find((r) => r.end === last);
  /* 2026-12-07: 매매가 94주에서 멈췄다(202649 −0.01%). 그 뒤엔 '마지막으로 끝난 구간'을 돌려준다 — ended 표시 */
  const ended = !run && allowEnded;
  if (ended) run = runs.at(-1);
  if (!run) throw new Error("마지막 주까지 이어진 상승 구간이 없다");
  const cumAt = (k) => (v[run.base + k] / v[run.base] - 1) * 100; // k=1..weeks
  return { ks, v, run, cumAt, cum: r2(cumAt(run.weeks)), ended, lastK: last - run.base };
}

const mae = currentRun(d.mae[SEOUL], { allowEnded: true });
const jeon = currentRun(d.jeonse[SEOUL]);
/* ── 갈림 국면(ENDED): 매매 연속 상승이 끊기고 전세만 이어질 때 ──
 * 같은 주 바닥에서 출발한 두 계열이 갈라진 것이 이야기다 — '동반' 제목은 더 이상 사실이 아니다.
 * x축은 전세 주수(N), 매매 곡선은 끊긴 뒤의 주까지 그려 '멈춘 자리'를 보여 준다. */
const ENDED = mae.ended;
if (ENDED && mae.ks[mae.run.base] !== jeon.ks[jeon.run.base]) throw new Error("매매가 멈췄는데 두 계열 바닥 주가 달라 갈림 프레임이 안 맞는다");
/** 끊긴 뒤 연속 하락 주수(발표 변동률 < 0). 보합이 끼면 0 — 그때는 '멈췄다'로 쓴다(2026-12-29) */
const MAE_DOWN = (() => {
  if (!ENDED) return 0;
  const { v, run } = mae, last = v.length - 1;
  let n = 0;
  while (last - n > run.end && Math.round(((v[last - n] / v[last - n - 1] - 1) * 100) * 100) / 100 < 0) n++;
  return n === last - run.end ? n : 0;
})();
const MAE_N = mae.run.weeks;                 // 매매 연속 상승 주수(끝난 기록)
/* 연속 '주수' = **발표 건수(관측 개수)** — 달력 주수로 세던 2026-09-07 방식은 오판(보도값 초과). */
const N = ENDED ? jeon.run.weeks : mae.run.weeks;
if (!ENDED && jeon.run.weeks !== N) throw new Error(`매매(${N})·전세(${jeon.run.weeks}) 연속 주수가 달라 '동반' 프레임이 안 맞는다 — 제목을 바꾼다`);
/* 신선도 경고(비차단) — 최신주가 오래 묵으면 수집이 밀린 것. 확정은 confirm.mjs 게이트가 막는다. */
{ const _latest = mae.ks[mae.ks.length - 1], _age = Math.floor((Date.now() - mondayOf(_latest).getTime()) / 86400000);
  if (_age > 10) console.warn(`⚠️  주간지수가 ${_age}일 묵었다(최신주 ${_latest}) — 수집(reb-weekly-collect)이 밀렸는지 확인. 카드가 옛 주수로 나갈 수 있다.`); }
const sameBottom = mae.ks[mae.run.base] === jeon.ks[jeon.run.base];
const startLabel = weekLabel(mae.ks[mae.run.base + 1]);
/* 뱃지·폴더 = 발행일(오늘, KST). '오늘의 이슈'라 데이터 기준일이 아니라 카드가 나가는 날짜를 쓴다.
   인자를 주면 그 날짜로 고정(재현/테스트용). 정기물이라 pixel-baselines 미등록 → 날짜 변동 OK. */
const kstToday = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const date = process.argv[2] || kstToday;

/* ── 좌표 (매매 카드와 동일 규격 상속) ── */
const RED = "#e5484d", COBALT = "#2e6bff", INK = "#141821", MUTE = "#9aa3af";
const AXIS_X = 95, RIGHT = 915, TOP = 70, BASE = 560, VB_H = 625;   // 리드 확대(좌우 꽉참)에 맞춰 그래프 높이 낮춤
const WMAX = N;
/* y축 상한은 데이터에 맞춰 여유를 둔다 — 끝점이 천장에 붙지 않게(매매 카드와 동일 교정 2026-09-07) */
const maeLastCum = r2(mae.cumAt(ENDED ? Math.min(N, mae.lastK) : mae.run.weeks));
const YMAX = Math.max(17, Math.ceil(Math.max(mae.cum, maeLastCum, jeon.cum) + 1.5));
const GRIDS = []; for (let g = 5; g < YMAX; g += 5) GRIDS.push(g);
const xw = (w) => r1(AXIS_X + ((w - 1) / (WMAX - 1)) * (RIGHT - AXIS_X));
const yp = (p) => r1(BASE - (p / YMAX) * (BASE - TOP));
const y0 = yp(0);

const curve = (o, upto = o.run.weeks) => { const pts = []; for (let k = 1; k <= upto; k++) pts.push(`${xw(k)},${yp(o.cumAt(k))}`); return pts; };
const MAE_UPTO = ENDED ? Math.min(N, mae.lastK) : mae.run.weeks;
const maeCurve = curve(mae, MAE_UPTO), jeonCurve = curve(jeon);

const grid = GRIDS.map((p) => ({ x1: AXIS_X, x2: RIGHT, y: yp(p) }));
const ylabels = [0, ...GRIDS].map((p) => ({ x: AXIS_X - 16, y: yp(p) + 9, text: `${p}` }));
const yunit = { x: AXIS_X - 16, y: TOP - 8, text: "(%)" };

const areas = [
  { points: `${jeonCurve.join(" ")} ${xw(N)},${y0} ${xw(1)},${y0}`, fill: COBALT, opacity: 0.07 },
  { points: `${maeCurve.join(" ")} ${xw(MAE_UPTO)},${y0} ${xw(1)},${y0}`, fill: RED, opacity: 0.09 },
];
const polylines = [
  { points: jeonCurve.join(" "), color: COBALT, width: 7 },
  { points: maeCurve.join(" "), color: RED, width: 8 },
];
const ex = xw(N);
const mx = xw(MAE_UPTO);
const mey = yp(ENDED ? maeLastCum : mae.cum), jey = yp(jeon.cum);
const dots = [
  { x: ex, y: jey, color: COBALT, r: 16 },
  { x: mx, y: mey, color: RED, r: 17 },
];
/* 끝점에서 두 값의 격차를 점선으로 잇는다(매매−전세 갭 = 동반 상승 속 매매 우위) */
const vmarks = ENDED ? [] : [
  { x: ex, y1: mey, y2: jey, color: MUTE },
];
/* 값은 범례가 든다 — 두 곡선이 같은 x 로 끝나 곡선 위엔 겹치지 않게 띄울 자리가 없다.
   (매매 카드 때 배운 것: 그래픽 위 라벨은 자리가 없으면 억지로 얹지 않는다) */
const vlabels = [];
const xlabels = [
  { x: AXIS_X, y: BASE + 46, text: "1주차", fill: MUTE, anchor: "start" }   /* y축 "0" 라벨과 겹침 방지(2026-09-07) */,
  { x: ex, y: BASE + 46, text: `${N}주`, fill: INK, anchor: "end" },
];
const maeEndLabel = weekLabel(mae.ks[mae.run.end]);
const legend = [
  ENDED
    ? { sx1: 118, sx2: 196, sy: 120, color: RED, tx: 214, ty: 110, text: `매매 ${MAE_N}주 +${mae.cum.toFixed(2)}%`, fill: INK, sub: `${startLabel} ~ ${maeEndLabel}${MAE_DOWN >= 2 ? "" : " (멈춤)"}`, sty: 156 }
    : { sx1: 118, sx2: 196, sy: 120, color: RED, tx: 214, ty: 110, text: `매매 +${mae.cum.toFixed(2)}%`, fill: INK, sub: `${startLabel} ~ 진행 중`, sty: 156 },
  { sx1: 118, sx2: 196, sy: 210, color: COBALT, tx: 214, ty: 200, text: ENDED ? `전세 ${N}주 +${jeon.cum.toFixed(2)}%` : `전세 +${jeon.cum.toFixed(2)}%`, fill: INK, sub: `${startLabel} ~ 진행 중`, sty: 246 },
];

/* 그래프 뒤 서울시 공식 로고(저장소 자산)를 옅게 배경으로 — 매매 카드와 동일 상속 */
const seoulHref = "data:image/svg+xml;base64," + readFileSync(join(ROOT, "data/assets/seoul/seoul-logo.svg")).toString("base64");
const LOGO_H = 300, LOGO_W = Math.round((LOGO_H * 306) / 329.88);
const bgImage = { href: seoulHref, x: Math.round(505 - LOGO_W / 2), y: 200, w: LOGO_W, h: LOGO_H, opacity: 0.08 };
/* 그래픽 안 계정 워터마크(BRAND 슬롯 C) */
const wm = { x: 150, y: 418, size: 40, text: "@wirit_note", fill: INK, opacity: 0.14, anchor: "start" };

const card = {
  template: "streak-line@1",
  date,
  badge: `오늘의 주요 부동산 이슈 (${date.replace(/-/g, ".")})`,
  // 1째줄 = 리드(본줄의 절반·진회색·가운데, 서울 로고 얹음), 2째줄 = 본 제목(크게).
  ...(ENDED
    ? { titleLead: { text: MAE_DOWN >= 2 ? `서울 아파트 매매는 ${MAE_DOWN}주째 하락` : `서울 아파트 매매는 ${MAE_N}주에서 멈췄다`, logo: { href: seoulHref } },
        title: `<span class="tl">전세는 <span class="hi">${N}주 연속</span> 상승</span>` }
    : { titleLead: { text: "서울 아파트 매매도 전세도", logo: { href: seoulHref } },
        title: `<span class="tl">나란히 <span class="hi">${N}주 연속</span> 상승</span>` }),
  chart: { vb: `0 0 1000 ${VB_H}`, bgImage, wm, base: { y: y0, x1: AXIS_X, x2: RIGHT }, grid, areas, ylabels, yunit, vmarks, polylines, dots, vlabels, xlabels, legend },
  note: ENDED ? (MAE_DOWN >= 2 ? `매매는 내려도, 전세는 <b>여전히</b> 오릅니다` : `매매는 숨 고르기, 전세는 <b>여전히</b> 오릅니다`) : `브레이크 없는 상승세, <b>언제까지</b> 지속될까요?`,
  source: { name: "한국부동산원 주간 아파트가격동향" },
};

const outDir = join(ROOT, "data/content", date);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "jeonse-streak.json"), JSON.stringify(card, null, 2) + "\n", "utf8");

console.log(`jeonse-streak (매매·전세 동반) — 원자료 계산 · 기준일 ${date}`);
if (ENDED) console.log(`   ⚡ 갈림 국면 — 매매 ${MAE_N}주로 멈춤(${maeEndLabel}까지, 최신 누적 +${maeLastCum}%) · 전세 ${N}주째 +${jeon.cum}%`);
console.log(`   매매 ${N}주(발표 기준) 누적 +${mae.cum}% · 전세 ${N}주 누적 +${jeon.cum}% · 관측 ${mae.run.weeks}건 · 시작 ${startLabel} · 같은주바닥 ${sameBottom}`);
