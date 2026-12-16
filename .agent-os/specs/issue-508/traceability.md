# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | api-spec.md | T1 |
| REQ-03 | AC-04 | TC-04 | api-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | api-spec.md | T2 |
| REQ-05 | AC-06 | TC-06 | ui-spec.md | T2 |

## 검증 기록

- T1(AC-01~AC-04): TC-01~TC-04를 `scripts/file-review-rejection-test.sh`(CI 반려 생성·근거·제외 대상·중복·동시 처리·응답 유실·연속 상한·초기화), `scripts/pr-feedback-detector-test.sh`(check 분류·`ci.required_passed`), `scripts/pr-feedback-workflow-test.sh`(워크플로 연결), `scripts/loop-dispatcher-test.sh`·`scripts/loop-worker-test.sh`(같은 브랜치 `repair` 배정)에 추가했습니다. Claude 폴백 세션에서 셸 실행 권한이 거부되어 로컬 실행 결과는 없으며, 수용 기준 체크는 PR CI `Workflow CI` 통과를 확인한 뒤 표시합니다.
- T2(AC-05, AC-06)는 구현 전입니다. 머지 후 운영 측정은 첫 대상 CI 실패를 기다립니다.
