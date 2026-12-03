# 오늘의 신고가 — 마지막 실행

- 실행: 2026-12-03 (KST) · 방아쇠 `workflow_dispatch`
- 기준: 1000세대 이상 명부 · 전용 59·84 타입 · 최근 2개월 신고분
- 결과: **성공**
- 커밋: `664f7f1ca865bb71f801ead35baa28a3c2b93e12`

```

> @wirit/collectors@0.1.0 collect-singo /home/runner/work/claude/claude/packages/collectors
> tsx src/molitSingoCli.ts -- --today 2026-12-03 --months 2 --top 0 --sort price

   🔑 MOLIT_API_KEY: 166b… (64자) · 지문 4e34245e · 인코딩 안 됨
명부 지번 조회판 1050칸 (지번 겹쳐 버린 것 9칸)
🧩 주력 타입 등록부 82곳 (59·84 없는 단지의 세대수 최다 타입)
명부 1147개 단지 · 판정 지역 61/61 · 수집 성공 122회 / 실패 0회
→ 오늘의 신고가 0건
기간 2026-12-03
신고가 7건 · 돌파 0건
→ /home/runner/work/claude/claude/docs/daily/신고가재료-2026-12-03.md
→ data/datasets/singo-digest.json
→ data/singo-digest-alert.txt
```
