# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-01 | AC-03 | TC-03 | api-spec.md | T1 |
| REQ-03 | AC-04 | TC-04 | ui-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | api-spec.md | T1 |
| REQ-02 | AC-06 | TC-06 | api-spec.md | T2 |
| REQ-02 | AC-07 | TC-07 | api-spec.md | T2 |
| REQ-05 | AC-08 | TC-08 | ui-spec.md | T2 |

## 검증 기록

- T1·T2는 미구현이며 테스트 결과는 대기 중입니다. 각 티켓에서 명령·결과·현재 head의 CI 출처를 기록합니다.
- 대표 fixture 프롬프트 바이트 수는 구현 전후 측정 후 기록합니다.

## 운영 검증 기록

- 기준은 Issue #507의 2026-12-14 사례 4건 중 #497 1건입니다.
- 머지 후 관찰 PR 0건, 실제 비교 결과 미측정입니다. [운영 검증 시나리오](test-scenarios.md#운영-검증)에 따라 3건 이상 확보한 후 PR·head·run 링크와 건수/비율을 기록합니다.
