/** 전세·월세 시안 8장 (2027-01-01 오너 "전세 월세 데이터를 통한 다양한 카드뉴스 시안들 제안해줘봐")
 * 숫자는 전부 여기서 원자료로 계산한다(손으로 적은 통계 0개). 예외: 2027 최저임금 시급 10,700원(고용노동부 고시).
 * 실행: node data/oneoff/2027-01-01-전월세-시안8/src/build.mjs   → out/*.png */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { tohuhParts, tohuhMapSvg } from "../../../../scripts/lib/tohuh-map.mjs";
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "../../../.."), OUT = join(HERE, "../out");
mkdirSync(OUT, { recursive: true });
const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const R = J("data/datasets/reb-rent-index.json"), T = J("data/datasets/tohuh-2026.json");
const LAWD = { ...J("packages/collectors/src/data/lawd-seoul.json").codes, ...J("packages/collectors/src/data/lawd-gyeonggi.json").codes };
const SEOUL = R.meta.seoulCode || "500008", ASOF = R.meta.asOf, YAGO = `${+ASOF.slice(0, 4) - 1}${ASOF.slice(4)}`;
const SA = T.seoul.areas.map((a) => ({ ...a, seoul: true })), ALL = [...SA, ...T.newly.areas, ...T.existing.areas];
const MS = ["202609", "202610", "202611"];
const pc = (a, b) => (b / a - 1) * 100, f = (v, n = 1) => v.toFixed(n), sg = (v, n = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(n)}`;
const need = (v, w) => { if (!Number.isFinite(v)) throw new Error("값 없음: " + w); return v; };
const ymK = (k) => `${k.slice(0, 4)}.${+k.slice(5)}`;
const RED = "#e5484d", CO = "#2e6bff", INK = "#141821", GR = "#5b6b7f", MU = "#9aa3af";

/* ── 카드 틀 ── */
const base = readFileSync(join(ROOT, "templates/_shared/base.css"), "utf8").replaceAll("../_shared/", pathToFileURL(join(ROOT, "templates/_shared/")).href);
const page = ({ cap, t, body, src, note }) => `<!doctype html><html lang="ko"><meta charset="utf-8"><style>${base}
.cap{font-size:31px;font-weight:700;color:var(--wirit-gray);letter-spacing:-.02em;white-space:nowrap}
h1{margin:30px 0 0}.tl{display:block;width:max-content;white-space:nowrap;font-family:var(--font-title);font-weight:900;line-height:1.14;letter-spacing:-.04em;font-size:60px}
.r{color:${RED}}.b{color:${CO}}.g{color:#3f4856}
.body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;justify-content:center;position:relative}
.note{text-align:center;font-family:var(--font-title);font-size:47px;font-weight:900;letter-spacing:-.04em;white-space:nowrap;margin:0 0 30px}
.src{white-space:nowrap}svg text{font-family:Pretendard}
</style><div class="wirit-card font-taebaek-pretendard"><div class="wirit-corner"><span class="mark">wirit<span class="dot">.</span></span></div>
<div class="wirit-topcap"><span class="cap">${cap}</span></div><h1>${t.map((x) => `<span class="tl">${x}</span>`).join("")}</h1>
<div class="body">${body}</div>${note ? `<div class="note">${note}</div>` : ""}
<div class="wirit-footer"><span class="src">출처 · ${src}</span><span class="wirit-watermark">@wirit_note<span class="dot">.</span></span></div></div>
<script>document.fonts.ready.then(()=>{for(const e of document.querySelectorAll('.tl')){let s=Math.min(122,60*936/e.getBoundingClientRect().width);e.style.fontSize=s+'px'}document.body.dataset.ok=1})</script></html>`;
const cards = {};

/* ── 1. 전세지수 V자 → 신기록 ── */
{
  const s = R.jeonse[SEOUL], ks = Object.keys(s).filter((k) => k >= "2019-01" && k <= ASOF).sort();
  const all = Object.keys(s).filter((k) => k < ASOF);
  if (all.some((k) => s[k] >= s[ASOF])) throw new Error("최신월이 역대 최고가 아니다");
  const pk = ks.filter((k) => k < "2023-06").reduce((m, k) => (s[k] > s[m] ? k : m));
  const lo = ks.filter((k) => k > pk).reduce((m, k) => (s[k] < s[m] ? k : m));
  const mon = (+ASOF.slice(0, 4) - +lo.slice(0, 4)) * 12 + (+ASOF.slice(5) - +lo.slice(5));
  const W = 936, H = 700, x = (k) => 20 + (ks.indexOf(k) / (ks.length - 1)) * (W - 60), y = (v) => 110 + ((106 - v) / (106 - 78)) * (H - 190);
  const pts = ks.map((k) => `${f(x(k))},${f(y(s[k]))}`).join(" "), yp = y(s[pk]);
  const lab = (k, v, c, dx, dy, an) => `<circle cx="${x(k)}" cy="${y(s[k])}" r="15" fill="#fff" stroke="${c}" stroke-width="9"/><text x="${x(k) + dx}" y="${y(s[k]) + dy}" text-anchor="${an}" font-size="54" font-weight="900" fill="${c}">${v}</text><text x="${x(k) + dx}" y="${y(s[k]) + dy + 40}" text-anchor="${an}" font-size="30" font-weight="700" fill="${GR}">${ymK(k)}</text>`;
  cards["1-전세-역대최고"] = { cap: `서울 아파트 전세가격지수 · ${ymK(ASOF)}월`, t: [`2022년 고점 넘었다`, `서울 전세 <span class="r">역대 최고</span>`],
    body: `<svg viewBox="0 0 ${W} ${H}"><polygon points="${pts} ${x(ASOF)},${H - 50} ${x(ks[0])},${H - 50}" fill="${RED}" opacity=".08"/>
<line x1="20" x2="${W - 30}" y1="${yp}" y2="${yp}" stroke="${MU}" stroke-width="3" stroke-dasharray="10 10"/><line x1="20" x2="${W - 20}" y1="${H - 50}" y2="${H - 50}" stroke="#c9cdd4" stroke-width="3"/>
<polyline points="${pts}" fill="none" stroke="${RED}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
${["2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"].map((Y) => `<text x="${x(Y + "-01") + 44}" y="${H - 8}" font-size="28" font-weight="700" fill="${MU}" text-anchor="middle">${Y}</text>`).join("")}
${lab(pk, f(s[pk]), GR, 0, -74, "middle")}${lab(lo, f(s[lo]), CO, 0, 74, "middle")}${lab(ASOF, f(s[ASOF]), RED, 12, -74, "end")}
<text x="${(x(pk) + x(lo)) / 2 + 42}" y="${(yp + y(s[lo])) / 2}" font-size="40" font-weight="900" fill="${CO}">${sg(pc(s[pk], s[lo]))}%</text>
<text x="${(x(lo) + x(ASOF)) / 2 + 40}" y="${(yp + y(s[lo])) / 2 + 60}" font-size="40" font-weight="900" fill="${RED}">${sg(pc(s[lo], s[ASOF]))}%</text></svg>`,
    note: `바닥에서 <span class="r">${Math.floor(mon / 12)}년 ${mon % 12 ? `${mon % 12}개월` : ""}</span> 만에 신기록`, src: "한국부동산원 전국주택가격동향조사 (2026.6=100)" };
}

/* ── 2. 구별 전고점 회복 ── */
{
  const rows = SA.map((a) => { const s = R.jeonse[a.rebCode]; const mx = Math.max(...Object.keys(s).filter((k) => k < "2023-07").map((k) => s[k])); return { n: a.label, v: need(pc(mx, s[ASOF]), a.label) }; }).sort((a, b) => b.v - a.v);
  const up = rows.filter((r) => r.v > 0).length, W = 936, h = 32, c = 470, k = 28;
  cards["2-전세-전고점회복"] = { cap: `서울 25개 구 · 2022년 전후 고점 대비 전세지수`, t: [`전세 역대 최고라는데`, `전고점 넘은 구는 <span class="r">${up}곳뿐</span>`],
    body: `<svg viewBox="0 0 ${W} ${h * 25 + 8}"><line x1="${c}" x2="${c}" y1="0" y2="${h * 25}" stroke="${INK}" stroke-width="3"/>${rows.map((r, i) => { const y = i * h, w = Math.max(3, Math.abs(r.v) * k), p = r.v > 0, col = p ? RED : CO;
      return `<rect x="${p ? c : c - w}" y="${y + 4}" width="${w}" height="${h - 8}" rx="4" fill="${col}" opacity="${p ? 1 : 0.85}"/><text x="${p ? c - 14 : c + 14}" y="${y + 25}" font-size="27" font-weight="800" fill="${INK}" text-anchor="${p ? "end" : "start"}">${r.n}</text><text x="${p ? c + w + 12 : c - w - 12}" y="${y + 26}" font-size="27" font-weight="900" fill="${col}" text-anchor="${p ? "start" : "end"}">${sg(r.v)}%</text>`; }).join("")}</svg>`,
    src: `한국부동산원 · ${ymK(ASOF)}월 (고점 = 2023.6 이전 최고)` };
}

/* ── 3. 월세 100만원 아래 구 ── */
{
  const rows = SA.map((a) => { const s = R.avgWolse[a.rebCode]; return { n: a.label, a: need(s[YAGO] / 10, a.label), b: need(s[ASOF] / 10, a.label) }; }).sort((a, b) => b.b - a.b);
  const was = rows.filter((r) => r.a < 100).length, now = rows.filter((r) => r.b < 100).length; if (now) throw new Error("아직 100만원 아래 구가 있다");
  const W = 936, h = 30.2, x = (v) => 130 + ((v - 80) / (300 - 80)) * 720;
  cards["3-월세-100만원"] = { cap: `서울 25개 구 아파트 평균 월세 · ${ymK(YAGO)} → ${ymK(ASOF)}`, t: [`평균 월세 100만원 아래`, `서울에 <span class="r">이제 한 곳도 없다</span>`],
    body: `<svg viewBox="0 0 ${W} ${h * 25 + 44}"><rect x="${x(80) - 6}" y="34" width="${x(100) - x(80) + 6}" height="${h * 25}" fill="${CO}" opacity=".08"/><line x1="${x(100)}" x2="${x(100)}" y1="30" y2="${h * 25 + 40}" stroke="${CO}" stroke-width="3" stroke-dasharray="8 8"/><text x="${x(100)}" y="20" font-size="25" font-weight="800" fill="${CO}" text-anchor="middle">100만원</text>
<circle cx="640" cy="12" r="9" fill="#b9c1cb"/><text x="656" y="21" font-size="25" font-weight="700" fill="${GR}">1년 전</text><circle cx="760" cy="12" r="10" fill="${RED}"/><text x="777" y="21" font-size="25" font-weight="800" fill="${RED}">지금</text>
${rows.map((r, i) => { const y = 50 + i * h, hot = r.a < 100; return `<text x="104" y="${y + 9}" font-size="26" font-weight="800" fill="${INK}" text-anchor="end">${r.n}</text><line x1="${x(r.a)}" x2="${x(r.b)}" y1="${y}" y2="${y}" stroke="${RED}" stroke-width="7" opacity="${hot ? 0.75 : 0.28}"/><circle cx="${x(r.a)}" cy="${y}" r="9" fill="${hot ? CO : "#b9c1cb"}"/><circle cx="${x(r.b)}" cy="${y}" r="11" fill="${RED}"/><text x="${x(r.b) + 20}" y="${y + 9}" font-size="26" font-weight="900" fill="${RED}">${Math.round(r.b)}만</text>`; }).join("")}</svg>`,
    note: `1년 전엔 <span class="b">${was}곳</span> 있었다`, src: "한국부동산원 평균월세가격 (보증금 별도)" };
}

/* ── 4. 새해 최저임금 월급과 월세 ── */
{
  const HOUR = 10700, pay = (HOUR * 209) / 1e4, rent = R.avgWolse[SEOUL][ASOF] / 10, left = pay - rent, r = (rent / pay) * 100, H = 760, rh = (H * rent) / pay;
  cards["4-최저임금-월세"] = { cap: `2027년 최저임금 월급 vs 서울 아파트 평균 월세`, t: [`새해 최저임금 월급`, `<span class="r">${Math.round(r)}%가 월세</span>로 나간다`],
    body: `<svg viewBox="0 0 936 ${H + 10}"><defs><clipPath id="c"><rect x="40" y="5" width="400" height="${H}" rx="26"/></clipPath></defs><g clip-path="url(#c)"><rect x="40" y="5" width="400" height="${H - rh}" fill="${INK}"/><rect x="40" y="${5 + H - rh}" width="400" height="${rh}" fill="${RED}"/></g>
<text x="240" y="${(H - rh) / 2 - 4}" font-size="36" font-weight="700" fill="#aeb8c4" text-anchor="middle">남는 돈</text><text x="240" y="${(H - rh) / 2 + 60}" font-size="64" font-weight="900" fill="#fff" text-anchor="middle">${f(left)}만원</text>
<text x="240" y="${H - rh / 2 - 34}" font-size="38" font-weight="700" fill="#ffd9da" text-anchor="middle">월세</text><text x="240" y="${H - rh / 2 + 52}" font-size="72" font-weight="900" fill="#fff" text-anchor="middle">${f(rent)}만원</text>
<text x="500" y="70" font-size="34" font-weight="700" fill="${GR}">2027년 최저임금 월급</text><text x="500" y="146" font-size="72" font-weight="900" fill="${INK}">${f(pay)}만원</text><text x="500" y="194" font-size="29" font-weight="600" fill="${GR}">시급 ${HOUR.toLocaleString()}원 × 209시간 · 세전</text>
<line x1="500" x2="916" y1="246" y2="246" stroke="#dfe3e8" stroke-width="3"/>
<text x="500" y="316" font-size="34" font-weight="700" fill="${GR}">서울 평균 월세 (${ymK(ASOF)})</text><text x="500" y="392" font-size="72" font-weight="900" fill="${RED}">${f(rent)}만원</text><text x="500" y="440" font-size="29" font-weight="600" fill="${GR}">1년 전 ${f(R.avgWolse[SEOUL][YAGO] / 10)}만원 · 보증금 별도</text>
<line x1="500" x2="916" y1="492" y2="492" stroke="#dfe3e8" stroke-width="3"/>
<text x="500" y="562" font-size="34" font-weight="700" fill="${GR}">월세만큼 벌려면</text><text x="500" y="640" font-size="72" font-weight="900" fill="${INK}">${Math.ceil((rent * 1e4) / HOUR)}시간</text><text x="500" y="690" font-size="29" font-weight="600" fill="${GR}">하루 8시간씩 ${f((rent * 1e4) / HOUR / 8)}일</text></svg>`,
    src: "한국부동산원 · 고용노동부 최저임금 고시" };
}

/* ── 실거래 9~11월 집계 (5·6·8번) ── */
const deal = ALL.map((a) => { const c = LAWD[a.geoName]; let d = 0, n = 0, D = 0, N = 0; const g = { total: 0, newJeonse: 0, newWolse: 0, renewJeonse: 0, renewWolse: 0 };
  for (const m of MS) { for (const t of J(`data/datasets/molit/${c}-${m}.json`).trades) if (!t.canceled && t.dealingGbn !== "직거래" && t.area >= 82 && t.area <= 86 && t.priceManwon > 0) { d += t.priceManwon; n++; }
    const A = J(`data/datasets/molit-rent/${c}-${m}.json`).agg, b = A.price?.kp84; for (const k in g) g[k] += A[k] || 0; if (b) { D += b.avgDeposit * b.n; N += b.n; } }
  if (n < 10 || N < 10) throw new Error("표본 부족 " + a.label); return { ...a, mae: d / n / 1e4, jeo: D / N / 1e4, g }; });

/* ── 5. 전세가율 지도 ── */
{
  const v = new Map(deal.map((o) => [o.geoName, (o.jeo / o.mae) * 100])), rk = [...deal].sort((a, b) => v.get(a.geoName) - v.get(b.geoName)), half = rk.filter((o) => Math.round(v.get(o.geoName)) < 50).length;
  const svg = tohuhMapSvg({ parts: tohuhParts(ALL), valueOf: (i) => v.get(i.geoName), textOf: (p) => `${Math.round(p.v)}%`, twoLine: true, labelWidth: 110, placement: "nearest", readable: true, colorLo: [226, 234, 255], colorHi: [70, 124, 255], stamps: false });
  const row = (o, i) => `<div class="w"><i>${i}</i><b>${o.mapLabel || o.label}</b><em>${Math.round(v.get(o.geoName))}%</em></div>`;
  cards["5-전세가율-지도"] = { cap: `34평 전세가율 · 2026.9~11월 실거래 · 토허구역 40곳`, t: [`전세가 집값의`, `<span class="b">절반도 안 되는 곳 ${half}곳</span>`],
    body: `<style>.m{display:flex;gap:24px;align-items:center}.m .l{width:300px;flex:none}.m svg{flex:1;min-width:0;height:790px}.w{display:flex;align-items:center;font-size:31px;padding:7px 6px;border-bottom:2px solid #e9ebee}.w i{width:44px;font-style:normal;font-weight:800;color:${GR};font-size:26px}.w b{flex:1;font-weight:800;white-space:nowrap}.w em{font-style:normal;font-weight:900;color:${CO}}.hh{font-size:25px;font-weight:800;color:${GR};padding:0 6px 8px}</style><div class="m"><div class="l"><div class="hh">낮은 순</div>${rk.slice(0, 8).map((o, i) => row(o, i + 1)).join("")}<div class="hh" style="margin-top:24px">높은 순</div>${[...rk].reverse().slice(0, 4).map((o, i) => row(o, i + 1)).join("")}</div>${svg}</div>`,
    src: "국토교통부 실거래가 (전용 82~86㎡ 평균)" };
}

/* ── 6. 전월세 100건 ── */
{
  const s = { total: 0, newJeonse: 0, newWolse: 0, renewJeonse: 0, renewWolse: 0 }; for (const o of deal.filter((o) => o.seoul)) for (const k in s) s[k] += o.g[k];
  const typed = s.newJeonse + s.newWolse + s.renewJeonse + s.renewWolse, K = [["newJeonse", "새 전세", CO], ["newWolse", "새 월세", RED], ["renewJeonse", "갱신 전세", "#a9c0ff"], ["renewWolse", "갱신 월세", "#f4b4b6"]];
  const q = K.map(([k]) => (s[k] / typed) * 100), n = q.map(Math.floor); const ord = q.map((v, i) => [v - n[i], i]).sort((a, b) => b[0] - a[0]); for (let i = 0; n.reduce((a, b) => a + b) < 100; i++) n[ord[i][1]]++;
  const col = n.flatMap((c, i) => Array(c).fill(K[i][2])), S = 78;
  cards["6-새전세-100건"] = { cap: `서울 아파트 전월세 계약 ${typed.toLocaleString()}건 · 2026.9~11월`, t: [`서울 전월세 100건 중`, `<span class="b">새 전세는 ${n[0]}건뿐</span>`],
    body: `<div style="display:flex;justify-content:space-between;align-items:center"><svg viewBox="0 0 ${S * 10} ${S * 10}" style="width:640px;flex:none">${col.map((c, i) => { const X = (i % 10) * S + 4, Y = Math.floor(i / 10) * S + 4; return `<path transform="translate(${X},${Y})" d="M35 2 L68 32 H60 V68 H10 V32 H2 Z" fill="${c}"/>`; }).join("")}</svg><div style="width:256px">${K.map(([, l, c], i) => `<div style="margin:26px 0"><div style="font-size:31px;font-weight:800;color:${GR};white-space:nowrap"><span style="display:inline-block;width:24px;height:24px;border-radius:5px;background:${c};margin-right:12px;vertical-align:-2px"></span>${l}</div><div style="font-size:${i ? 62 : 92}px;font-weight:900;color:${i ? INK : CO};line-height:1.15">${n[i]}건</div></div>`).join("")}</div></div>`,
    note: `나머지는 <span class="r">월세</span>이거나, 살던 집 재계약`, src: "국토교통부 아파트 전월세 실거래가 · 서울 25개 구" };
}

/* ── 7. 전세 x 월세 상승률 산점도 ── */
{
  const B = `${+ASOF.slice(0, 4) - 1}-12`, P = SA.map((a) => ({ n: a.label.replace(/(..)구$/, "$1"), j: need(pc(R.jeonse[a.rebCode][B], R.jeonse[a.rebCode][ASOF]), a.label), w: need(pc(R.wolse[a.rebCode][B], R.wolse[a.rebCode][ASOF]), a.label) }));
  const top = [...P].sort((a, b) => b.j + b.w - a.j - a.w), W = 936, H = 850, x = (v) => 84 + ((v - 2) / 17) * (W - 110), y = (v) => H - 78 - ((v - 3) / 15.5) * (H - 120);
  const big = new Set([...top.slice(0, 2), ...top.slice(-2)].map((p) => p.n)), hi = new Set(top.slice(0, 2).map((p) => p.n));
  const boxes = []; const lab = [...P].sort((a, b) => big.has(b.n) - big.has(a.n)).map((p) => { const fs = big.has(p.n) ? 42 : 25, w = p.n.length * fs * 0.95, cx = x(p.j), cy = y(p.w), rr = big.has(p.n) ? 17 : 10;
    const near = [[rr + 8, fs * 0.36, "start"], [-rr - 8, fs * 0.36, "end"], [0, -rr - 9, "middle"], [0, rr + fs * 0.9, "middle"]], far = [50, 80, 110].flatMap((d) => [-60, -30, 0, 30, 60, 120, 150, 180, 210, 240].map((a) => [Math.cos(a * Math.PI / 180) * d, Math.sin(a * Math.PI / 180) * d + fs * 0.36, Math.cos(a * Math.PI / 180) > 0 ? "start" : "end", d]));
    const c = [...near, ...far].map(([dx, dy, an, d = 0]) => { const X = an === "start" ? cx + dx : an === "end" ? cx + dx - w : cx - w / 2, Y = cy + dy - fs * 0.85; const bx = { x0: X, x1: X + w, y0: Y, y1: Y + fs }; let o = 0; for (const b of boxes) { o += Math.max(0, Math.min(bx.x1, b.x1) - Math.max(bx.x0, b.x0)) * Math.max(0, Math.min(bx.y1, b.y1) - Math.max(bx.y0, b.y0)); } for (const q of P) if (q !== p) { const qx = x(q.j), qy = y(q.w); if (qx > bx.x0 - 10 && qx < bx.x1 + 10 && qy > bx.y0 - 10 && qy < bx.y1 + 10) o += 400; } if (bx.x1 > W) o += 9999; return { o: o + d * 1.2, dx, dy, an, bx, d }; }).sort((a, b) => a.o - b.o)[0]; boxes.push(c.bx);
    const col = hi.has(p.n) ? RED : big.has(p.n) ? CO : GR; return `${c.d ? `<line x1="${cx}" y1="${cy}" x2="${cx + c.dx}" y2="${cy + c.dy - fs * 0.36}" stroke="${MU}" stroke-width="2"/>` : ""}<circle cx="${cx}" cy="${cy}" r="${rr}" fill="${col}" opacity="${big.has(p.n) ? 1 : 0.55}"/><text x="${cx + c.dx}" y="${cy + c.dy}" font-size="${fs}" font-weight="${big.has(p.n) ? 900 : 700}" fill="${col}" text-anchor="${c.an}">${p.n}</text>`; }).join("");
  const A = top[0], Z = P.find((p) => p.n === "강남");
  cards["7-상승률-산점도"] = { cap: `2026년 1~${+ASOF.slice(5)}월 서울 25개 구 전세·월세 상승률`, t: [`전월세 제일 오른 곳`, `강남 아니라 <span class="r">${top[0].n}·${top[1].n}</span>`],
    body: `<svg viewBox="0 0 ${W} ${H}">${[5, 10, 15].map((v) => `<line x1="${x(v)}" x2="${x(v)}" y1="20" y2="${H - 78}" stroke="#e6e9ed" stroke-width="2"/><text x="${x(v)}" y="${H - 44}" font-size="26" font-weight="700" fill="${MU}" text-anchor="middle">${v}%</text><line x1="84" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="#e6e9ed" stroke-width="2"/><text x="72" y="${y(v) + 9}" font-size="26" font-weight="700" fill="${MU}" text-anchor="end">${v}%</text>`).join("")}<line x1="84" x2="${W - 10}" y1="${H - 78}" y2="${H - 78}" stroke="${INK}" stroke-width="3"/><line x1="84" x2="84" y1="20" y2="${H - 78}" stroke="${INK}" stroke-width="3"/><text x="${W - 10}" y="${H - 8}" font-size="28" font-weight="800" fill="${INK}" text-anchor="end">전세 상승률 →</text><text x="98" y="44" font-size="28" font-weight="800" fill="${INK}">↑ 월세 상승률</text>${lab}</svg>`,
    note: `${A.n} 전세 <span class="r">${sg(A.j)}%</span> · 강남 <span class="b">${sg(Z.j)}%</span>`, src: "한국부동산원 전국주택가격동향조사 (지수)" };
}

/* ── 8. 예산별 34평 전세 ── */
{
  const nm = (o) => (o.geoName === "중구" ? "중구" : o.mapLabel || o.label), r1 = (v) => Math.round(v * 10) / 10, tiers = [[0, 5, "5억 이하"], [5, 6, "5억대"], [6, 7, "6억대"], [7, 8, "7억대"], [8, 10, "8~9억대"], [10, 99, "10억 이상"]];
  const at = (o, [lo, hi], i) => { const v = r1(o.jeo); return i === 0 ? v <= 5 : i === 1 ? v > 5 && v < 6 : v >= lo && v < hi; };
  const five = deal.filter((o) => o.seoul && r1(o.jeo) <= 5); let sum = 0;
  cards["8-예산별-34평전세"] = { cap: `34평 평균 전세 · 2026.9~11월 실거래 · 토허구역 40곳`, t: [`전세 5억으로 34평`, `서울엔 <span class="r">${five.length}곳뿐</span>`],
    body: `<style>.t{display:flex;padding:12px 0;border-bottom:2px solid #e3e6ea;align-items:center}.t>b{width:196px;flex:none;font-size:36px;font-weight:900;white-space:nowrap}.t>div{display:flex;flex-wrap:wrap;gap:8px 8px}.c{font-size:26px;font-weight:800;padding:5px 11px;border-radius:10px;background:#eceff3;white-space:nowrap}.c s{text-decoration:none;font-weight:700;color:${GR};margin-left:5px}.c.k{background:transparent;box-shadow:inset 0 0 0 2px #cfd5dc}.t.f .c{background:${RED};color:#fff}.t.f .c s{color:#ffd9da}.t.f .c.k{background:transparent;color:${RED};box-shadow:inset 0 0 0 3px ${RED}}.t.f .c.k s{color:${RED}}.t.f>b{color:${RED}}</style>
${tiers.map((t, i) => { const L = deal.filter((o) => at(o, t, i)).sort((a, b) => (b.seoul ? 1 : 0) - (a.seoul ? 1 : 0) || a.jeo - b.jeo); sum += L.length; return `<div class="t${i ? "" : " f"}"><b>${t[2]}</b><div>${L.map((o) => `<span class="c${o.seoul ? "" : " k"}">${nm(o)}<s>${f(o.jeo)}</s></span>`).join("")}</div></div>`; }).join("")}
<div style="font-size:26px;font-weight:700;color:${GR};margin-top:14px"><span class="c" style="padding:3px 12px">서울</span>&nbsp; <span class="c k" style="padding:3px 12px">경기</span>&nbsp; 숫자는 평균 전세(억원)</div>`,
    src: "국토교통부 전월세 실거래가 (전용 82~86㎡)" };
  if (sum !== 40) throw new Error("구간 합이 40이 아니다: " + sum);
}

/* ── 렌더 ── */
const { chromium } = createRequire(join(ROOT, "packages/renderer/package.json"))("playwright-core");
const br = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium" });
const pg = await br.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
const only = process.argv[2];
for (const [k, c] of Object.entries(cards)) { if (only && !k.startsWith(only)) continue;
  const h = join(OUT, k + ".html"); writeFileSync(h, page(c)); await pg.goto(pathToFileURL(h).href); await pg.waitForSelector("body[data-ok]"); await pg.waitForTimeout(150);
  const bad = await pg.evaluate(() => { const o = []; const F = document.querySelector(".wirit-footer").getBoundingClientRect(); if (Math.abs(F.bottom - 1350) > 1) o.push("푸터 밀림 " + F.bottom);
    const B = document.querySelector(".body"); if (B.scrollHeight > B.clientHeight + 2) o.push(`본문 넘침 ${B.scrollHeight}>${B.clientHeight}`);
    for (const e of document.querySelectorAll("svg text,.body span,.body b,.body em,.note,.tl,.cap,.src")) { const r = e.getBoundingClientRect(); if (r.width && (r.left < 20 || r.right > 1060)) o.push("가로 넘침 " + e.textContent.slice(0, 20) + " " + Math.round(r.left) + "~" + Math.round(r.right)); }
    const s = document.querySelector(".src").getBoundingClientRect(), w = document.querySelector(".wirit-watermark").getBoundingClientRect(); if (s.right > w.left - 10) o.push("푸터 겹침"); return o; });
  await pg.screenshot({ path: join(OUT, k + ".png") }); console.log(k, "|", c.t.join(" / ").replace(/<[^>]+>/g, ""), "|", (c.note || "").replace(/<[^>]+>/g, ""), bad.length ? "⚠️ " + bad.join("; ") : "✓"); }
await br.close();
