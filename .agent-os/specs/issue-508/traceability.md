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
- T2(AC-05, AC-06): TC-05를 `scripts/pr-feedback-detector-test.sh`(첫 시도 1회 재실행·같은 run 중복 요청 방지·진행 중 대기·재실행 실패의 반려 전달·재실행 통과·대체된 head·run ID 누락·run 조회 실패·재실행 권한 거부·`ACTION_REQUIRED`·일반 실패 동반·비대상 PR·읽기 전용 기본 동작)에, TC-06을 같은 파일의 `--measure-latency` 사례(새 이슈 3분·댓글 갱신 3분·재실행 최종 3분/최초 8분·기록 없음)에 추가했습니다. `scripts/pr-feedback-workflow-test.sh`는 `--rerun-transient` 전달, `actions: read`, 지연 측정 요약 연결을 고정합니다. Claude 폴백 세션에서 셸 실행 권한이 거부되어 로컬 실행 결과는 없으며, 수용 기준 체크는 PR CI `Workflow CI` 통과를 확인한 뒤 표시합니다.

## 운영 검증 기록

- 머지 후 첫 대상 CI 실패의 PR·실행·반려 링크, 실패 확정 시각, 반려 게시 시각과 소요 분은 워크플로 실행 요약의 `CI rejection latency`에서 옮겨 적습니다. 현재 대기 중입니다.
