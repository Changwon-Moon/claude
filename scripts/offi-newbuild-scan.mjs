#!/usr/bin/env node
/**
 * 신축 역세권 대단지 오피스텔 찾기 — offi-collect.yml 이 `scan=true` 일 때 부른다(2026-12-09 라온평당가 오너 요청).
 *
 *   ① 오피스텔 매매 실거래(data/datasets/molit-offi)에서 단지(시군구·법정동·지번) 후보를 모은다 — 준공 MIN_YEAR 이후
 *   ② 카카오 주소 검색으로 좌표·법정동코드(b_code)·본번/부번을 얻는다
 *   ③ 가장 가까운 역까지 직선거리(역 좌표 = data/geo/raon-subway-stations.csv) — MAX_DIST 안만 남긴다
 *   ④ 건축물대장 표제부(동별 호수·용도·사용승인일) → 호가 많은 곳만 전유부로 **오피스텔 호를 센다**
 *
 * 한계(보고서에도 적는다): 최근 수집 기간에 매매가 한 건도 없던 오피스텔은 후보에 안 든다.
 * 키: KAKAO_REST_KEY · DATA_GO_KR_API_KEY(건축물대장 — MOLIT_API_KEY 아님). 값은 절대 찍지 않는다.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { kakaoKey, reportMissingKey, searchAddr, sleep } from "./lib/kakao-geo.mjs";

const MIN_YEAR = Number(process.env.MIN_YEAR || 2011);
const MAX_DIST = Number(process.env.MAX_DIST || 300);
const DIR = "data/datasets/molit-offi";
const KEY = process.env.DATA_GO_KR_API_KEY || "";
const KK = kakaoKey();
if (!KK) { reportMissingKey(); process.exit(1); }
if (!KEY) { console.error("::error::DATA_GO_KR_API_KEY 가 없습니다"); process.exit(1); }

const SIDO = { "11": "서울특별시", "41": "경기도", "28": "인천광역시" };
const hav = (a, b, c, d) => {
  const R = 6371000, r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const stations = readFileSync("data/geo/raon-subway-stations.csv", "utf8").trim().split("\n").slice(1)
  .map((l) => l.split(",")).map(([name, line, lat, lng]) => ({ name, line, lat: +lat, lng: +lng }));

// ① 후보
const cand = new Map();
for (const f of readdirSync(DIR).filter((x) => x.endsWith(".json"))) {
  for (const t of JSON.parse(readFileSync(join(DIR, f), "utf8")).trades) {
    if (t.canceled || !t.jibun || !t.buildYear || t.buildYear < MIN_YEAR) continue;
    const k = `${t.sggCd}|${t.umdNm}|${t.jibun}`;
    const c = cand.get(k) ?? { sggCd: t.sggCd, sggNm: t.sggNm, umdNm: t.umdNm, jibun: t.jibun, names: {}, build: 0, n: 0, areas: {}, last: "" };
    c.names[t.offiNm] = (c.names[t.offiNm] ?? 0) + 1;
    c.build = Math.max(c.build, t.buildYear);
    c.n++;
    const a = Math.round(t.area);
    (c.areas[a] ??= []).push([t.date, t.priceManwon, t.floor]);
    if (t.date > c.last) c.last = t.date;
    cand.set(k, c);
  }
}
console.log(`후보(준공 ${MIN_YEAR}~): ${cand.size}곳`);

// ②③ 좌표·역 거리
const near = [];
let i = 0, miss = 0;
for (const c of cand.values()) {
  i++;
  const q = `${SIDO[c.sggCd.slice(0, 2)] ?? ""} ${c.sggNm} ${c.umdNm} ${c.jibun}`.trim();
  let doc = null;
  try {
    const docs = await searchAddr(KK, q);
    doc = docs.find((d) => d.address && String(d.address.b_code || "").slice(0, 4) === c.sggCd.slice(0, 4)) ?? null;
  } catch (e) { console.log(`❌ ${q}: ${String(e.message).slice(0, 80)}`); }
  await sleep(60);
  if (!doc) { miss++; continue; }
  const lat = +doc.y, lng = +doc.x;
  const st = stations.map((s) => ({ ...s, d: hav(lat, lng, s.lat, s.lng) })).sort((a, b) => a.d - b.d)[0];
  c.geo = { lat, lng, b_code: doc.address.b_code, bun: doc.address.main_address_no, ji: doc.address.sub_address_no || "0",
            mountain: doc.address.mountain_yn === "Y", address: doc.address.address_name, road: doc.road_address?.address_name ?? null };
  c.station = { name: st.name, line: st.line, dist: Math.round(st.d) };
  if (st.d <= MAX_DIST) near.push(c);
  if (i % 100 === 0) console.log(`  좌표 ${i}/${cand.size} · 역 ${MAX_DIST}m 안 ${near.length}곳`);
}
console.log(`좌표 못 찾음 ${miss}곳 · 역 ${MAX_DIST}m 안 ${near.length}곳`);

// ④ 건축물대장
const pad4 = (s) => String(s || "0").padStart(4, "0");
async function bld(op, c, page) {
  const g = c.geo;
  const url = `https://apis.data.go.kr/1613000/BldRgstHubService/${op}?serviceKey=${encodeURIComponent(decodeURIComponent(KEY))}`
    + `&sigunguCd=${g.b_code.slice(0, 5)}&bjdongCd=${g.b_code.slice(5, 10)}&platGbCd=${g.mountain ? 1 : 0}`
    + `&bun=${pad4(g.bun)}&ji=${pad4(g.ji)}&numOfRows=1000&pageNo=${page}&_type=json`;
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(url);
      const body = await r.text();
      if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS|SERVICE_KEY_IS_NOT_REGISTERED/.test(body)) throw new Error("일일 호출 한도 또는 키 미승인");
      const j = JSON.parse(body);
      const it = j?.response?.body?.items?.item ?? [];
      return { rows: Array.isArray(it) ? it : [it], total: Number(j?.response?.body?.totalCount ?? 0) };
    } catch (e) {
      if (k === 2) throw e;
      await sleep(1500);
    }
  }
}
const out = [];
for (const c of near) {
  try {
    const { rows } = await bld("getBrTitleInfo", c, 1);
    const title = rows.map((r) => ({ dong: r.dongNm, name: r.bldNm, main: r.mainPurpsCdNm, etc: r.etcPurps, ho: Number(r.hoCnt || 0),
      hh: Number(r.hhldCnt || 0), apr: String(r.useAprDay || ""), floors: Number(r.grndFlrCnt || 0), regstr: r.regstrKindCdNm }));
    const offiTitle = title.filter((r) => /오피스텔/.test(`${r.main} ${r.etc}`));
    const hoSum = title.reduce((s, r) => s + r.ho, 0);
    let units = null;
    if (offiTitle.length && hoSum >= 300) {
      const seen = new Set();
      let total = Infinity;
      for (let p = 1; p <= 40 && (p - 1) * 1000 < total; p++) {
        const res = await bld("getBrExposPubuseAreaInfo", c, p);
        total = res.total;
        for (const r of res.rows) {
          if (!String(r.exposPubuseGbCdNm || "").includes("전유")) continue;
          if (!/오피스텔/.test(`${r.mainPurpsCdNm || ""} ${r.etcPurps || ""}`)) continue;
          seen.add(`${r.dongNm || ""}|${r.hoNm || ""}`);
        }
        if (!res.rows.length) break;
      }
      units = seen.size;
    }
    out.push({ ...c, title, offiTitle: offiTitle.length, hoSum, units });
    console.log(`🏢 ${Object.keys(c.names)[0]} · ${c.station.name} ${c.station.dist}m · 표제부 호 ${hoSum} · 오피스텔 호 ${units ?? "-"}`);
  } catch (e) {
    out.push({ ...c, error: String(e.message || e).slice(0, 120) });
    console.log(`❌ 대장 ${Object.keys(c.names)[0]}: ${String(e.message).slice(0, 80)}`);
  }
  await sleep(150);
}
writeFileSync("data/offi-newbuild.json", JSON.stringify({
  made: new Date().toISOString().slice(0, 10),
  rule: { minYear: MIN_YEAR, maxDistM: MAX_DIST },
  source: "국토부 오피스텔 매매 실거래(후보) · 카카오 주소 좌표 · 건축물대장 표제부·전유공용면적(오피스텔 호 수)",
  candidates: cand.size, geocodeMiss: miss, nearCount: near.length,
  items: out,
}, null, 1) + "\n");
