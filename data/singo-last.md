# 오늘의 신고가 — 마지막 실행

- 실행: 2026-12-25 (KST) · 방아쇠 `workflow_dispatch`
- 기준: 1000세대 이상 명부 · 전용 59·84 타입 · 최근 2개월 신고분
- 결과: **성공**
- 커밋: `3cef7508e09e57b6db0e4d9d40728d32be270c4b`

```

> @wirit/collectors@0.1.0 collect-singo /home/runner/work/claude/claude/packages/collectors
> tsx src/molitSingoCli.ts -- --today 2026-12-25 --months 2 --top 0 --sort price

   🔑 MOLIT_API_KEY: 166b… (64자) · 지문 4e34245e · 인코딩 안 됨
명부 지번 조회판 1050칸 (지번 겹쳐 버린 것 9칸)
🧩 주력 타입 등록부 82곳 (59·84 없는 단지의 세대수 최다 타입)
명부 1147개 단지 · 판정 지역 61/61 · 수집 성공 122회 / 실패 0회
→ 오늘의 신고가 2건
  · 수원시영통구 매탄위브하늘채 34평 10.27억 (전용 84.7807㎡ 17층 2026-12-01 · 직전 9.5억 2026-11-04 · 3,391세대)
  · 용인시수지구 현대 34평 14.15억 (전용 84.51㎡ 13층 2026-12-21 · 직전 13.9억 2026-11-04 · 1,168세대)
기간 2026-12-25
신고가 2건 · 돌파 1건
→ /home/runner/work/claude/claude/docs/daily/신고가재료-2026-12-25.md
→ data/datasets/singo-digest.json
→ data/singo-digest-alert.txt
```
