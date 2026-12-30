/**
 * robots.txt 를 읽고 이 주소를 받아도 되는지 답한다 (순수 판정 + 얇은 fetch).
 *
 * 분양 홈페이지 투시도를 자동으로 받을 때 쓴다. 사이트가 막아 두었으면 **받지 않고**
 * 오너에게 사진을 부탁한다 — 우회하지 않는다(2026-12-31. xi.co.kr 이 실제로 막아 둔다).
 */
export const BOT = "wirit-note-bot";

/** robots.txt 본문 → 우리에게 적용되는 규칙 [{allow, path}] */
export function rulesFor(text, bot = BOT) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "user-agent") {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (k === "allow" || k === "disallow") && v) cur.rules.push({ allow: k === "allow", path: v });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && bot.includes(a)));
  return (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}

/** 가장 길게 맞는 규칙이 이긴다. 같으면 Allow 가 이긴다(RFC 9309). */
export function allowed(rules, path) {
  let best = null;
  for (const r of rules) {
    const end = r.path.endsWith("$");
    const body = (end ? r.path.slice(0, -1) : r.path).split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    if (!new RegExp(`^${body}${end ? "$" : ""}`).test(path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

const cache = new Map();
/** { ok, why } — 4xx 는 '규칙 없음 = 허용', 5xx·연결 실패는 '모름 = 받지 않음' */
export async function mayFetch(url) {
  const u = new URL(url);
  if (!cache.has(u.origin)) {
    let v;
    try {
      const r = await fetch(`${u.origin}/robots.txt`, { headers: { "User-Agent": BOT }, signal: AbortSignal.timeout(15000) });
      if (r.ok) {
        const t = await r.text();
        v = /^\s*</.test(t) ? { rules: [] } : { rules: rulesFor(t) };   // 없는 주소에 HTML 을 주는 사이트
      } else v = r.status < 500 ? { rules: [] } : { err: `robots.txt HTTP ${r.status}` };
    } catch (e) { v = { err: `robots.txt 확인 실패: ${e?.cause?.code || e?.message}` }; }
    cache.set(u.origin, v);
  }
  const v = cache.get(u.origin);
  if (v.err) return { ok: false, why: v.err };
  return allowed(v.rules, u.pathname + u.search) ? { ok: true } : { ok: false, why: "사이트가 robots.txt 로 자동 접근을 막아 둠" };
}
