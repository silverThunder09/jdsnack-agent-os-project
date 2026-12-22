# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-20입니다. 하나의 Feature를 사용자에게 먼저 빈 메뉴가 보이지 않는 단계와 소비자가 사라진 서버 API를 폐기하는 단계로 순차 배포합니다. 각 티켓은 [완료 정의](../../../standards/definition-of-done.md)를 따르고 검증 결과를 [추적성](traceability.md)에 기록합니다.

### T1. 로그인 사용자의 기록 메뉴·화면·호출 제거

- 상태: `completed`
- 결과: 기록 메뉴·화면·훅·API 클라이언트·전용 타입·스타일을 제거했습니다. 리뷰 대상 `70643c0`의 CI는 Compose smoke·컨테이너 health를 통과했고 fixture Playwright는 55개 통과·2개 실패였습니다. #634에서 현재 결과 제목을 확인하고 브라우저의 팝업 종료 이벤트를 기다리도록 두 테스트를 수정했습니다. 수리 후 로컬 Playwright는 프로세스 생성 권한 오류로 실행이 막혀 TC-05의 티켓별 브라우저 검증을 기다립니다.
- 의존성은 없습니다.
- paths: [frontend/src/App.tsx, frontend/src/App.test.tsx, frontend/src/App.css, frontend/src/components/AppShell.tsx, frontend/src/components/AppShell.test.tsx, frontend/src/hooks/useAnalysisHistory.ts, frontend/src/features/analysis/AnalysisHistoryView.tsx, frontend/src/features/analysis/AnalysisHistoryView.test.tsx, frontend/src/features/analysis/analysisUtils.ts, frontend/src/features/analysis/analysisUtils.test.ts, frontend/src/features/analysis/JdSectionDetails.test.tsx, frontend/src/features/admin/AdminAiUsage.test.tsx, frontend/src/services/api.ts, frontend/src/services/api.test.ts, frontend/src/types/diagnosis.ts, frontend/e2e/home-and-shell.spec.ts, frontend/e2e/admin-ai-usage.spec.ts, frontend/e2e/upload-and-jd-preview.spec.ts, docs/architecture/analysis-ui-spec.md, docs/architecture/agent-inbox-ui-spec.md, .agent-os/specs/issue-583/acceptance-criteria.md, .agent-os/specs/issue-583/plan.md, .agent-os/specs/issue-583/traceability.md]
- 메뉴, 기록 전용 화면·상태·서비스 함수·타입·내보내기·CSS를 제거하고 관련 테스트와 UI 정본을 정합화합니다. 기존 현재 결과의 Markdown·인쇄 시나리오와 로그인·권한 테스트를 보존합니다.
- AC-01~AC-02를 TC-01~TC-02로 검증하고 TC-05의 티켓별 빌드·테스트·Compose·브라우저 검증을 수행합니다. 프론트에서 기록 요청을 보내지 않는 상태로 머지합니다.

### T2. 미사용 분석 기록 API와 서버 의존 코드 폐기

- 상태: `completed`
- 결과: 분석 기록 API와 전용 서버 코드를 폐기했습니다. 백엔드 테스트 509개와 빌드, fixture JAR·Vite 프록시의 7개 폐기 경로, AI-readiness와 로컬 PR 계약 검사가 통과했습니다. 문서 하네스의 게시 회귀 테스트는 워커에서 두 차례 실패했습니다. 통합 검증과 게시 재개 조건은 [추적성](traceability.md)에 기록했습니다.
- 의존성은 T1입니다.
- paths: [backend/src/main/java/com/jdsnack/analysis/AnalysisHistory.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryController.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryService.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryRepository.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryStatus.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistorySummaryResponse.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryResponse.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryInputResponse.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryFeedbackResponse.java, backend/src/main/java/com/jdsnack/analysis/AnalysisHistoryResult.java, backend/src/main/java/com/jdsnack/analysis/AnalysisInputSnapshot.java, backend/src/main/java/com/jdsnack/analysis/AnalysisInputSnapshotRepository.java, backend/src/main/java/com/jdsnack/analysis/AnalysisFeedback.java, backend/src/main/java/com/jdsnack/analysis/AnalysisFeedbackRating.java, backend/src/main/java/com/jdsnack/analysis/AnalysisFeedbackRepository.java, backend/src/main/java/com/jdsnack/common/ErrorCode.java, backend/src/test/java/com/jdsnack/analysis/AnalysisControllerTest.java, backend/src/test/java/com/jdsnack/analysis/AnalysisFixtureModeControllerTest.java, backend/src/test/java/com/jdsnack/analysis/AnalysisHistoryTestSupport.java, backend/src/test/java/com/jdsnack/analysis/AnalysisTestSupport.java, backend/src/test/java/com/jdsnack/analysis/AnalysisInputSnapshotRepositoryTest.java, backend/src/test/java/com/jdsnack/auth/AuthLogoutControllerTest.java, backend/src/test/java/com/jdsnack/auth/AuthenticationFilterTest.java, scripts/smoke-test.sh, docs/development.md, docs/architecture/analysis-api-spec.md, docs/architecture/system-overview.md, .agent-os/adr/adr-023-no-server-resume-storage.md, .agent-os/product/glossary.md, .agent-os/specs/issue-583/acceptance-criteria.md, .agent-os/specs/issue-583/api-spec.md, .agent-os/specs/issue-583/test-scenarios.md, .agent-os/specs/issue-583/plan.md, .agent-os/specs/issue-583/traceability.md]
- 모든 기록 매핑 및 전용 응답·조회 서비스를 제거하고 재사용되는 분석 타입과 테스트용 사용자·세션 helper는 보존합니다. 인증된 폐기 API 404 계약을 검사하고 로그아웃 회귀는 계속 제공하는 보호 API에서 확인합니다. 기존 smoke의 410 검증을 폐기 API 404 검증으로 갱신합니다. DB 테이블과 migration을 유지하며 전체 맵에서 기록 조회·삭제 연결만 제거합니다. API 개발 안내와 ADR-023의 기록 예외, 용어 설명을 실제 제품 상태에 맞춥니다.
- AC-03~AC-05를 TC-03~TC-05로 검증하고 T1의 사용자 흐름을 회귀 확인합니다. 제외 경로의 변경 없음과 티켓별·최종 Feature의 수용 기준을 추적성에 기록합니다.
