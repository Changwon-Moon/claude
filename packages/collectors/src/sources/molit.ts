/**
 * 국토부 실거래가 수집 (네트워크·키 필요 → GitHub Actions).
 * 아파트 매매: 상세(getRTMSDataSvcAptTradeDev) 우선, 실패 시 기본(getRTMSDataSvcAptTrade) 폴백.
 * (활용신청 종류에 따라 상세/기본 중 하나만 열려 있어도 동작하도록.)
 * MOLIT_API_KEY 필요(공공, 무료). 세션은 네트워크 차단이라 Actions에서 실행.
 */
import { parseAptTrades, parseTotalCount, apiError, type AptTrade } from "../parse/molit.js";

const HOST = "https://apis.data.go.kr/1613000";
// 상세(Dev, 영문태그·해제/거래유형 필드) → 기본(한글태그) 순으로 시도
const ENDPOINTS = [
  `${HOST}/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev`,
  `${HOST}/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade`,
];

/**
 * 서비스키 정규화 — 공공데이터포털의 '인코딩 키'와 '디코딩 키' 어느 쪽이 등록됐든
 * URL에 안전한 형태(퍼센트 인코딩)로 통일한다.
 */
export function encKey(raw: string): string {
  try {
    return encodeURIComponent(decodeURIComponent(raw));
  } catch {
    return encodeURIComponent(raw);
  }
}

/** 상태·본문을 함께 반환하는 GET(403 등도 본문 확보해 진단) */
async function getRaw(url: string, timeoutMs = 15000): Promise<{ status: number; body: string }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "wirit-collector/0.1" } });
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(t);
  }
}

/**
 * 한 페이지 요청 — endpoint·key·params → 정상 XML 본문. 실패 시 사유 throw
 *
 * ⚠️ **연결 실패도 재시도한다** (2026-08-26).
 * 예전엔 `getRaw` 가 던지면(=`fetch failed`, 응답이 아예 없음) 이 루프를 **그대로 빠져나갔다.**
 * 그래서 **HTTP 500 은 3번 두드리고, 연결 실패는 1번**이었다 — 정확히 거꾸로다.
 * 백오프가 필요한 쪽은 「서버가 답은 했는데 500」보다 「연결 자체가 안 열림」이다.
 *
 * 2026-08-26 아침 신고가가 이 자리에서 무너졌다: 18회 시도가 전부 `fetch failed` 였고
 * 한 번도 다시 두드리지 않았다. 그날 예약·자동재시도·수동 4번이 모두 같은 이유로 접혔다.
 *
 * ⚠️ 그래도 **인증 오류(401/403)는 재시도하지 않는다** — 키 문제는 두드려도 안 열린다.
 *
 * 📤 **export 인 이유**: 분양권전매 수집기(`sources/silv.ts`)가 같은 서비스(1613000)의
 * 같은 파라미터 꼴(LAWD_CD·DEAL_YMD)을 쓴다. 재시도·백오프·인증오류 판단을 복사하면
 * 위의 08-26 교훈이 한쪽에만 남는다 — 실제로 곡선 수집기가 그렇게 갈라져 60분을 태웠다.
 */
export async function fetchPage(endpoint: string, key: string, lawdCd: string, dealYmd: string, page: number, rows: number, timeoutMs = 15000): Promise<string> {
  const url = `${endpoint}?serviceKey=${encKey(key)}&LAWD_CD=${lawdCd}&DEAL_YMD=${dealYmd}&pageNo=${page}&numOfRows=${rows}`;
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { status, body } = await getRaw(url, timeoutMs);
      if (status === 200) {
        const err = apiError(body);
        if (err) throw new Error(`API본문오류: ${err}`);
        return body;
      }
      last = `HTTP ${status}${body ? " · " + body.replace(/\s+/g, " ").slice(0, 160) : ""}`;
      if (status === 403 || status === 401) break; // 인증 문제는 재시도 무의미
    } catch (e) {
      /* 본문이 200 인데 API 가 오류를 적어 보낸 경우는 재시도해도 같다 — 그대로 올린다. */
      if (e instanceof Error && e.message.startsWith("API본문오류:")) throw e;
      last = e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 2 ** attempt * 1000));
  }
  throw new Error(last || "요청 실패");
}

/** 구·월 한 달치 아파트 매매 전 건 수집. 엔드포인트(상세→기본) 자동 선택 후 전 페이지 */
export async function fetchAptTradesMonth(
  lawdCd: string,
  dealYmd: string,
  key: string,
  opts: { rows?: number; maxPages?: number } = {},
): Promise<AptTrade[]> {
  const rows = opts.rows ?? 1000;
  const maxPages = opts.maxPages ?? 20;

  // 1페이지로 동작하는 엔드포인트 결정
  let endpoint = "";
  let firstXml = "";
  const errs: string[] = [];
  for (const ep of ENDPOINTS) {
    try {
      firstXml = await fetchPage(ep, key, lawdCd, dealYmd, 1, rows);
      endpoint = ep;
      break;
    } catch (e) {
      errs.push(`${ep.split("/").pop()}: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (!endpoint) {
    throw new Error(
      `모든 엔드포인트 실패 — ${errs.join(" | ")}\n` +
        `↳ 403이면: (a) 방금 신청한 키의 전파 지연(최대 1~2시간) 또는 (b) 해당 API 활용신청 미완(상세/기본). ` +
        `공공데이터포털 마이페이지에서 '아파트 매매 실거래가 상세/자료' 승인 상태 확인.`,
    );
  }

  const all: AptTrade[] = [...parseAptTrades(firstXml)];
  const total = parseTotalCount(firstXml);
  for (let page = 2; page <= maxPages; page++) {
    if (all.length >= total) break;
    const xml = await fetchPage(endpoint, key, lawdCd, dealYmd, page, rows);
    const batch = parseAptTrades(xml);
    all.push(...batch);
    if (batch.length < rows) break;
  }
  return all;
}

/* ───────────────────────────── 아파트 전월세 실거래 ─────────────────────────────
 * 매매와 동일 방식(LAWD_CD·DEAL_YMD·페이지네이션). 전월세 전용 엔드포인트만 다르다.
 * 활용신청은 '아파트 전월세 자료'가 매매와 별도 승인 대상이다(403이면 승인/전파 확인).
 */
const RENT_ENDPOINTS = [
  `${HOST}/RTMSDataSvcAptRent/getRTMSDataSvcAptRent`,
];

/** 구·월 한 달치 아파트 전월세 전 건 수집(전 페이지). */
export async function fetchAptRentsMonth(
  lawdCd: string,
  dealYmd: string,
  key: string,
  opts: { rows?: number; maxPages?: number } = {},
): Promise<import("../parse/molit.js").AptRent[]> {
  const { parseAptRents } = await import("../parse/molit.js");
  const maxPages = opts.maxPages ?? 40;
  /* 2026-12-29: 전월세 서비스가 **1건 조회(문 두드림)는 되는데 1000건 조회는 40곳 전부 실패**했다.
   * 큰 응답을 제때 못 만드는 날이 있다 → 기다림을 30초로 늘리고, 그래도 안 되면 300건씩 나눠 받는다.
   * 페이지를 끝까지 넘기므로 받는 건수는 같다. */
  const RENT_TIMEOUT = 30000;
  const rowPlan = opts.rows ? [opts.rows] : [1000, 300];
  let rows = rowPlan[0];

  let endpoint = "";
  let firstXml = "";
  const errs: string[] = [];
  for (const n of rowPlan) {
    for (const ep of RENT_ENDPOINTS) {
      try { firstXml = await fetchPage(ep, key, lawdCd, dealYmd, 1, n, RENT_TIMEOUT); endpoint = ep; rows = n; break; }
      catch (e) { errs.push(`${ep.split("/").pop()}(${n}건): ${e instanceof Error ? e.message : e}`); }
    }
    if (endpoint) break;
  }
  if (!endpoint) {
    throw new Error(
      `전월세 엔드포인트 실패 — ${errs.join(" | ")}\n` +
        `↳ 403이면: (a) 키 전파 지연(최대 1~2시간) 또는 (b) '아파트 전월세 실거래가 자료' 활용신청 미승인. ` +
        `공공데이터포털 마이페이지에서 승인 상태 확인(매매와 별도).`,
    );
  }

  const all = [...parseAptRents(firstXml)];
  const total = parseTotalCount(firstXml);
  for (let page = 2; page <= maxPages; page++) {
    if (all.length >= total) break;
    const xml = await fetchPage(endpoint, key, lawdCd, dealYmd, page, rows, RENT_TIMEOUT);
    const batch = parseAptRents(xml);
    all.push(...batch);
    if (batch.length < rows) break;
  }
  return all;
}
