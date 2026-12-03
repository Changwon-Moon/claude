/**
 * 카톡 공유용 짧은 캡션 — 인스타 캡션과 **다른 물건**이다 (오너 2026-09-01 확정 B안).
 *
 *   node scripts/gen-kakao-caption.mjs --set singo-daily-2026-09-01
 *   node scripts/gen-kakao-caption.mjs --set <라벨> --areas "신도림,화곡,평촌,…"
 *   node scripts/gen-kakao-caption.mjs --set <라벨> --rename "주공13=철산주공13;텐즈힐(1단지)=텐즈힐1단지"
 *     ⚠️ --rename 의 구분자는 **세미콜론**이다 — 단지명에 쉼표가 들어가는 단지가 있다
 *
 * ── 왜 따로 만드나
 * 인스타 캡션은 **열다섯 줄 전부**를 싣는다(카드 한 장 한 장이 사실 확인 대상이라).
 * 카톡은 링크 미리보기 없이 **글자만으로** 눈에 들어와야 하고, 이미지가 글 **위**에 붙는다.
 * 그래서 앞 **다섯 줄**만 숫자로 세우고 나머지는 지역 이름 한 줄로 접는다.
 * (오너 2026-09-03 에 세 줄로 정했다가 **2026-09-10 에 다섯 줄로 늘렸다** —
 *  *"오늘부터는 카톡용 캡션에 단지 개수를 기존 3개만 적은 것에서 5개로 변경해줘"*.
 *  `--top` 으로 그날만 다르게 줄 수 있지만 **기본값이 기준**이다.)
 *
 * ── 확정된 틀 (오너 2026-09-01 · 「그 외」 줄과 꼬리 두 줄은 2026-09-03 에 오너가 다시 고침)
 *
 *   🔥 9/1 오늘의 신고가
 *
 *   1️⃣ 목동힐스테이트 23평 · 18.6억
 *   2️⃣ 철산주공13 33평 · 15.8억
 *   3️⃣ 광교호반베르디움 35평 · 15억
 *   4️⃣ 신도림태영타운 33평 · 14.8억
 *   5️⃣ 강서힐스테이트 23평 · 14.5억
 *
 *   그 외 신도림 · 화곡 · 평촌 · 안양 · 동탄 · 수원 등
 *
 *   📊 1,000세대 이상 대단지 · 국토부 실거래 기준
 *
 * ── ⚠️ 숫자는 코드가, **지역 이름은 사람이** 고른다
 * 앞 다섯 줄(단지명·평·금액)과 날짜·장수는 **카드 자신의 `meta` 에서** 꺼낸다 — 옮겨 적지 않는다.
 * 그런데 「그 외」 줄의 지역 이름은 행정구역으로 기계적으로 못 만든다. 오너가 고른 이름을 보면
 * 근거가 제각각이다:
 *
 *   신도림(구로구 구로동 — 단지명·역 쪽) · 화곡(강서구 화곡동 — 법정동) ·
 *   평촌(안양시동안구 관양·호계동 — 생활권 이름, 행정구역에 없다) ·
 *   동탄(화성시동탄구 반송동 — 구) · 부천중동(부천시 원미구 중동 — 시+동)
 *
 * **읽는 사람이 아는 이름**을 고른 것이지 자료에서 나온 이름이 아니다. 그래서 코드는
 * **후보를 나란히 찍어 주고**(법정동·구·시·역) 기본값 하나를 제안할 뿐이다.
 * 다르면 `--areas` 로 넘긴다 — 지어내지 않는다.
 *
 * 기본값 규칙(문서화해 둔다, 추측이 아니다):
 *   · 역 자료가 있으면 **역 이름에서 '역'을 뗀 것** — 사람들이 가장 많이 쓰는 이름이다
 *   · 없으면 **법정동에서 '동'을 뗀 것**
 * 이 규칙이 오너의 선택과 늘 같지는 않다. 그래서 **후보를 같이 찍는다.**
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = (p) => join(ROOT, p);
const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const LABEL = arg("set");
/* ── 기본은 **전부** — 오너 2026-09-15 *"그동안 5개만 했었는데, 전체 추가해줘"*
 *
 * 3줄(09-03) → 5줄(09-10) → **전부**(09-15). 줄 수를 세 번 늘린 끝이다.
 * 접는 이유였던 「카톡은 글자만으로 눈에 들어와야 한다」는 여전히 맞지만,
 * 접히는 쪽에 있던 단지가 곧 빠진 소식이라 오너가 다 싣기로 정했다.
 * 그날만 줄이려면 `--top 5`. 「그 외」 줄은 접힌 것이 있을 때만 나온다.
 * ⚠️ 상한을 Infinity 로 두지 않는다 — slice 가 NaN 을 만나면 조용히 빈 목록이 된다. */
const TOPN = Number(arg("top") ?? 1e9);
if (!LABEL) {
  console.error(`사용법: node scripts/gen-kakao-caption.mjs --set <세트라벨> [--areas "가,나,다"] [--top 5]`);
  process.exit(1);
}

const setsRaw = JSON.parse(readFileSync(P("data/review/sets.json"), "utf8"));
const sets = Array.isArray(setsRaw) ? setsRaw : setsRaw.sets;
const set = sets.find((s) => s.label === LABEL);
if (!set) {
  console.error(`⛔ 세트를 찾을 수 없습니다: ${LABEL}`);
  process.exit(1);
}

/** 카드 JSON 을 찾는다 — 가장 최근 날짜 폴더부터 */
const days = readdirSync(P("data/content"))
  .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  .sort()
  .reverse();
const cards = [];
for (const slug of set.cards) {
  let found = null;
  for (const d of days) {
    const p = P(join("data/content", d, `${slug}.json`));
    if (existsSync(p)) {
      found = JSON.parse(readFileSync(p, "utf8"));
      break;
    }
  }
  if (!found) {
    console.error(`⛔ 카드 JSON 이 없습니다: ${slug} — 먼저 빌드하세요`);
    process.exit(1);
  }
  cards.push({ slug, doc: found });
}

const strip = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/* ── 날짜: 세트 라벨이 정본이다(카드 파일 날짜는 재생산일이라 다를 수 있다) */
const dm = /(\d{4})-(\d{2})-(\d{2})$/.exec(LABEL);
if (!dm) {
  console.error(`⛔ 세트 라벨에서 날짜를 못 읽었습니다: ${LABEL}`);
  process.exit(1);
}
const dateKo = `${Number(dm[2])}/${Number(dm[3])}`;

/* ── 앞 N 줄: 카드 meta 그대로 */
/* ── 줄머리 표시 — **번호를 버리고 작은 표식 하나로** (오너 2026-09-15
 *    *"번호는 번호 대신 ·, 체크같은 소형 사이즈 이모지로 해줘"*)
 *
 * 왜 번호를 버렸나: 09-15 에 줄 수를 전부로 늘리면서 번호가 문제가 됐다. 유니코드 키캡은
 * **0~9 와 🔟 까지뿐**이라 11 부터는 그런 글자가 없고, 「11.」 꼴로 이으면 열 줄째에서
 * **모양이 갈린다.** 순위표도 아닌데 번호가 순위처럼 읽히는 문제도 있었다.
 * 표식 하나면 몇 장이든 같은 모양이고, 카톡에서 글자 크기도 안 튄다.
 *
 * ⚠️ 줄 안에 이미 ` · ` 가 평과 금액을 가르는 데 쓰인다. 줄머리까지 `·` 로 하면
 *    한 줄에 같은 글자가 둘이라 어디가 줄머리인지 흐려진다.
 *
 * ── ⚠️⚠️ **이모지로 읽히는 글자를 쓰지 않는다** (2026-09-16 오너
 *    *"체크 이모지로 했더니 행 높이가 너무 늘어나네"*)
 *
 * 09-15 에 `✓`(U+2713) 로 뒀는데, 카톡이 그것을 **이모지로 그려** 줄 높이가 늘었다.
 * 스무 줄이면 스무 번 늘어나 글이 성겨 보인다. 사람 눈에 「작은 기호」여도
 * 유니코드에 **이모지 표현이 있는 글자**면 앱이 이모지 글꼴로 키워 그린다.
 *
 * → **기본은 하이픈 `-` 다** (오너 2026-09-16 확정 *"하이픈 처리도 괜찮네 이걸로 확정하자.
 *   앞으로도"*). 아스키 글자라 이모지 표현이 아예 없고, 어느 기기·어느 글꼴에서도
 *   본문과 같은 높이로 그려진다. 줄 안의 ` · ` 와도 안 헷갈린다.
 *
 * ⚠️ **다시 기호로 바꾸지 않는다.** 이 자리는 09-15 `✓` → 09-16 `•` → `-` 로
 *    두 번 옮겨 왔고, 매번 「보기에 작은 기호」를 골랐다가 줄 높이로 되돌아왔다.
 *    `▪`(U+25AA)·`▫`·`◾`·`◽`·`✓` 는 전부 이모지 표현을 가진 글자다 — 눈으로는
 *    작은 점이어도 앱이 이모지 글꼴로 키워 그린다. 꼭 바꿔야 하면 `■`(U+25A0)·
 *    `▸`(U+25B8) 처럼 **이모지 표현이 없는 것**만 쓰고, 그날만 `--mark` 로 준다. */
const MARK = arg("mark") ?? "-";
const NUM = new Proxy([], { get: (_, k) => (/^\d+$/.test(String(k)) ? MARK : undefined) });
/* 단지명만으로 어디인지 안 보이는 것이 있다 — 「주공13」은 철산·상계·둔촌 어디든 될 수 있다.
   카드 제목에는 지역을 안 붙이는 게 판형 규칙이지만(오너 2026-08-16b), 카톡은 카드가 아니라
   **한 줄로 읽히는 글**이라 지역이 붙어야 뜻이 선다. 오너가 09-01 에 「철산주공13」으로 고쳤다.
   ⚠️ 금액·평은 못 바꾼다 — 바꿀 수 있는 것은 **이름뿐**이다. */
/* ⚠️ 구분자가 **세미콜론**인 이유: 단지명에 쉼표가 들어간다(「우장산아이파크,이편한세상」).
   쉼표로 가르면 그 이름이 두 토막으로 쪼개져 조용히 안 바뀐다 — 2026-09-02 에 실제로 겪었다. */
const RENAME = new Map(
  (arg("rename") ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf("=");
      return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
    }),
);
const top = cards.slice(0, TOPN).map((c, i) => {
  const t = strip(c.doc.title); // "주공13 33평"
  const m = /^(.+?)\s(\S*평)$/.exec(t);
  const name = m ? m[1] : t;
  const pyeong = m ? ` ${m[2]}` : "";
  return `${NUM[i]} ${RENAME.get(name) ?? name}${pyeong} · ${strip(c.doc.price)}`;
});

/* ── 「그 외」 지역 이름: 기본값 + 후보 */
const rest = cards.slice(TOPN);
const cand = rest.map((c) => {
  const r = c.doc.meta?.region ?? {};
  const stn = c.doc.meta?.station?.name ?? "";
  return {
    slug: c.slug,
    byStation: stn ? stn.replace(/역$/, "") : "",
    byUmd: (r.umd ?? "").replace(/동$/, ""),
    gu: r.gu ?? "",
    umd: r.umd ?? "",
    station: stn || "-",
  };
});
const dedupe = (xs) => [...new Set(xs.filter(Boolean))];
const auto = dedupe(cand.map((c) => c.byStation || c.byUmd));
const areas = arg("areas") ? arg("areas").split(",").map((s) => s.trim()).filter(Boolean) : auto;

/* ── 「그 외」 줄은 **한 줄**이다 (오너 2026-09-03)
 *
 * 09-01 에는 두 줄로 접고 끝에 👆 를 붙였다. 오너가 09-03 에 직접 고쳐 준 꼴은
 * **한 줄 · 끝에 「등」 · 👆 없음**이다. 지역을 6~7개로 줄여 주므로 접을 일이 없고,
 * 「등」이 「이게 다가 아니다」를 대신 말한다.
 *
 * ⚠️ 지역이 많아 길어지면 **접지 말고 --areas 로 줄인다.** 접는 규칙을 되살리면
 *    오너가 고친 꼴이 조용히 되돌아간다. */
const line1 = areas.join(" · ");

/* ── 「그 외」가 없으면 **그 줄도 없다** (2026-09-14)
 *
 * 09-10 에 상한을 3 → 5 로 올리면서, 카드가 5장 이하인 날은 **남는 단지가 없어졌다.**
 * 그런데 줄은 그대로 찍혀 「그 외  등」이 나갔다 — 빈 자리가 그대로 보인다.
 * 09-14(3장)에서 실제로 그렇게 나왔다. 셀 것이 없으면 말하지 않는다. */
const restLine = line1 ? [`그 외 ${line1} 등`, ``] : [];

/* ── 「…이후 기준」은 **카드에서 뽑는다** (2026-09-14)
 *
 * 2020 을 글자로 박아 두고 있었다. 그런데 신축 판형(`--short`)이 창을 첫 거래로 당기면서
 * 카드 푸터는 「2026년 4월 이후 기준」인데 카톡 문구만 「2020년 이후」로 남았다 —
 * **카드와 문구가 다른 말을 하는 자리**이고, 그건 그대로 오보다.
 * 묶음에 여러 장이 있으면 **가장 이른 창**을 적는다(그 묶음이 실제로 덮는 범위다). */
const froms = cards.map((c) => c.doc.meta?.baselineFrom).filter(Boolean).sort();
const from = froms[0] ?? "202001";
const fromKo = `${from.slice(0, 4)}년${from.slice(4) === "01" ? "" : ` ${Number(from.slice(4))}월`}`;

const out = [
  `🔥 ${dateKo} 오늘의 신고가`,
  ``,
  ...top,
  ``,
  ...restLine,
  /* 오너 2026-12-03: 59·84 없는 단지의 주력 타입도 넣으면서 꼬리를 한 줄로 바꿨다 */
  `📊 1,000세대 이상 대단지 · 국토부 실거래 기준`,
].join("\n");

const dir = P("data/review/captions/_kakao");
mkdirSync(dir, { recursive: true });
const outPath = join(dir, `${LABEL}.txt`);
writeFileSync(outPath, out + "\n");

console.log(out);
console.log(`\n→ ${outPath}`);

if (!arg("areas")) {
  console.log(`\n⚠️ 「그 외」 지역 이름은 **기본값**입니다(역 이름 → 없으면 법정동).`);
  console.log(`   읽는 사람이 아는 이름과 다르면 --areas 로 넘기세요. 후보:`);
  for (const c of cand)
    console.log(
      `   · ${c.slug.replace(/^singo-/, "").padEnd(34)} 역 ${String(c.station).padEnd(12)} 동 ${String(c.umd).padEnd(8)} 구/시 ${c.gu}`,
    );
}
