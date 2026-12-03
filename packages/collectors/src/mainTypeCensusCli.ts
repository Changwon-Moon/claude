/**
 * 🧩 주력 타입 정하기 — **거래량 최다 타입** (2026-12-03 오너 선택)
 *
 * 오너: 「59·84 없는 대상단지 95개 중에서 가장 세대수가 많은 타입 1개씩 선정하고, 최종 리포트 대상에 포함」.
 * 처음엔 건축물대장(호별 전유면적)으로 세대수를 셌는데, 대장은 **필지(동)별**로 나뉘어 있어
 * 지번 하나로는 단지 전체가 안 잡혔다(압구정현대 3,130세대 중 14호). 오너가 「거래량 최다 타입」을 골랐다 —
 * 세대수가 많은 타입이 거래도 많고, 95곳 전부를 하루 안에 정할 수 있다.
 *
 * ── 하는 일
 *   대기열(data/apt-main-type-queue.txt)의 단지가 있는 구만, 기준선(2020-01)부터 지난달까지
 *   **그 구의 그 달 전체 거래**를 받아 명부 매칭(이름·지번 상호검사, universeIndex)으로 단지를 가리고,
 *   전용면적(±0.6㎡ 묶음)별 **중개거래 건수**를 센다. 건수가 가장 많은 면적이 주력 타입이다.
 *
 * ── 쓰는 것
 *   data/datasets/apt-main-type/{kapt}.json — main(주력)·groups(면적별 건수)·tradeJibun(국토부가 적는 지번)
 *   ⚠️ `jibun` 칸에는 **실거래 자료가 실제로 적는 지번**을 넣는다 — 판정이 그 지번으로 거래를 알아본다.
 *   ⚠️ 59·84 띠 거래가 한 건이라도 있으면 has5984=true — 그 단지는 이미 59·84 로 판정되므로 등록부가 뺀다.
 *
 * ── 호출량: 구 × 개월(약 35 × 83 ≈ 2,900회). 운영계정 하루 한도(1,000,000) 안이다.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fetchAptTradesMonth } from "./sources/molit.js";
import { validTrades, explainApiError } from "./parse/molit.js";
import { BASELINE_FROM } from "./parse/singo.js";
import { buildUniverseLookup } from "./universeIndex.js";
import { monthRange } from "./sources/singoRegions.js";

const CWD = process.env.INIT_CWD || process.cwd();
const R = (p: string) => resolve(CWD, p);
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const band = (a: number) => (a >= 56 && a <= 62) || (a >= 82 && a <= 85.5);

function prevMonth(d: Date): string {
  const k = new Date(d.getTime() + 9 * 3600 * 1000);
  let y = k.getUTCFullYear();
  let m = k.getUTCMonth(); // 0-based → 지난달
  if (m === 0) { y -= 1; m = 12; }
  return `${y}${String(m).padStart(2, "0")}`;
}

async function main() {
  const key = process.env.MOLIT_API_KEY || process.env.DATA_GO_KR_API_KEY;
  if (!key) { console.error("::error::MOLIT_API_KEY 가 없습니다"); process.exit(1); }
  const look = buildUniverseLookup();
  if (!look) { console.error("::error::명부(apt-universe.json)가 없습니다"); process.exit(1); }

  const qPath = R(arg("queue") ?? "data/apt-main-type-queue.txt");
  const want = new Set<string>();
  for (const line of readFileSync(qPath, "utf8").split("\n")) {
    const m = line.match(/kapt=(A\d+)/);
    if (m && !line.trim().startsWith("#")) want.add(m[1]);
  }
  const uni = JSON.parse(readFileSync(R("data/datasets/apt-universe.json"), "utf8")).items as {
    kaptCode: string; kaptName: string; lawdCd: string; gu: string; umd: string; hhld: number;
  }[];
  const targets = uni.filter((u) => want.has(u.kaptCode));
  const gus = [...new Set(targets.map((t) => t.lawdCd))].sort();
  const months = monthRange(arg("from") ?? BASELINE_FROM, arg("to") ?? prevMonth(new Date()));
  console.log(`🧩 주력 타입(거래량) — 단지 ${targets.length}곳 · 구 ${gus.length}곳 × ${months.length}개월 = 약 ${gus.length * months.length}회`);

  /* kapt → 면적 → { n, jibun 빈도 } */
  type Acc = { areas: Map<number, number>; jibuns: Map<string, number>; total: number; last: string };
  const acc = new Map<string, Acc>();
  for (const t of targets) acc.set(t.kaptCode, { areas: new Map(), jibuns: new Map(), total: 0, last: "" });

  let calls = 0, fails = 0, streak = 0;
  for (const lawdCd of gus) {
    for (const ym of months) {
      let ok = false;
      for (let tries = 0; tries < 3 && !ok; tries++) {
        try {
          const raw = await fetchAptTradesMonth(lawdCd, ym, key);
          calls++; streak = 0; ok = true;
          for (const t of validTrades(raw)) {
            if (t.dealingGbn === "직거래") continue;
            const u = look(lawdCd, t.umdNm, t.aptNm, t.jibun);
            if (!u || !want.has(u.kaptCode)) continue;
            const a = acc.get(u.kaptCode)!;
            const area = Math.round(t.area * 100) / 100;
            a.areas.set(area, (a.areas.get(area) ?? 0) + 1);
            if (t.jibun) a.jibuns.set(String(t.jibun), (a.jibuns.get(String(t.jibun)) ?? 0) + 1);
            a.total++;
            if (t.date > a.last) a.last = t.date;
          }
        } catch (e) {
          calls++; fails++; streak++;
          console.error(`⚠️ ${lawdCd} ${ym}: ${explainApiError(e instanceof Error ? e.message : String(e)).slice(0, 140)}`);
          if (streak >= 6) {
            console.error("⛔ 연속 실패 6회 — 문이 닫혔습니다. 받은 데까지만 쓰지 않고 접습니다(부분 집계는 틀린 주력 타입을 만든다).");
            process.exit(1);
          }
          await new Promise((r) => setTimeout(r, 20_000));
        }
      }
      if (!ok) {
        console.error(`⛔ ${lawdCd} ${ym} 를 끝내 못 받았습니다 — 부분 집계로 정하지 않고 접습니다.`);
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    console.log(`· ${lawdCd} ${months.length}개월 완료 (누적 호출 ${calls})`);
  }

  const outDir = R("data/datasets/apt-main-type");
  mkdirSync(outDir, { recursive: true });
  let wrote = 0, none = 0, has = 0;
  const lines: string[] = [];
  for (const t of targets) {
    const a = acc.get(t.kaptCode)!;
    /* ±0.6㎡ 이웃 면적을 한 타입으로 묶는다(같은 타입의 소수점 표기 흔들림) */
    const groups: { exclusive: number; trades: number; members: number[] }[] = [];
    for (const [area, n] of [...a.areas.entries()].sort((x, y) => y[1] - x[1])) {
      const g = groups.find((x) => Math.abs(x.exclusive - area) <= 0.6);
      if (g) { g.trades += n; g.members.push(area); } else groups.push({ exclusive: area, trades: n, members: [area] });
    }
    groups.sort((x, y) => y.trades - x.trades || x.exclusive - y.exclusive);
    if (!groups.length) { none++; lines.push(`❔ ${t.gu} ${t.kaptName} — ${months[0]}~ 중개거래 0건 · 정하지 않음`); continue; }
    const main = groups[0];
    const has5984 = groups.some((g) => band(g.exclusive));
    if (has5984) has++;
    const jib = [...a.jibuns.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "";
    const p = join(outDir, `${t.kaptCode}.json`);
    const prev = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
    writeFileSync(p, JSON.stringify({
      kaptCode: t.kaptCode, kaptName: t.kaptName, gu: t.gu, umd: t.umd, hhld: t.hhld,
      basis: "trades",
      jibun: jib,
      has5984,
      main: { exclusive: main.exclusive, trades: main.trades, type: String(Math.round(main.exclusive)) },
      groups: groups.map((g) => ({ exclusive: g.exclusive, trades: g.trades })),
      totalTrades: a.total,
      period: `${months[0]}~${months[months.length - 1]}`,
      lastTrade: a.last,
      ...(prev?.groups && prev?.basis !== "trades" ? { ledgerSample: { jibun: prev.jibun, groups: prev.groups, note: "건축물대장 한 필지 표본(단지 전체 아님) — 참고용" } } : {}),
      source: "국토교통부 아파트 매매 실거래가 — 명부 매칭(이름·지번 상호검사)된 중개거래를 전용면적별로 셌다",
      note: "오너 2026-12-03 「59·84 없는 대상 단지는 세대수가 가장 많은 타입 1개씩」 → 대장이 필지별이라 「거래량 최다 타입」으로(오너 선택). "
          + "has5984=true 면 59·84 로 이미 판정되는 단지라 등록부에서 뺀다.",
    }, null, 2) + "\n", "utf8");
    wrote++;
    lines.push(`${has5984 ? "⚠️" : "✅"} ${t.gu} ${t.kaptName} — 주력 전용 ${main.exclusive}㎡ (${main.trades}건/${a.total}건)${has5984 ? " · 59·84 거래도 있음 → 제외" : ""} · 지번 ${jib}`);
  }
  const summary = `주력 타입: 정함 ${wrote - has} · 59·84 있어 제외 ${has} · 거래 0건 ${none} · 호출 ${calls}(실패 ${fails})`;
  console.log(summary);
  writeFileSync(R("data/apt-main-type-last.md"),
    `# 주력 타입(거래량) — 마지막 실행\n\n- 시각(UTC): ${new Date().toISOString()}\n- ${summary}\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`, "utf8");
}

main().catch((e) => { console.error(`::error::${String(e?.message ?? e)}`); process.exit(1); });
