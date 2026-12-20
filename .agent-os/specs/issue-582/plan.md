# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-20입니다. 각 티켓은 독립 PR로 구현·회귀 검증·운영 문서 및 [추적성](traceability.md) 갱신까지 수행합니다. [완료 정의](../../standards/definition-of-done.md) 및 [문서 생명주기](../../standards/doc-lifecycle.md)를 따릅니다. 기존 활성 Spec과 예상 경로가 겹치는 경우 디스패처의 경로 충돌 방지 규칙을 적용합니다.

### T1. Windows 러너에서 디스패처 큐 등록 및 대기 측정

- 상태: `completed`
- 결과: Windows Git Bash 디스패처와 네이티브 명령 호환 처리, 큐 계약 회귀 fixture, 운영·과금 추정 및 ADR·결정 색인을 반영했습니다. 게시 전 검사에서 실패한 자율 루프 fixture의 상속 슬롯 설정을 격리했습니다. Ruby workflow 계약·Windows Python/jq fixture·문서 정적 검증은 통과했고, 수정 후 셸 회귀 재실행은 Git Bash Win32 error 5 및 WSL E_ACCESSDENIED와 권한 요청 실패로 미확인입니다. 실제 큐 등록·대기 측정은 main 반영 후, 표준 색인은 기존 PR 계약에 따라 별도 문서 PR에서 확인합니다.
- 의존성은 없습니다.
- paths: [.github/workflows/autonomous-loop.yml, scripts/loop-dispatcher.sh, scripts/loop-common.sh, scripts/loop-dispatcher-test.sh, scripts/autonomous-spec-loop-test.sh, scripts/workflow-ci-test.sh, scripts/pr-ci-router-test.sh, scripts/test-fixtures/fake-gh/, scripts/README.md, .agent-os/operations/loop-worker.md, .agent-os/operations/ci-checklist.md, .agent-os/operations/pr-automation-loop.md, .agent-os/adr/adr-024-loop-dispatcher-and-pc-worker.md, .agent-os/adr/adr-039-ci-hosted-runner-minutes.md, .agent-os/product/decisions.md, .agent-os/standards/index.yml, docs/architecture/system-overview.md, .agent-os/specs/issue-582/plan.md, .agent-os/specs/issue-582/traceability.md]
- 기존 Windows 피드백 감지기에서 검증된 Git Bash 실행 방법을 활용해 dispatcher를 변경하고 실제 의존성과 큐 작성 흐름을 확인합니다. 동일 concurrency·이벤트 및 권한 계약을 회귀 검증합니다. Job 시작 대기와 실행 시간의 기록 방법을 확정하며 운영 지연이 관찰되면 전용 러너 등록 절차를 기존 정본에 반영합니다.
- AC-01~AC-02의 TC-01~TC-02, 공통 AC-07~AC-08의 TC-07~TC-08을 수행합니다. 절감 추정 및 이번 Feature의 ADR(예상 ADR-039, 구현 시 연속 번호 확인)과 결정·표준 색인을 같은 PR에 작성합니다. trusted main 반영이 필요한 실제 실행 증거는 머지 후 해당 PR과 추적성에 보완합니다.

### T2. PR 계약 검사와 경로 선택 통합 및 리뷰 연결

- 상태: `completed`
- 결과: detect와 PR 계약 검사를 단일 job으로 통합하고 선택 CI 결과 검증·기존/통합 리뷰 근거·운영 계약을 갱신했습니다. Python CI 근거 13개, 승인·리뷰 폴백·재사용 회귀, Ruby 구조 및 문서·큐 검증, 백엔드 전체 테스트·프론트엔드 lint와 프론트엔드 전체 테스트의 분할 재실행(177개)이 통과했습니다. Git Bash 권한 오류로 전체 Workflow CI와 셸 fixture는 실행기 CI에서 확인이 필요합니다. T1 실제 큐 등록과 보호 설정 및 과금 추정을 추적성에 기록했습니다.
- 의존성은 T1입니다.
- paths: [.github/workflows/pr-ci-router.yml, scripts/workflow-ci-test.sh, scripts/pr-ci-router-test.sh, scripts/ci-test-evidence.py, scripts/ci-test-evidence-test.py, scripts/codex-branch-review-workflow-test.sh, scripts/pr-feedback-workflow-test.sh, .agent-os/operations/ci-checklist.md, .agent-os/operations/pr-automation-loop.md, .agent-os/adr/adr-039-ci-hosted-runner-minutes.md, docs/architecture/system-overview.md, .agent-os/specs/issue-582/plan.md, .agent-os/specs/issue-582/traceability.md]
- detect job에 PR 계약 검증을 통합하고 `Validate PR contract` check를 유지합니다. 경로 선택 출력·artifact·job 이름 매칭, PR CI Gate 집계, 리뷰 및 실패 복구 계약을 동시 검증합니다. #507의 해당 시점 구현을 기준으로 근거 수집과 회귀 조건을 보존합니다.
- AC-03~AC-04의 TC-03~TC-04 및 TC-07~TC-08을 검증합니다. 기존 보호 설정과 check 이름, 전후 실행 job 수와 절감 추정을 PR에 기록하고 ADR을 구현 결과와 맞춥니다. T1의 운영 근거도 확인해 기록합니다.

### T3. main 중복 검사 종료와 GHCR 게시·수동 검증 유지

- 상태: `completed`
- 결과: main의 중복 독립 CI와 컨테이너 검사를 수동 실행으로 전환하고 GHCR SHA 게시·pull과 Router PR 피드백을 유지했습니다. 신규 Ruby 계약 및 이벤트 fixture 10개, Python 근거 19개, 문서·큐·백엔드 전체 테스트(511개, 기존 skip 4개)·프론트엔드 lint 및 전체 테스트(177개)를 통과했으며 Git Bash/WSL 권한 오류로 셸 회귀는 실행기 CI에서 확인이 필요합니다. strict 보호 및 주 831분 예상 과금의 근거는 추적성에 기록했고 실제 T3 main 게시·수동 실행은 머지 후 확인합니다.
- 의존성은 T2입니다.
- paths: [.github/workflows/backend-ci.yml, .github/workflows/frontend-ci.yml, .github/workflows/docs-harness.yml, .github/workflows/container.yml, .github/workflows/pr-ci-router.yml, .github/workflows/pr-feedback-detector.yml, scripts/workflow-ci-test.sh, scripts/pr-ci-router-test.sh, scripts/pr-feedback-workflow-test.sh, scripts/pr-feedback-detector-test.sh, .agent-os/operations/ci-checklist.md, .agent-os/operations/cd-checklist.md, .agent-os/operations/container-workflow.md, .agent-os/operations/pr-feedback-detector.md, .agent-os/adr/adr-039-ci-hosted-runner-minutes.md, docs/architecture/system-overview.md, .agent-os/specs/issue-582/api-spec.md, .agent-os/specs/issue-582/ui-spec.md, .agent-os/specs/issue-582/plan.md, .agent-os/specs/issue-582/traceability.md]
- 실제 strict 보호와 머지 전 검사 범위를 확인하고 중복 main push 검사를 종료합니다. Container의 main publish 조건 및 의존성과 수동 검증 경로를 정합화하고 피드백 감지기 이벤트 처리를 확인합니다. 기존 PR 검증 및 게시 이미지 pull 검증을 보존합니다.
- AC-05~AC-06의 TC-05~TC-06 및 TC-07~TC-08을 검증합니다. 전체 항목의 주간 과금 분 추정, 목표 대비 차이 및 운영 결정을 PR에 기록합니다. 실제 main publish와 수동 검사, 앞선 티켓의 운영 결과를 [운영 검증](test-scenarios.md#운영-검증과-과금-추정)에 따라 확인해 링크를 보완합니다.
