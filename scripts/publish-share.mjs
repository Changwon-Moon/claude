/**
 * 확정한 신고가 묶음을 **카톡 공유 페이지**에 올린다 (오너 2027-01-01).
 *
 *   node scripts/publish-share.mjs --set singo-daily-2027-01-01 [--dry]
 *
 * 먼저 `deliver-set.mjs --set` 이 끝나 있어야 한다 — 거기서 나온 JPG 를 **그대로** 쓴다(다시 안 그린다).
 * 공유 페이지(wirit-share 워커)는 관제탑과 별개다. 관제탑 배포는 카드 전량을 다시 그려 40분 넘게 걸린다.
 *
 * 올리는 길: 임시 폴더에 그날 것만 담아 `wirit-share` 브랜치를 **커밋 하나로 갈아 끼운다**
 *           → 그 브랜치의 워크플로가 Cloudflare 에 게시하고 실제 주소까지 확인한다.
 * 토큰은 환경변수 WIRIT_GH_PAT 에서만 읽고, 명령 출력에는 남기지 않는다.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, copyFileSync, existsSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = (p) => join(ROOT, p);
const argv = process.argv.slice(2);
const LABEL = argv[argv.indexOf("--set") + 1];
const DRY = argv.includes("--dry");
const die = (m) => { console.error(`⛔ ${m}`); process.exit(1); };
if (!argv.includes("--set") || !LABEL) die("--set <세트 라벨> 이 필요합니다.");

const set = JSON.parse(readFileSync(P("data/review/sets.json"), "utf8")).sets.find((s) => s.label === LABEL);
if (!set) die(`세트가 없습니다: ${LABEL}`);
if (!String(set.state).includes("확정")) die(`아직 확정 전입니다(${set.state}) — 공유 페이지에는 확정본만 올립니다.`);
const date = /(\d{4}-\d{2}-\d{2})$/.exec(LABEL)?.[1] ?? die("세트 라벨에서 날짜를 못 읽었습니다.");

const src = P(`data/out/_deliver/${LABEL}`);
const jpgs = existsSync(src) ? readdirSync(src).filter((f) => f.endsWith(".jpg")).sort() : [];
if (jpgs.length !== set.cards.length) die(`JPG ${jpgs.length}장 ≠ 세트 ${set.cards.length}장 — deliver-set 을 먼저 돌리세요.`);
const textPath = P(`data/review/captions/_kakao/${LABEL}.txt`);
if (!existsSync(textPath)) die("카톡 문구가 없습니다 — gen-kakao-caption 을 먼저 돌리세요.");
const text = readFileSync(textPath, "utf8").trim();
// 문구의 단지 줄 수와 카드 수가 다르면 사진과 글이 어긋난 것이다
const lines = text.split("\n").filter((l) => l.startsWith("- "));
if (lines.length !== jpgs.length) die(`문구 ${lines.length}줄 ≠ 카드 ${jpgs.length}장`);

const dir = mkdtempSync(join(tmpdir(), "wirit-share-"));
mkdirSync(join(dir, "_site/c"), { recursive: true });
mkdirSync(join(dir, "src"));
mkdirSync(join(dir, ".github/workflows"), { recursive: true });
const cards = jpgs.map((f, i) => {
  const buf = readFileSync(join(src, f));
  const out = `c/${String(i + 1).padStart(2, "0")}-${createHash("md5").update(buf).digest("hex").slice(0, 10)}.jpg`;
  writeFileSync(join(dir, "_site", out), buf);
  return { src: out, name: lines[i].slice(2) };
});
const body = { date, title: text.split("\n")[0].replace(/^🔥\s*/, ""), text, cards };
const version = createHash("md5").update(JSON.stringify(body)).digest("hex").slice(0, 12);
writeFileSync(join(dir, "_site/today.json"), JSON.stringify({ version, ...body }, null, 1));
const W = "packages/share-worker";
copyFileSync(P(`${W}/index.html`), join(dir, "_site/index.html"));
copyFileSync(P(`${W}/src/worker.js`), join(dir, "src/worker.js"));
copyFileSync(P(`${W}/wrangler.jsonc`), join(dir, "wrangler.jsonc"));
copyFileSync(P(`${W}/deploy.yml`), join(dir, ".github/workflows/share-deploy.yml"));
console.log(`📦 ${LABEL} — ${cards.length}장 · 판 ${version}`);
if (DRY) { console.log(dir); process.exit(0); }

const tok = process.env.WIRIT_GH_PAT || die("WIRIT_GH_PAT 이 없습니다.");
const auth = Buffer.from(`x-access-token:${tok}`).toString("base64");
const git = (...a) => {
  try {
    return execFileSync("git", ["-c", "http.proxy=", "-c", "https.proxy=", ...a], {
      cwd: dir, encoding: "utf8", stdio: "pipe",
      env: { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraheader", GIT_CONFIG_VALUE_0: `Authorization: Basic ${auth}` },
    });
  } catch (e) {
    die(`git ${a[0]} 실패: ${String(e.stderr || e.message).replaceAll(tok, "<hidden>").replaceAll(auth, "<hidden>")}`);
  }
};
git("init", "-q", "-b", "wirit-share");
git("config", "user.name", "Claude");
git("config", "user.email", "noreply@anthropic.com");
git("add", "-A");
git("commit", "-q", "-m", `카톡 공유 페이지 — ${LABEL} (${cards.length}장, 판 ${version})`);
// 이 브랜치는 이 스크립트만 쓰고 늘 커밋 하나다. 강제 푸시가 닿는 곳은 여기뿐이다.
git("push", "-q", "--force", "https://github.com/Changwon-Moon/claude.git", "HEAD:refs/heads/wirit-share");
console.log(`✅ 올렸습니다 — ${git("rev-parse", "HEAD").trim()}`);
rmSync(dir, { recursive: true, force: true });
