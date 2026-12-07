# 분석 화면 단순화 추적성

ID 정의는 [요구사항](requirements.md), [수용 기준](acceptance-criteria.md), [테스트 시나리오](test-scenarios.md)를 따른다.

| REQ | AC | TC | 근거 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md | T1 |
| REQ-01 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-03 | api-spec.md | T1 |
| REQ-02 | AC-03 | TC-04 | ui-spec.md | T1 |
| REQ-03 | AC-04 | TC-05 | api-spec.md | T2 |
| REQ-03 | AC-04 | TC-06 | ui-spec.md | T2 |
| REQ-04 | AC-05 | TC-07 | api-spec.md | T3 |
| REQ-05 | AC-06 | TC-08 | ui-spec.md | T4 |
| REQ-01 | AC-07 | TC-09 | test-scenarios.md | T4 |
| REQ-02 | AC-07 | TC-09 | test-scenarios.md | T4 |
| REQ-03 | AC-07 | TC-09 | test-scenarios.md | T4 |
| REQ-04 | AC-07 | TC-09 | test-scenarios.md | T4 |
| REQ-05 | AC-07 | TC-09 | test-scenarios.md | T4 |

기능 테스트 실행 상태는 `not-run`이다. 구현 PR에서 각 시나리오 결과를 기록한다.
