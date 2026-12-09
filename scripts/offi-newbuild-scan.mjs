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
// 걸러낼 급지 — 그 역 아파트 역 라평(라온평당가 실거래 참고값)이 이 값 이상인 역만(오너 2026-12-09: 4,500)
const MIN_LEVEL = Number(process.env.MIN_LEVEL || 0);
const LEVEL = JSON.parse(readFileSync("data/geo/raon-station-level.json", "utf8"));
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
    // 준공연도가 비어 오는 단지가 있다(송파 파크하비오 318건 전부 0) — 빼지 않고 건축물대장 사용승인일로 판정한다
    if (t.canceled || !t.jibun || (t.buildYear && t.buildYear < MIN_YEAR)) continue;
    const k = `${t.sggCd}|${t.umdNm}|${t.jibun}`;
    const c = cand.get(k) ?? { sggCd: t.sggCd, sggNm: t.sggNm, umdNm: t.umdNm, jibun: t.jibun, names: {}, build: 0, n: 0, areas: {}, last: "" };
    c.names[t.offiNm] = (c.names[t.offiNm] ?? 0) + 1;
    c.build = Math.max(c.build, t.buildYear || 0);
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
  // 급지 = 반경 안에서 가장 가까운 「역 라평이 있는 역」(역 라평 표의 좌표 — 역 목록 csv 에 없는 새 역도 있다: 다산·강일·하남시청 …)
  const lvAll = Object.entries(LEVEL).map(([name, v]) => ({ name, level: v.level, d: hav(lat, lng, v.lat, v.lng) }))
    .sort((a, b) => a.d - b.d);
  const lvSt = lvAll[0];
  c.geo = { lat, lng, b_code: doc.address.b_code, bun: doc.address.main_address_no, ji: doc.address.sub_address_no || "0",
            mountain: doc.address.mountain_yn === "Y", address: doc.address.address_name, road: doc.road_address?.address_name ?? null };
  c.station = { name: lvSt.name, dist: Math.round(lvSt.d), level: lvSt.level,
                nearest: { name: st.name, line: st.line, dist: Math.round(Math.min(st.d, lvSt.d)) } };
  if (lvSt.d <= MAX_DIST && lvSt.level >= MIN_LEVEL) near.push(c);
  else if (st.d <= MAX_DIST && lvSt.d > MAX_DIST && lvSt.d <= 1500 && lvSt.level >= MIN_LEVEL) {
    // 역은 반경 안에 있는데 그 역에 역 라평이 없다(마곡나루·역삼·문정처럼 아파트가 적은 업무지구 역).
    // 빼지 않고, 1.5km 안 가장 가까운 「역 라평 있는 역」을 급지 참고로 붙여 표시한다(오너 확인용).
    c.station = { name: st.name, dist: Math.round(st.d), level: null, noLevel: true,
                  ref: { name: lvSt.name, dist: Math.round(lvSt.d), level: lvSt.level } };
    near.push(c);
  }
  if (i % 100 === 0) console.log(`  좌표 ${i}/${cand.size} · 역 ${MAX_DIST}m 안 ${near.length}곳`);
}
console.log(`좌표 못 찾음 ${miss}곳 · 역 ${MAX_DIST}m 안 · 역 라평 ${MIN_LEVEL} 이상 ${near.length}곳`);

// ④ 건축물대장
const pad4 = (s) => String(s || "0").padStart(4, "0");
async function bld(op, c, page, rows = 1000) {
  const g = c.geo;
  const url = `https://apis.data.go.kr/1613000/BldRgstHubService/${op}?serviceKey=${encodeURIComponent(decodeURIComponent(KEY))}`
    + `&sigunguCd=${g.b_code.slice(0, 5)}&bjdongCd=${g.b_code.slice(5, 10)}&platGbCd=${g.mountain ? 1 : 0}`
    + `&bun=${pad4(g.bun)}&ji=${pad4(g.ji)}&numOfRows=${rows}&pageNo=${page}&_type=json`;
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
    const aprYears = (offiTitle.length ? offiTitle : title).map((r) => Number(r.apr.slice(0, 4))).filter((y) => y > 1900);
    const aprYear = aprYears.length ? Math.max(...aprYears) : null;
    if (!c.build && aprYear) c.build = aprYear;
    if (c.build && c.build < MIN_YEAR) continue;   // 실거래에 준공연도가 없던 단지 — 대장 사용승인일로 거른다
    let units = null;
    let rowsGot = 0, rowsTotal = 0;
    // 실 수는 단지 개요(네이버)에 이미 있다 — 오너가 거기서 확인한다(2026-12-09). 표제부 호 합계로 넉넉하게만 거른다.
    //   전유부로 정확히 세는 것은 COUNT_UNITS=1 일 때만(호출이 수천 번 든다).
    if (process.env.COUNT_UNITS === "1" && offiTitle.length && hoSum >= 500) {   // 호 합이 500 미만이면 오피스텔이 500실일 수 없다
      const seen = new Set();
      // ⚠️ 한 쪽에 몇 줄이 오는지는 API 가 정한다(1000을 청해도 100이 올 때가 있다) — 받은 줄 수로 끝을 판단한다.
      //    (2026-12-09 첫 실행: 쪽 수를 1000줄 기준으로 셈해 마곡나루역보타닉 1,547호를 148호로 셌다)
      //    2차 실행: numOfRows=1000 을 청하면 100줄만 주면서 쪽 번호는 1000줄 기준으로 넘겨 **10줄에 1줄만** 받았다.
      //    → 첫 쪽에서 실제로 온 줄 수를 쪽 크기로 삼아 그 크기로 다시 청한다.
      const first = await bld("getBrExposPubuseAreaInfo", c, 1, 1000);
      rowsTotal = first.total;
      const size = first.rows.length >= 1000 || first.rows.length >= rowsTotal ? 1000 : Math.max(first.rows.length, 1);
      for (let p = 1; p <= 1000; p++) {
        const res = p === 1 && size === 1000 ? first : await bld("getBrExposPubuseAreaInfo", c, p, size);
        rowsGot += res.rows.length;
        for (const r of res.rows) {
          if (!String(r.exposPubuseGbCdNm || "").includes("전유")) continue;
          if (!/오피스텔/.test(`${r.mainPurpsCdNm || ""} ${r.etcPurps || ""}`)) continue;
          seen.add(`${r.dongNm || ""}|${r.hoNm || ""}`);
        }
        if (!res.rows.length || rowsGot >= rowsTotal) break;
        await sleep(40);
      }
      units = seen.size;
      if (rowsGot < rowsTotal) console.log(`  ⚠️ 줄 ${rowsGot}/${rowsTotal} 만 받음 — 호 수가 모자랄 수 있음`);
    }
    out.push({ ...c, title, offiTitle: offiTitle.length, hoSum, units, rowsGot, rowsTotal });
    console.log(`🏢 ${Object.keys(c.names)[0]} · ${c.station.name} ${c.station.dist}m · 표제부 호 ${hoSum} · 오피스텔 호 ${units ?? "-"}`);
  } catch (e) {
    out.push({ ...c, error: String(e.message || e).slice(0, 120) });
    console.log(`❌ 대장 ${Object.keys(c.names)[0]}: ${String(e.message).slice(0, 80)}`);
  }
  await sleep(150);
}
writeFileSync("data/offi-newbuild.json", JSON.stringify({
  made: new Date().toISOString().slice(0, 10),
  rule: { minYear: MIN_YEAR, maxDistM: MAX_DIST, minStationLevel: MIN_LEVEL },
  source: "국토부 오피스텔 매매 실거래(후보) · 카카오 주소 좌표 · 건축물대장 표제부·전유공용면적(오피스텔 호 수)",
  candidates: cand.size, geocodeMiss: miss, nearCount: near.length,
  items: out,
}, null, 1) + "\n");
