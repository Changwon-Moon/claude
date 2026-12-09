#!/usr/bin/env node
/**
 * 오피스텔 스캔 보완 — 건축물대장 표제부가 0줄로 온 단지를 다른 지번으로 다시 찾는다(2026-12-09).
 *
 * 왜: 실거래 신고 지번과 대장이 올라간 대지 지번이 다른 단지가 있다(supplyAreaCli 의 서초포레스타2단지와 같은 일).
 *   첫 스캔에서 600곳 중 41곳이 0줄 → 호수 0 → 목록에서 조용히 빠졌다(래미안 용산 더 센트럴).
 * 어떻게: ① 도로명 주소로 카카오 주소 검색 → 거기 붙은 지번 ② 같은 본번의 부번 0 ③ 대지구분 산(1)
 *   어느 것도 안 되면 빼지 않고 `titleMissing: true` 로 남긴다 — 목록에 「호수 미확인」으로 나온다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { kakaoKey, searchAddr, sleep } from "./lib/kakao-geo.mjs";

const KEY = process.env.DATA_GO_KR_API_KEY || "";
const KK = kakaoKey();
if (!KEY || !KK) { console.error("::error::DATA_GO_KR_API_KEY / KAKAO_REST_KEY 필요"); process.exit(1); }
const F = "data/offi-newbuild.json";
const d = JSON.parse(readFileSync(F, "utf8"));
const pad4 = (s) => String(s || "0").padStart(4, "0");

async function title(b_code, bun, ji, plat) {
  const url = `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?serviceKey=${encodeURIComponent(decodeURIComponent(KEY))}`
    + `&sigunguCd=${b_code.slice(0, 5)}&bjdongCd=${b_code.slice(5, 10)}&platGbCd=${plat}&bun=${pad4(bun)}&ji=${pad4(ji)}&numOfRows=100&pageNo=1&_type=json`;
  for (let k = 0; k < 3; k++) {
    try {
      const body = await (await fetch(url)).text();
      const j = JSON.parse(body);
      const it = j?.response?.body?.items?.item ?? [];
      return Array.isArray(it) ? it : [it];
    } catch { await sleep(1500); }
  }
  return [];
}

let fixed = 0, still = 0;
for (const x of d.items) {
  if (x.title && x.title.length && !x.error) continue;
  const g = x.geo;
  const tries = [];
  if (g.road) {
    try {
      for (const doc of await searchAddr(KK, g.road)) {
        const a = doc.address;
        if (a?.b_code) tries.push({ b: a.b_code, bun: a.main_address_no, ji: a.sub_address_no || "0", plat: a.mountain_yn === "Y" ? 1 : 0, via: `도로명→${a.address_name}` });
      }
    } catch {}
    await sleep(80);
  }
  tries.push({ b: g.b_code, bun: g.bun, ji: "0", plat: 0, via: "부번 0" });
  tries.push({ b: g.b_code, bun: g.bun, ji: g.ji, plat: 1, via: "대지구분 산" });
  tries.push({ b: g.b_code, bun: g.bun, ji: g.ji, plat: 0, via: "같은 지번 다시" });
  let rows = [], via = null;
  const seen = new Set();
  for (const t of tries) {
    const k = `${t.b}|${t.bun}|${t.ji}|${t.plat}`;
    if (seen.has(k)) continue;
    seen.add(k);
    rows = await title(t.b, t.bun, t.ji, t.plat);
    await sleep(120);
    if (rows.length) { via = t.via; break; }
  }
  if (rows.length) {
    x.title = rows.map((r) => ({ dong: r.dongNm, name: r.bldNm, main: r.mainPurpsCdNm, etc: r.etcPurps, ho: Number(r.hoCnt || 0),
      hh: Number(r.hhldCnt || 0), apr: String(r.useAprDay || ""), floors: Number(r.grndFlrCnt || 0), regstr: r.regstrKindCdNm }));
    x.offiTitle = x.title.filter((r) => /오피스텔/.test(`${r.main} ${r.etc}`)).length;
    x.hoSum = x.title.reduce((s, r) => s + r.ho, 0);
    const ys = x.title.map((r) => Number(r.apr.slice(0, 4))).filter((y) => y > 1900);
    if (!x.build && ys.length) x.build = Math.max(...ys);
    x.titleVia = via;
    delete x.error;
    fixed++;
    console.log(`✅ ${Object.keys(x.names)[0]} — ${via} · 호 ${x.hoSum}`);
  } else {
    x.titleMissing = true;
    still++;
    console.log(`⚠️ ${Object.keys(x.names)[0]} — 대장 못 찾음(목록에 「호수 미확인」으로)`);
  }
}
d.titleRetry = { fixed, still, at: new Date().toISOString().slice(0, 10) };
writeFileSync(F, JSON.stringify(d, null, 1) + "\n");
console.log(`보완 ${fixed} · 여전히 미확인 ${still}`);
