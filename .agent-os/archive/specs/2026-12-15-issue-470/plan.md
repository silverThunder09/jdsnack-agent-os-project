# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-15입니다. 티켓별 검증 결과는 [추적성](traceability.md)에 기록하고 [완료 정의](../../../standards/definition-of-done.md)를 적용합니다.

### T1. 네 종류의 배정을 목록에서 확인하기

- 상태: `completed`
- 의존성은 없습니다.
- paths: [scripts/loop-dispatcher.sh, scripts/loop-dispatcher-test.sh, scripts/test-fixtures/fake-gh/gh, .agent-os/operations/loop-worker.md, .agent-os/specs/2026-12-15-issue-470/]
- 새 티켓·승격 이슈와 기존 버그·반려 수리 이슈의 배정을 각각 목록에서 확인합니다. 가시성 지연과 재실행에서 중복 배정을 막고 실패 시 항목 번호와 사유를 남깁니다.
- AC-05와 TC-05를 완료하고 현재 1슬롯 회귀를 확인합니다.
- 결과: 네 종류의 배정 반영 확인과 재실행 중복 방지를 구현했고, 디스패처 TC-05·기본 1슬롯 회귀, 워커 회귀, 결정 엔진 7건, 백엔드 전체 테스트, 프론트엔드 린트·단위 테스트를 검증했습니다.

### T2. 경로가 겹치지 않는 두 Spec의 티켓을 배정하기

- 상태: `completed`
- 의존성은 T1입니다.
- paths: [AGENTS.md, .agent-os/adr/, .agent-os/product/decisions.md, .agent-os/product/roadmap.md, .agent-os/product/spec-backlog.md, .agent-os/product/spec-queue.json, .agent-os/specs/2026-12-15-issue-470/, .agent-os/standards/, .agent-os/operations/loop-worker.md, .agent-os/operations/pr-automation-loop.md, docs/architecture/system-overview.md, scripts/autonomous_spec_loop.py, scripts/autonomous_spec_loop_test.py, scripts/autonomous-spec-loop.sh, scripts/autonomous-spec-loop-test.sh, scripts/docs-harness.sh, scripts/loop-common.sh, scripts/loop-dispatcher.sh, scripts/loop-dispatcher-test.sh]
- 엔진의 준비 티켓 선택부터 디스패처의 슬롯·차단·경로 판정, 실행기의 Spec 승격·보관 계약까지 연결합니다. 두 활성 Spec과 단일 승격 예약을 대역으로 검증합니다. 현재 Actions 기본값은 1로 실행하며, 운영 설정 연결은 T3에서 완료합니다.
- 활성 Spec 상한 변경을 구현하는 PR에서 ADR을 작성해 [결정 색인](../../../product/decisions.md)에 등록합니다. [문서 생명주기](../../../standards/doc-lifecycle.md)를 기준으로 하네스 검사와 운영 문서의 관련 참조를 맞추고, [시스템 흐름도](../../../../docs/architecture/system-overview.md)를 갱신합니다.
- AC-01~AC-04와 AC-07을 TC-01~TC-04, TC-07로 검증하고 T1 재검증을 수행합니다.
- 결과: 엔진의 활성 Spec 2개·Spec별 준비 티켓·`paths:` 겹침 판정·승격 범위(`promotion-plan`/`validate-promotion`), 디스패처의 `JDSNACK_LOOP_SLOTS` 정원·차단·단독 배정 반복, 문서 하네스의 2개 상한과 ADR-037·생명주기 갱신을 구현하고 TC-01~04·TC-07 대역 테스트를 추가했습니다. Claude 폴백 세션에서는 테스트 실행 명령이 권한 승인 대기로 거부되어 로컬 실행을 하지 못했으며, 검증은 PR CI 게이트 결과로 확인합니다.

### T3. 주간 사용률 제한을 적용하고 Actions 설정에 연결하기

- 상태: `completed`
- 의존성은 T2입니다.
- paths: [.github/workflows/autonomous-loop.yml, .agent-os/operations/loop-worker.md, .agent-os/specs/2026-12-15-issue-470/, scripts/loop-common.sh, scripts/loop-dispatcher.sh, scripts/loop-dispatcher-test.sh, scripts/loop-worker.sh, scripts/loop-worker-test.sh, scripts/test-fixtures/fake-gh/gh]
- 신뢰된 워커 상태 댓글의 주간 사용률을 신규 배정 정원에 반영합니다. Actions 슬롯 설정을 연결하고, PC 워커와 설정을 맞추는 방법과 기준 초과 시 동작을 [워커 운영 정본](../../../operations/loop-worker.md)에 기록합니다.
- AC-06과 TC-06을 완료합니다. Actions 설정 연결 뒤 TC-01~TC-05와 TC-07을 재검증해 기본 1슬롯과 선택적 2슬롯의 전체 흐름을 확인합니다.
- 결과: 워커 주간 사용률과 초기화 시각을 Actions 신규 배정 정원에 연결했고, 디스패처·워커·실행기 회귀(TC-01~07), 결정 엔진 12개, 활성 Spec 문서 하네스, 백엔드 전체 테스트와 프론트엔드 린트·단위 테스트를 검증했습니다.
