# 실행 계획

- 구현 상태: `completed`
- 마지막 수정일은 2026-12-08입니다.
- 범위와 완료 기준은 [요구사항](requirements.md), [수용 기준](acceptance-criteria.md), [추적성](traceability.md)을 따릅니다. 티켓당 구현·검증 결과를 함께 기록하고, 머지 시 다음 티켓을 준비 상태로 변경합니다.

### T1. 두 단계 입력에서 기본 분석과 결과까지 연결

- 상태: `completed`
- 의존성: 없음.
- 범위: REQ-01, REQ-02, REQ-04. `/api/analysis` 기본 실행, 두 단계 입력, 진행·결과·내보내기·인쇄, 이전 이력 포맷 호환을 연결합니다. 구버전 요청과 새 결과를 기존 이력과 함께 검증합니다.
- 완료 조건: AC-01~AC-03, AC-06과 TC-01~TC-04, TC-08 통과. 변경을 반영한 [분석 API](../../../../docs/architecture/analysis-api-spec.md), [분석 UI](../../../../docs/architecture/analysis-ui-spec.md), [시스템 흐름](../../../../docs/architecture/system-overview.md) 문서를 갱신합니다.
- 결과: PR #319로 머지했습니다. CI(백엔드·프론트 테스트, compose smoke, Flyway, PR 계약)와 Codex 리뷰 4/5 PASS를 통과했습니다. smoke 검사 기대값을 새 `/api/analysis` 계약에 맞췄습니다.

### T2. 이력서 파일 검사와 업로드 경고 연결

- 상태: `completed`
- 의존성: T1.
- 범위: REQ-03. 기존 추출·검증을 재사용한 파일 확인 API와 이력서 단계 경고·복구, 최근 입력의 상태만 반영하는 처리를 함께 제공합니다.
- 완료 조건: AC-04~AC-05와 TC-05~TC-07 통과. 파일 검사 흐름을 [시스템 흐름](../../../../docs/architecture/system-overview.md)과 관련 정본 계약에 반영합니다.
- 결과: PR #336으로 머지했습니다. 파일 확인 API와 업로드 경고·복구를 구현했습니다. 백엔드와 Vitest, 빌드, 직접 실행한 fixture API 검증은 통과했습니다. Playwright(15건)는 클라우드 Chromium에서, Compose 스모크는 PR CI에서 통과했습니다. [검증 기록](traceability.md)

### T3. 사용자 품질 카드 제거와 관리자 조회 검증

- 상태: `completed`
- 의존성: T1, T2.
- 범위: REQ-05. 사용자 결과와 이전 이력에서 품질 표시를 정리하고, 관리자 화면의 평가 유무 안내와 비용·로그·권한 회귀를 검증합니다. 기존 품질 평가 저장·조회 경로가 있는 경우 관리자 조회에 재사용합니다.
- 완료 조건: AC-07~AC-08과 TC-09~TC-10 통과. 전체 수용 기준을 다시 검증하고, 실제 관리자 데이터 경로와 검증 결과를 [추적성](traceability.md)에 기록합니다.
- 결과: PR #341로 머지했습니다. CI(백엔드·프론트 테스트, compose smoke, Flyway, PR 계약)를 통과했고, Codex 사용 한도로 자동 리뷰를 받지 못해 개발자 요청으로 Claude 리뷰 5/5 PASS 후 개발자 승인으로 머지했습니다.
- 구현 결과: 사용자 품질 카드 연결을 제거하고 관리자 비용·호출 대시보드에서 품질 평가의 빈 상태를 표시합니다. 대상 브랜치의 테스트 결과와 브라우저·Compose 실행 제한은 [검증 기록](traceability.md)에 남겼습니다.

구현 티켓에서 백엔드 테스트·빌드, 프론트 테스트·lint·빌드와 Playwright를 실행합니다. 코드 변경의 런타임 검증은 [완료 정의](../../../standards/definition-of-done.md)와 [브라우저 스모크 기준](../../../operations/browser-smoke-checks.md)을 따릅니다.
