/**
 * 청약 단지 재료 모으기 — **Actions 전용** (작업 세션은 PDF·이미지를 못 받는다).
 *
 *   node scripts/danji-intake.mjs <공고번호> [공고번호…]
 *
 * 오너가 아침 제안에서 단지를 고르면(2026-12-31 「선택하면 자동으로 … 카드를 완성하는 루틴」)
 * 세션이 data/danji-intake-queue.txt 에 번호를 적어 푸시하고, 이 스크립트가 재료를 받아 둔다:
 *
 *   ① 청약홈 API  공고 원본 + **주택형별**(getAPTLttotPblancMdl / getRemndrLttotPblancMdl)
 *   ② 청약홈 공고 화면 → 입주자모집공고문 PDF → 글자·표만 저장
 *      (PDF 원본은 저장소에 안 둔다 — 건설사 저작물이라는 기존 규칙. sha256 만 남긴다)
 *   ③ 공고에 적힌 **공식 홈페이지** → 투시도·조감도 후보 사진 (robots.txt 가 허락할 때만)
 *
 * 여기서는 **판단하지 않는다.** 숫자를 카드에 옮기는 것도, 사진을 고르는 것도 세션이 한다.
 * 한 단계가 실패해도 나머지는 계속하고, 무엇이 안 됐는지 result.json 에 남긴다.
 *
 * 산출: data/review/danji-intake/<공고번호>/{result.json,api.json,notice.txt,notice-tables.json,photos/*}
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mayFetch, BOT } from "./lib-robots.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const nos = process.argv.slice(2).filter((a) => /^20\d{8}$/.test(a));
if (!nos.length) { console.error("사용법: node scripts/danji-intake.mjs <공고번호 10자리> …"); process.exit(1); }

const KEY = (process.env.DATA_GO_KR_API_KEY || "").trim();
const BASE = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1";
const UA = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 ${BOT}`;
const why = (e) => String(e?.cause?.code || e?.message || e).replaceAll(KEY || "\0", "***").slice(0, 300);

const get = (url, ms = 40000) => fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko" }, signal: AbortSignal.timeout(ms) });

async function api(op, no) {
  const q = new URLSearchParams({ page: "1", perPage: "200", "cond[HOUSE_MANAGE_NO::EQ]": no });
  const dec = /%[0-9A-F]{2}/i.test(KEY) ? decodeURIComponent(KEY) : KEY;
  const r = await fetch(`${BASE}/${op}?${q}`, { headers: { Authorization: `Infuser ${dec}` }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${op} HTTP ${r.status}`);
  const j = await r.json();
  /* 조건이 무시되면 남의 단지가 섞여 온다 — 번호가 다른 줄은 버린다 */
  return (j.data || []).filter((x) => String(x.HOUSE_MANAGE_NO) === no);
}

/* ── 투시도 후보 점수: 이름표(alt·파일명·주변 글)가 단지 전경을 말하는가 ── */
const GOOD = /조감도|투시도|bird.?s?.?eye|perspective|jogam|tusi|toosi/i;
const VIEW = /전경|야경|주경|외관|문주|main.?visual|visual|exterior|complex/i;
const BAD = /평면|커뮤니티|세대|인테리어|내부|거실|주방|로고|logo|지도|약도|map|위치|교통|팝업|popup|btn|icon|banner|plan|community|unit|주의|안내|일정|청약|이벤트|모델|배치도|사우나|라운지|수영장|헬스/i;
const SUB = /조감|투시|단지\s*(안내|배치|소개|정보)|갤러리|프리미엄|사업\s*(개요|안내)|gallery|complex|overview|business|premium/i;

async function photos(home, dir) {
  const out = { homepage: home, candidates: [], pages: [] };
  if (!home) return { ...out, status: "홈페이지 주소 없음" };
  const url = /^https?:/i.test(home) ? home : `https://${home}`;
  const ok = await mayFetch(url);
  if (!ok.ok) return { ...out, status: "받지 않음", why: ok.why };

  const { chromium } = createRequire(join(ROOT, "packages/renderer/package.json"))("playwright-core");
  const pin = process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium";
  const browser = await chromium.launch(existsSync(pin) ? { executablePath: pin } : {});
  try {
    const ctx = await browser.newContext({ userAgent: UA, locale: "ko-KR", viewport: { width: 1920, height: 1080 } });
    const found = new Map();
    const visit = async (link) => {
      const may = await mayFetch(link);
      if (!may.ok) { out.pages.push({ url: link, status: may.why }); return []; }
      const page = await ctx.newPage();
      try {
        const res = await page.goto(link, { waitUntil: "domcontentloaded", timeout: 45000 });
        await page.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => {});
        /* 스크롤해야 뜨는 사진(lazy)까지 불러온다 */
        await page.evaluate(async () => { for (let y = 0; y < Math.min(document.body.scrollHeight, 20000); y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } });
        await page.waitForTimeout(1200);
        const got = await page.evaluate(() => {
          const rows = [], seen = new Set();
          const add = (src, w, h, label, near) => { if (src && /^https?:/.test(src) && !seen.has(src)) { seen.add(src); rows.push({ src, w, h, label, near }); } };
          for (const el of document.querySelectorAll("*")) {
            const box = el.closest("section,article,li,figure,div");
            const near = (box?.innerText || "").replace(/\s+/g, " ").slice(0, 160);
            const label = [el.getAttribute("alt"), el.getAttribute("title"), el.getAttribute("aria-label")].filter(Boolean).join(" ");
            if (el.tagName === "IMG") {
              add(el.currentSrc || el.src, el.naturalWidth, el.naturalHeight, label, near);
              for (const a of ["data-src", "data-original", "data-lazy"]) { const v = el.getAttribute(a); if (v) add(new URL(v, location.href).href, 0, 0, label, near); }
            }
            const bg = getComputedStyle(el).backgroundImage.match(/url\(["']?(.*?)["']?\)/);
            if (bg) add(new URL(bg[1], location.href).href, 0, 0, label, near);
          }
          const links = [...document.querySelectorAll("a[href]")].map((a) => ({ href: a.href, text: (a.innerText || a.title || "").replace(/\s+/g, " ").trim().slice(0, 40) }));
          return { rows, links, title: document.title };
        });
        out.pages.push({ url: link, status: res?.status() ?? null, title: got.title, images: got.rows.length });
        for (const r of got.rows) if (!found.has(r.src)) found.set(r.src, { ...r, page: link });
        return got.links;
      } catch (e) { out.pages.push({ url: link, status: `열기 실패: ${why(e)}` }); return []; }
      finally { await page.close(); }
    };

    const links = await visit(url);
    const host = new URL(url).hostname.replace(/^www\./, "");
    const subs = [...new Map(links
      .filter((l) => { try { return new URL(l.href).hostname.replace(/^www\./, "") === host && (SUB.test(l.text) || SUB.test(l.href)); } catch { return false; } })
      .map((l) => [l.href.split("#")[0], l])).values()]
      .filter((l) => l.href.split("#")[0].replace(/\/$/, "") !== url.replace(/\/$/, ""))
      .sort((a, b) => Number(/조감|투시/.test(b.text)) - Number(/조감|투시/.test(a.text)));
    for (const l of subs.slice(0, 5)) await visit(l.href);

    const score = (r) => {
      const file = decodeURIComponent(new URL(r.src).pathname.split("/").pop() || "");
      const own = `${r.label} ${file}`;
      let s = 0;
      if (GOOD.test(own)) s += 60;
      if (VIEW.test(own)) s += 20;
      if (GOOD.test(r.near || "")) s += 15;
      if (BAD.test(own)) s -= 50;
      return s;
    };
    const ranked = [...found.values()].filter((r) => !/\.(svg|gif)(\?|$)/i.test(r.src)).map((r) => ({ ...r, score: score(r) })).sort((a, b) => b.score - a.score);

    mkdirSync(join(dir, "photos"), { recursive: true });
    const hashes = new Set();
    let tried = 0;
    for (const r of ranked) {
      if (out.candidates.length >= 10 || tried >= 60) break;
      if (r.w && (r.w < 900 || r.w / r.h < 1.15)) continue;       // 아는 크기가 작거나 세로로 길면 표지로 못 쓴다
      if (!(await mayFetch(r.src)).ok) continue;
      tried++;
      try {
        const res = await ctx.request.get(r.src, { timeout: 30000, headers: { Referer: r.page } });
        if (!res.ok()) continue;
        const buf = await res.body();
        const h = createHash("sha256").update(buf).digest("hex");
        if (buf.length < 40000 || hashes.has(h)) continue;
        hashes.add(h);
        const tmp = join(dir, "photos", "_raw");
        writeFileSync(tmp, buf);
        const name = `${String(out.candidates.length + 1).padStart(2, "0")}.jpg`;
        /* 카드 폭은 2160 이라 2400 이면 충분하다. 투명 배경 그림·세로 그림·너무 작은 그림은 버린다. */
        const py = spawnSync("python3", ["-c", `
import sys
from PIL import Image
im=Image.open(sys.argv[1]); w,h=im.size
if w<900 or h<400 or w/h<1.15 or w/h>3.2: sys.exit(3)
if im.mode in("RGBA","LA","P"):
    a=im.convert("RGBA").getchannel("A")
    if a.getextrema()[0]<250 and sum(a.resize((40,40)).getdata())/1600<235: sys.exit(3)
im=im.convert("RGB")
if w>2400: im=im.resize((2400,round(h*2400/w)),Image.LANCZOS)
im.save(sys.argv[2],quality=90); print(w,h)`, tmp, join(dir, "photos", name)], { encoding: "utf8" });
        rmSync(tmp, { force: true });
        if (py.status !== 0) continue;
        const [w, hh] = py.stdout.trim().split(" ").map(Number);
        out.candidates.push({ file: name, src: r.src, page: r.page, label: r.label || null, near: r.near || null, score: r.score, w, h: hh, sha256: h });
      } catch { /* 한 장 실패는 넘어간다 */ }
    }
    const best = out.candidates.filter((c) => c.score >= 60);
    out.status = !out.candidates.length ? "쓸 만한 사진 없음" : best.length === 1 ? "이름표로 확정 가능" : "골라야 함";
    return out;
  } finally { await browser.close(); }
}

async function notice(no, pageUrl, dir) {
  const page = pageUrl || `https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do?houseManageNo=${no}&pblancNo=${no}`;
  const may = await mayFetch(page);
  if (!may.ok) return { status: "받지 않음", why: may.why, page };
  const html = await (await get(page)).text();
  const m = html.match(/https?:\/\/[^"'\s]*getAtchmnfl\.do\?[^"'\s]+/);
  if (!m) return { status: "공고문 링크 없음", page, sample: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200) };
  const url = m[0].replaceAll("&amp;", "&");
  const may2 = await mayFetch(url);
  if (!may2.ok) return { status: "받지 않음", why: may2.why, url };
  const buf = Buffer.from(await (await get(url, 120000)).arrayBuffer());
  if (buf.subarray(0, 5).toString() !== "%PDF-") return { status: "PDF 가 아님", url, bytes: buf.length };
  const pdf = join(ROOT, "data/review/notices", `${no}.pdf`);       // .gitignore — 커밋되지 않는다
  mkdirSync(dirname(pdf), { recursive: true });
  writeFileSync(pdf, buf);
  const py = spawnSync("python3", ["-c", `
import sys,json,pdfplumber
txt=[];tab=[]
with pdfplumber.open(sys.argv[1]) as p:
    for i,pg in enumerate(p.pages,1):
        txt.append(f"##P{i}\\n"+(pg.extract_text() or ""))
        for t in pg.extract_tables(): tab.append({"page":i,"rows":[[(c or "").replace("\\n"," ") for c in r] for r in t]})
open(sys.argv[2]+"/notice.txt","w").write("\\n".join(txt)+"\\n")
json.dump(tab,open(sys.argv[2]+"/notice-tables.json","w"),ensure_ascii=False)
print(len(txt),sum(len(t) for t in txt))`, pdf, dir], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (py.status !== 0) return { status: "글자 추출 실패", url, bytes: buf.length, why: String(py.stderr).slice(-300) };
  const [pages, chars] = py.stdout.trim().split(" ").map(Number);
  return { status: chars > pages * 200 ? "성공" : "글자가 거의 없음(스캔본)", url, bytes: buf.length, sha256: createHash("sha256").update(buf).digest("hex"), pages, chars };
}

let bad = 0;
for (const no of nos) {
  const dir = join(ROOT, "data/review/danji-intake", no);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const r = { pblancNo: no, collectedAt: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " KST" };
  console.log(`\n🏢 ${no}`);

  const raw = {};
  for (const [kind, a, b] of [["apt", "getAPTLttotPblancDetail", "getAPTLttotPblancMdl"], ["remndr", "getRemndrLttotPblancDetail", "getRemndrLttotPblancMdl"]]) {
    try {
      const detail = await api(a, no);
      if (!detail.length) continue;
      Object.assign(raw, { kind, detail, models: await api(b, no) });
      break;
    } catch (e) { r.apiError = why(e); }
  }
  writeFileSync(join(dir, "api.json"), JSON.stringify(raw, null, 1) + "\n");
  r.api = raw.detail ? { status: "성공", kind: raw.kind, models: raw.models.length } : { status: "실패", why: r.apiError || "이 번호의 공고가 없음" };
  const row = raw.detail?.[0] || {};
  r.name = row.HOUSE_NM || null;
  try { r.notice = await notice(no, row.PBLANC_URL, dir); } catch (e) { r.notice = { status: "실패", why: why(e) }; }
  try { r.photos = await photos(row.HMPG_ADRES, dir); } catch (e) { r.photos = { status: "실패", why: why(e), candidates: [] }; }
  writeFileSync(join(dir, "result.json"), JSON.stringify(r, null, 1) + "\n");
  console.log(`   이름 ${r.name}\n   API ${r.api.status} · 주택형 ${r.api.models ?? 0}개 ${r.api.why || ""}\n   공고문 ${r.notice.status} ${r.notice.why || ""}\n   사진 ${r.photos.status} · 후보 ${r.photos.candidates.length}장 ${r.photos.why || ""}`);
  if (r.api.status !== "성공" || r.notice.status !== "성공") bad++;
}
process.exit(bad ? 1 : 0);
