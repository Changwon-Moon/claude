# 분양권전매 API — 수집 보고

- 실행: 2026-12-11
- 결과: 수집 6 · 스킵 0 · 실패 0 · 유효거래 523건

- 표본: 평택시 202612
- 구분 집계: 분양권 0 · 입주권 0 · 미상 523
- 태그 판정: 🔴 구분 칸을 **하나도 못 읽었다** — 태그 이름이 틀렸다. 아래 원본에서 실제 이름을 찾아 parse/silv.ts 의 toKind 후보에 넣을 것

> 이 대조표가 있는 이유: 세션 컨테이너는 data.go.kr 이 막혀 있어 이 API 를 한 번도
> 직접 불러 본 적이 없다. 파서의 태그 이름은 **유추로 시작했고 실제로 한 번 틀렸다**
> (2026-08-28: `dealTypeNm` 을 찾았는데 실제 칸은 `ownershipGbn` 이었다).
> 그래서 무엇이 왔는지를 코드가 아니라 **응답이** 말하게 한다.

## 구분 칸에 실제로 들어온 값

| 원값 | 건수 |
|---|---|
| `(빈칸)` | 501 |
| `입` | 22 |

## 응답에 있던 태그 이름 전부

```
aptNm · buyerGbn · cdealDay · cdealType · dealAmount · dealDay · dealMonth · dealYear · dealingGbn · estateAgentSggNm · excluUseAr · floor · item · jibun · ownershipGbn · sggCd · sggNm · slerGbn · umdNm
```

## 원본 item 한 건

```xml
<item><aptNm>평택푸르지오센터파인</aptNm><buyerGbn>개인</buyerGbn><cdealDay> </cdealDay><cdealType> </cdealType><dealAmount>49,389</dealAmount><dealDay>10</dealDay><dealMonth>12</dealMonth><dealYear>2026</dealYear><dealingGbn>직거래</dealingGbn><estateAgentSggNm> </estateAgentSggNm><excluUseAr>84.912</excluUseAr><floor>16</floor><jibun>가-</jibun><ownershipGbn> </ownershipGbn><sggCd>41220</sggCd><sggNm>평택시</sggNm><slerGbn>개인</slerGbn><umdNm>현덕면 화양리</umdNm></item>
```
