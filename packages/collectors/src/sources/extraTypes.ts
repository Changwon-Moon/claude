/**
 * 🧩 주력 타입 등록부 읽기 (2026-12-03)
 *
 * `data/datasets/apt-main-type/{kapt}.json` — 59·84 가 없는 대상 단지의 **세대수 최다 타입**
 * (건축물대장 호별 전유면적을 센 결과, `collect-supply-area --count-units`).
 * 명부(apt-universe)에서 구·법정동을 붙여 `setExtraTypes` 에 넣을 모양으로 돌려준다.
 *
 * ⚠️ `has5984: true` 인 단지는 뺀다 — 그 단지는 59·84 로 이미 판정된다.
 * ⚠️ 명부에 없는 단지도 뺀다 — 1,000세대 이상 명부가 대상의 정본이다.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtraType } from "../parse/singo.js";

export function loadExtraTypes(root: string): ExtraType[] {
  const dir = join(root, "data/datasets/apt-main-type");
  const uniPath = join(root, "data/datasets/apt-universe.json");
  if (!existsSync(dir) || !existsSync(uniPath)) return [];
  const uni = JSON.parse(readFileSync(uniPath, "utf8")) as { items: { kaptCode: string; lawdCd: string; umd: string }[] };
  const byKapt = new Map(uni.items.map((u) => [u.kaptCode, u]));
  const out: ExtraType[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    try {
      const d = JSON.parse(readFileSync(join(dir, f), "utf8"));
      if (d.has5984) continue;
      if (d.basis !== "trades") continue; // 거래량으로 정한 것만(오너 2026-12-03 선택) — 대장 한 필지 표본은 단지 전체가 아니다
      const u = byKapt.get(d.kaptCode);
      if (!u || !d.main?.exclusive || !d.jibun) continue;
      out.push({ lawdCd: u.lawdCd, umd: u.umd, jibun: String(d.jibun), exclusive: Number(d.main.exclusive), type: String(d.main.type), kaptCode: d.kaptCode });
    } catch { /* 깨진 파일은 건너뛴다 — 등록부 한 칸이 배관 전체를 멈추면 안 된다 */ }
  }
  return out;
}

/** 그 구의 주력 타입 묶음을 한 줄로 — 묶음이 바뀌면 역대 기록을 다시 채워야 한다 */
export function extraSignature(xs: ExtraType[]): string {
  return xs.map((x) => `${x.kaptCode}:${x.type}`).sort().join(",");
}
