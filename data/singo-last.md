# 오늘의 신고가 — 마지막 실행

- 실행: 2026-12-18 (KST) · 방아쇠 `schedule`
- 기준: 1000세대 이상 명부 · 전용 59·84 타입 · 최근 2개월 신고분
- 결과: **성공**
- 커밋: `b6799e3d835899591cb8ff5a86061abba1bf415c`

```

> @wirit/collectors@0.1.0 collect-singo /home/runner/work/claude/claude/packages/collectors
> tsx src/molitSingoCli.ts -- --today 2026-12-18 --months 2 --top 0 --sort price

   🔑 MOLIT_API_KEY: 166b… (64자) · 지문 4e34245e · 인코딩 안 됨
명부 지번 조회판 1050칸 (지번 겹쳐 버린 것 9칸)
🧩 주력 타입 등록부 82곳 (59·84 없는 단지의 세대수 최다 타입)
명부 1147개 단지 · 판정 지역 61/61 · 수집 성공 122회 / 실패 0회
→ 오늘의 신고가 3건
  · 성북구 롯데캐슬클라시아 34평 19.9억 (전용 84.9757㎡ 29층 2026-11-28 · 직전 19.7억 2026-10-20 · 2,033세대)
  · 성남시수정구 단대푸르지오 34평 13.3억 (전용 84.74㎡ 16층 2026-11-27 · 직전 13억 2026-11-04 · 1,015세대)
  · 동대문구 대림e-편한세상 34평 12.93억 (전용 84.972㎡ 2층 2026-11-19 · 직전 12.65억 2026-10-17 · 1,378세대)
기간 2026-12-18
신고가 3건 · 돌파 0건
→ /home/runner/work/claude/claude/docs/daily/신고가재료-2026-12-18.md
→ data/datasets/singo-digest.json
→ data/singo-digest-alert.txt
```
