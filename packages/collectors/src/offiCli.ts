/**
 * 국토부 **오피스텔 매매** 실거래 수집 CLI (Actions 전용 — 네트워크·키 필요).
 *   MOLIT_API_KEY=xxx tsx src/offiCli.ts --codes 41117,11710 --months 202511,202512 [--out dir] [--probe md] [--force]
 *
 * 왜 놓았나 (2026-12-09) — 라온평당가 앱의 오피스텔 판정(오피스텔 라평 ÷ 아파트 역 라평)을
 * 오너가 지목한 단지로 시험하려는데, 위릿은 오피스텔 실거래를 한 번도 받아 본 적이 없다.
 * 세션 컨테이너는 data.go.kr 이 막혀 있으므로 Actions 가 받는다.
 *
 * 산출: <out>/{LAWD}-{YYYYMM}.json — 거래 원본 배열(해제 포함, canceled 표시).
 * 첫 수집의 원본 item 한 건과 태그 이름을 probe 에 남긴다 — 태그 이름은 추측이라 눈으로 대조한다.
 * ⚠️ '오피스텔 매매 신고 자료'는 아파트 매매와 **별도 활용신청**이다. 403 이면 승인부터 본다.
 */
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fetchPage } from "./sources/molit.js";
import { parseTotalCount, apiError } from "./parse/molit.js";

const CWD = process.env.INIT_CWD || process.cwd();
const EP = "https://apis.data.go.kr/1613000/RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
function tag(block: string, ...names: string[]): string {
  for (const n of names) {
    const m = block.match(new RegExp(`<${n}>\\s*([\\s\\S]*?)\\s*</${n}>`));
    if (m) return m[1].trim();
  }
  return "";
}
const num = (s: string) => {
  const n = Number(String(s).replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

export interface OffiTrade {
  offiNm: string; umdNm: string; jibun: string; sggCd: string; sggNm: string;
  area: number; priceManwon: number; floor: number; buildYear: number | null;
  date: string; dealingGbn: string; canceled: boolean;
}

export function parseOffi(xml: string): OffiTrade[] {
  const out: OffiTrade[] = [];
  for (const it of xml.match(/<item>[\s\S]*?<\/item>/g) ?? []) {
    const price = num(tag(it, "dealAmount", "거래금액"));
    const y = tag(it, "dealYear", "년"), mo = tag(it, "dealMonth", "월"), d = tag(it, "dealDay", "일");
    if (!Number.isFinite(price) || !y) continue;
    const by = num(tag(it, "buildYear", "건축년도"));
    out.push({
      offiNm: tag(it, "offiNm", "단지", "단지명"),
      umdNm: tag(it, "umdNm", "법정동"),
      jibun: tag(it, "jibun", "지번"),
      sggCd: tag(it, "sggCd", "지역코드"),
      sggNm: tag(it, "sggNm", "시군구"),
      area: num(tag(it, "excluUseAr", "전용면적")),
      priceManwon: price,
      floor: num(tag(it, "floor", "층")),
      buildYear: Number.isFinite(by) ? by : null,
      date: `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`,
      dealingGbn: tag(it, "dealingGbn", "거래유형"),
      canceled: tag(it, "cdealType", "해제여부") === "O",
    });
  }
  return out;
}

async function main() {
  const key = process.env.MOLIT_API_KEY;
  if (!key) { console.error("MOLIT_API_KEY 환경변수가 없습니다 (GitHub Secrets)."); process.exit(1); }
  const codes = (arg("codes") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const months = (arg("months") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!codes.length || !months.length) {
    console.error("사용법: --codes 41117,11710 --months 202511,202512 [--out dir] [--probe md] [--force]");
    process.exit(1);
  }
  const outDir = resolve(CWD, arg("out") ?? "data/datasets/molit-offi");
  const probePath = resolve(CWD, arg("probe") ?? "data/offi-probe.md");
  const force = process.argv.includes("--force");
  mkdirSync(outDir, { recursive: true });

  let ok = 0, skip = 0, failed = 0, total = 0, sample = "", sampleFrom = "";
  const fails: string[] = [];
  for (const code of codes) {
    for (const ym of months) {
      const outPath = join(outDir, `${code}-${ym}.json`);
      if (existsSync(outPath) && !force) { skip++; continue; }
      try {
        const first = await fetchPage(EP, key, code, ym, 1, 1000);
        const err = apiError(first);
        if (err) throw new Error(`API본문오류: ${err}`);
        const trades = parseOffi(first);
        const tc = parseTotalCount(first);
        for (let p = 2; p <= 20 && trades.length < tc; p++) {
          const b = parseOffi(await fetchPage(EP, key, code, ym, p, 1000));
          trades.push(...b);
          if (b.length < 1000) break;
        }
        if (!sample) {
          const m = first.match(/<item>[\s\S]*?<\/item>/);
          if (m) { sample = m[0]; sampleFrom = `${code} ${ym}`; }
        }
        writeFileSync(outPath, JSON.stringify({
          meta: {
            lawdCd: code, dealYmd: ym,
            source: "국토교통부 오피스텔 매매 신고 자료 (getRTMSDataSvcOffiTrade)",
            sourceUrl: "https://www.data.go.kr",
            collectedAt: new Date().toISOString().slice(0, 10),
            verified: true, totalCount: tc, count: trades.length,
            unit: { price: "만원", area: "㎡(전용)" },
            note: "해제 거래는 canceled=true 로 남긴다(계산에서 뺀다).",
          },
          trades,
        }, null, 1) + "\n");
        console.log(`✅ ${code} ${ym} — ${trades.length}건`);
        ok++; total += trades.length;
      } catch (e) {
        const reason = (e instanceof Error ? e.message : String(e)).split("\n")[0];
        console.error(`❌ ${code} ${ym}: ${reason}`);
        fails.push(`${code} ${ym}: ${reason}`);
        failed++;
      }
    }
  }
  const names = sample ? [...new Set([...sample.matchAll(/<([A-Za-z가-힣_][^>\s/]*)>/g)].map((m) => m[1]))].sort() : [];
  writeFileSync(probePath, [
    "# 오피스텔 매매 API — 수집 보고",
    "",
    `- 실행: ${new Date().toISOString().slice(0, 10)}`,
    `- 결과: 수집 ${ok} · 스킵 ${skip} · 실패 ${failed} · 거래 ${total.toLocaleString()}건`,
    "",
    ...(fails.length ? ["## 실패", "", ...fails.slice(0, 20).map((f) => `- ${f}`), ""] : []),
    ...(sample ? ["## 첫 item 원본 (" + sampleFrom + ")", "", "태그: " + names.join(" · "), "", "```xml", sample, "```", ""] : []),
  ].join("\n"));
  if (ok === 0 && failed > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
