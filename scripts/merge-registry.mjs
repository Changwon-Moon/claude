/**
 * 등록 파일(sets.json·builders.json) 충돌을 라벨 기준으로 합친다.
 *
 * 신고가·청약 등 여러 대화가 하루에 같은 파일 끝에 항목을 더해 rebase 가 자주 충돌한다
 * (2026-12-30, 12-31 실제). 규칙: **원격 것을 그대로 두고, 내 커밋이 더하거나 고친 라벨만 얹는다.**
 * 같은 라벨을 양쪽이 고쳤으면 멈춘다 — 그건 사람이 봐야 한다.
 *
 *   git rebase origin/<브랜치>   # 충돌이 나면
 *   node scripts/merge-registry.mjs && GIT_EDITOR=true git rebase --continue
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const open = git("diff", "--name-only", "--diff-filter=U").trim().split("\n").filter(Boolean);
const KEY = { "data/review/sets.json": "sets", "data/review/builders.json": "builders" };
const other = open.filter((f) => !KEY[f]);
if (other.length) { console.error("❌ 등록 파일이 아닌 충돌이 있습니다 — 직접 볼 것:", other.join(", ")); process.exit(1); }
for (const f of open) {
  const k = KEY[f], at = (n) => JSON.parse(git("show", `:${n}:${f}`));          // 1=공통 조상 2=원격 3=내 커밋
  const [base, remote, mine] = [at(1), at(2), at(3)];
  const s = JSON.stringify, by = (d) => new Map(d[k].map((x) => [x.label, x]));
  const [B, R, M] = [by(base), by(remote), by(mine)];
  const changed = [...M].filter(([l, x]) => s(B.get(l)) !== s(x));
  for (const [l, x] of changed) {
    if (R.has(l) && s(R.get(l)) !== s(B.get(l)) && s(R.get(l)) !== s(x)) { console.error(`❌ 양쪽이 같은 항목을 고쳤습니다: ${l}`); process.exit(1); }
    const i = remote[k].findIndex((y) => y.label === l);
    if (i >= 0) remote[k][i] = x; else remote[k].push(x);
  }
  writeFileSync(f, JSON.stringify(remote, null, 2) + "\n");
  git("add", f);
  console.log(`✓ ${f} — 원격 ${R.size}개 유지, 내 항목 ${changed.map(([l]) => l).join(", ")}`);
}
