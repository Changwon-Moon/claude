# 청약홈 수집 마지막 실행

- 실행: 2026-12-11 (KST) · 방아쇠 `schedule`
- 조건: 최근 7일 이내 · 소재 문턱 45점
- 결과: **성공**
- 커밋: `b7ed16c094c252bad3f8bcd9eeb84e4a8f77da57`

## 수집 로그
```

> @wirit/collectors@0.1.0 collect-applyhome /home/runner/work/claude/claude/packages/collectors
> tsx src/applyhomeCli.ts -- --today 2026-12-11 --within 7

   🔑 DATA_GO_KR_API_KEY: 166b… (64자) · 지문 4e34245e · 인코딩 안 됨
   🔑 MOLIT_API_KEY(참고): 166b… (64자) · 지문 4e34245e · 인코딩 안 됨
   ↳ 두 Secret 은 **같은 키**입니다
   🔑 청약홈 인증 방식: Authorization 헤더
· APT 분양정보 — 전체 0건
   🔑 청약홈 인증 방식: Authorization 헤더
· APT 무순위/잔여세대 — 전체 0건

✅ 2026-12-11 기준 최근 7일 이내·접수중 0건
   (오늘 새로 뜬 공고 없음 — 이것도 사실이다. 빈 결과와 실패는 다르다)
```

## 소재 등록
```
청약홈 소재 등록 — 새로 0건 · 갱신 0건 · 지난 것 정리 3건 · 보드 총 174건
   (문턱 넘은 새 공고 없음 — 알림 보내지 않음)
```
