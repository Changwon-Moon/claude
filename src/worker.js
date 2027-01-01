/**
 * 카톡 공유 페이지 게이트 (Cloudflare Workers) — 관제탑과 **같은 비밀번호**를 쓴다.
 *
 * 관제탑 워커(packages/tower-worker)와 다른 점은 하나: 비밀번호가 없으면 **닫는다**.
 * 첫 배포 뒤 비밀번호가 들어가기 전 몇 초도 열어 두지 않으려는 것이다
 * (오너 2026-07-27 「쓸 데 없이 열린 문은 닫는다」).
 */
const COOKIE = "ws";
const MAX_AGE = 60 * 60 * 24 * 180; // 180일 — 매일 아침 쓰는 화면이라 길게 둔다

async function tokenOf(pw) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wirit-share::${pw}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function loginPage(message, status = 200) {
  return new Response(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>카톡 공유</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#141821;color:#fff;
font:16px/1.5 "Pretendard","Apple SD Gothic Neo",system-ui,sans-serif}
form{width:100%;max-width:340px}h1{font-size:26px;margin:0 0 6px;letter-spacing:-.02em}p{margin:0 0 20px;color:#aeb8c4}
input,button{width:100%;min-height:52px;border-radius:12px;font:inherit;border:0;padding:0 16px}
input{background:#fff;color:#141821}button{margin-top:10px;background:#2e6bff;color:#fff;font-weight:700}
</style></head><body><form method="POST" action="/__login"><h1>카톡 공유</h1><p>${message}</p>
<input type="password" name="pw" autocomplete="current-password" aria-label="비밀번호" placeholder="비밀번호" autofocus>
<button type="submit">들어가기</button></form></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

export default {
  async fetch(request, env) {
    const pw = env.TOWER_PASSWORD;
    if (!pw) return new Response("준비 중입니다. 잠시 뒤 다시 열어 주세요.", { status: 503 });

    const expected = await tokenOf(pw);
    const url = new URL(request.url);

    if (url.pathname === "/__login") {
      if (request.method !== "POST") return loginPage("관제탑과 같은 비밀번호를 넣어 주세요.");
      const form = await request.formData();
      if (!safeEqual(String(form.get("pw") ?? ""), pw)) return loginPage("비밀번호가 맞지 않아요. 다시 넣어 주세요.", 401);
      return new Response(null, {
        status: 302,
        headers: {
          Location: "/",
          "Set-Cookie": `${COOKIE}=${expected}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}`,
        },
      });
    }

    const found = (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
    if (!found || !safeEqual(found[1], expected)) return loginPage("관제탑과 같은 비밀번호를 넣어 주세요.");

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set("X-Robots-Tag", "noindex, nofollow");
    // 카드 파일 이름엔 내용 지문이 들어 있어 오래 둬도 된다. 나머지는 늘 새로 받는다.
    out.headers.set("Cache-Control", url.pathname.startsWith("/c/") && res.ok ? "private, max-age=604800" : "no-store");
    return out;
  },
};
