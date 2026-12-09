#!/usr/bin/env node
/**
 * 오피스텔 단지 이름 → 좌표 (카카오 키워드 검색). offi-collect.yml 이 부른다.
 *   node scripts/offi-geo.mjs "광교 에듀하임1309|힐스테이트 평촌 더퍼스트" [--out data/offi-geo.json]
 *
 * 키워드 검색 결과는 **후보 5개를 전부** 남긴다 — 이름만으로 고르면 엉뚱한 곳이 잡힐 수 있어
 * (kakao-geo.mjs ① 폴백 없음), 어느 후보를 쓸지는 사람이 주소를 보고 고른다.
 */
import { writeFileSync } from "node:fs";
import { kakaoKey, reportMissingKey, searchKeyword, sleep } from "./lib/kakao-geo.mjs";

const names = (process.argv[2] || "").split("|").map((s) => s.trim()).filter(Boolean);
const oi = process.argv.indexOf("--out");
const out = oi > 0 ? process.argv[oi + 1] : "data/offi-geo.json";
const key = kakaoKey();
if (!key) { reportMissingKey(); process.exit(0); }
const res = {};
for (const n of names) {
  try {
    const docs = await searchKeyword(key, n);
    res[n] = docs.map((d) => ({ place: d.place_name, category: d.category_name, address: d.address_name,
      road: d.road_address_name, lat: Number(d.y), lng: Number(d.x) }));
    console.log(`📍 ${n} → ${docs.length}곳 (${docs[0] ? docs[0].place_name + " · " + docs[0].address_name : "없음"})`);
  } catch (e) {
    res[n] = { error: String(e.message || e).slice(0, 160) };
    console.log(`❌ ${n}: ${res[n].error}`);
  }
  await sleep(200);
}
writeFileSync(out, JSON.stringify({ made: new Date().toISOString().slice(0, 10), source: "카카오 로컬 키워드 검색", results: res }, null, 1) + "\n");
