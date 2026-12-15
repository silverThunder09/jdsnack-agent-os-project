# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T2 |
| REQ-02 | AC-02 | TC-02 | api-spec.md | T2 |
| REQ-02 | AC-03 | TC-03 | api-spec.md | T2 |
| REQ-03 | AC-04 | TC-04 | api-spec.md | T2 |
| REQ-04 | AC-05 | TC-05 | api-spec.md | T1 |
| REQ-05 | AC-06 | TC-06 | api-spec.md, ui-spec.md | T3 |
| REQ-06 | AC-07 | TC-07 | ../../standards/doc-lifecycle.md | T2 |

## 검증 기록

- 위 표의 T1 행(요구사항 4·합격기준 5·테스트 5)을 [디스패처 대역 테스트](../../../scripts/loop-dispatcher-test.sh)로 검증했습니다. Linux에서 네 작업의 목록 지연, 선점, 시간 초과, 재실행과 기존 1슬롯 회귀가 통과했습니다. 공용 GitHub 대역을 사용하는 [워커 회귀](../../../scripts/loop-worker-test.sh)와 결정 엔진 테스트 7건이 통과했으며, 갱신한 활성 Spec으로 엔진이 T2를 선택했습니다.
- #519 수정에서 TC-05에 버그·반려 수리의 대기열 라벨 추가 실패와 재실행 시 기존 댓글을 재사용하는 시나리오를 추가했습니다.
- T2 행(요구사항 1·2·3·6, 합격기준 1~4·7)은 [디스패처 대역 테스트](../../../scripts/loop-dispatcher-test.sh)의 TC-01·02·03·04, [결정 엔진 테스트](../../../scripts/autonomous_spec_loop_test.py)의 TC-02~04, [실행기 대역 테스트](../../../scripts/autonomous-spec-loop-test.sh)의 TC-03 승격·TC-07 문서 하네스 시나리오로 검증합니다. 폴백 구현 세션에서는 로컬 실행이 권한 제한으로 수행되지 않아 PR CI 결과를 검증 기록으로 사용합니다.
- #522 수정에서 TC-04의 보관 링크 경로 충돌을 양쪽 배정 순서로 검증했습니다. 결정 엔진 테스트 12건과 AI 준비도 검사가 통과했습니다. 로컬 셸 테스트는 Windows 샌드박스의 Bash 시작 오류로 실행하지 못했습니다.
- T3의 REQ-05·AC-06·TC-06은 디스패처와 워커 대역 테스트로 검증했습니다. 79·80·81% 경계, 기준 변경, 신뢰·만료 검사, 기존 작업 보존, 상태 댓글과 Actions 변수 연결을 확인했습니다. Linux에서 디스패처·워커·실행기 회귀(TC-01~05·TC-07), 활성 Spec 문서 하네스가 통과했고, 결정 엔진 테스트 12개가 통과했습니다.
- 운영자에게 표시할 결과는 [운영 표시 계약](ui-spec.md)을 따릅니다.
