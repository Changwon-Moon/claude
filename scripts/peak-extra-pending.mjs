#!/usr/bin/env node
/**
 * 🧩 주력 타입 몫의 최고가 인덱스가 남았나 (2026-12-03)
 *
 * 최고가 인덱스는 「59·84 다 채움(_progress.complete)」이면 쉬었다. 그런데 주력 타입
 * (59·84 없는 단지의 거래량 최다 타입)이 등록되면 그 구는 주력 타입 몫을 기준선부터 다시 받아야 한다.
 * 그 일이 남았는지를 여기서 잰다 — 남았으면 "yes", 아니면 "no".
 *
 * 기준은 수집기(molitPeakCli)와 같다: 구마다 등록 묶음 서명(kapt:type 정렬)이 인덱스 meta.extraSig 와 같고
 * extraDoneMonths 가 기준선(202001)부터 지난달까지 다 있어야 끝난 것이다.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
const dir = "data/datasets/apt-main-type";
if (!existsSync(dir)) { console.log("no"); process.exit(0); }
const uni = JSON.parse(readFileSync("data/datasets/apt-universe.json", "utf8")).items;
const byK = new Map(uni.map((u) => [u.kaptCode, u]));
const byGu = new Map();
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
  const d = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
  if (d.has5984 || d.basis !== "trades" || !d.main?.exclusive || !d.jibun) continue;
  const u = byK.get(d.kaptCode); if (!u) continue;
  if (!byGu.has(u.lawdCd)) byGu.set(u.lawdCd, []);
  byGu.get(u.lawdCd).push(`${d.kaptCode}:${d.main.type}`);
}
const now = new Date(Date.now() + 9 * 3600e3);
let y = now.getUTCFullYear(), m = now.getUTCMonth(); if (m === 0) { y--; m = 12; }
const last = `${y}${String(m).padStart(2, "0")}`;
const months = []; for (let yy = 2020, mm = 1; `${yy}${String(mm).padStart(2, "0")}` <= last; mm === 12 ? (yy++, mm = 1) : mm++) months.push(`${yy}${String(mm).padStart(2, "0")}`);
let pending = 0;
for (const [lc, xs] of byGu) {
  const p = `data/datasets/molit-peak/${lc}.json`;
  if (!existsSync(p)) { pending++; continue; }
  const meta = JSON.parse(readFileSync(p, "utf8")).meta;
  const sig = xs.sort().join(",");
  const done = new Set(meta.extraDoneMonths ?? []);
  if (meta.extraSig !== sig || !months.every((x) => done.has(x))) pending++;
}
console.error(`주력 타입 구 ${byGu.size}곳 중 남은 곳 ${pending}`);
console.log(pending ? "yes" : "no");
