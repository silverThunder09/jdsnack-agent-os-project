# 추적성

| REQ | AC | TC | 계약 문서 | 검증 테스트 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01, TC-02 | api-spec.md | `AgentInboxControllerTest.listPagesHundredPostingsByThirtyWithoutDescription` |
| REQ-01 | AC-02 | TC-04 | api-spec.md | `AgentInboxControllerTest.listFiltersByStatusAndSearchWithWholeInboxSummary` |
| REQ-02 | AC-03 | TC-03 | api-spec.md | `AgentInboxControllerTest.detailReturnsStructuredFieldsAndFallsBackToDescription` |
| REQ-03 | AC-04 | TC-05 | api-spec.md | `AgentInboxControllerTest.ingestRejectsTooManyOrTooLongDetailItems` |
| REQ-04 | AC-05 | TC-06, TC-07 | api-spec.md | `AgentInboxControllerTest.deadlineVariantsFillDeadlineDate`, `DeadlineParserTest`, `AgentInboxMigrationTest.backfillsExistingRowsWithTheSameDeadlineRule` |
| REQ-05 | AC-06 | TC-08, TC-09 | api-spec.md | `AgentInboxControllerTest.otherUserCannotReadDetailOrBulkChange`, `bulkActionsAffectOnlySelectedOwnPostings` |
| REQ-03 | AC-07 | TC-10 | api-spec.md | `AgentInboxControllerTest.legacyAgentRequestFormatKeepsWorking` |
| REQ-01 | AC-08 | TC-11 | api-spec.md | `AgentInboxControllerTest.invalidListQueryIsRejected` |
| REQ-06 | AC-09 | TC-12 | ui-spec.md | `AgentInboxView.test.tsx` 목록+상세 구성, `e2e/agent-inbox.spec.ts` TC-12 |
| REQ-06 | AC-10 | TC-13 | ui-spec.md | `AgentInboxView.test.tsx` 탭·검색·정렬·더 보기, `agentInboxUtils.test.ts`, `e2e/agent-inbox.spec.ts` TC-13 |
| REQ-07 | AC-11 | TC-14 | ui-spec.md | `AgentInboxView.test.tsx` 선택 모드, `e2e/agent-inbox.spec.ts` TC-14 |
| REQ-08 | AC-12 | TC-15 | ui-spec.md | `AgentInboxView.test.tsx` 상세 전환·포커스 복귀, `e2e/agent-inbox.spec.ts` TC-15 |
| REQ-09 | AC-13 | TC-16, TC-17 | ui-spec.md | `AgentInboxView.test.tsx`, `AgentInboxConnectPanel.test.tsx`, `e2e/agent-inbox.spec.ts` TC-16 |
| REQ-10 | AC-14 | TC-18 | ui-spec.md | `agentInboxStyles.test.ts`(대비 계산·44px 선언), `e2e/agent-inbox.spec.ts` TC-18 |
| REQ-11 | AC-15 | TC-19 | test-scenarios.md | `backend ./gradlew test`, `frontend npm run lint && npm test && npm run build`, `npm run test:e2e` |

## 구현 위치

| 영역 | 구현 |
|---|---|
| 목록 페이지·요약 | `agentinbox/AgentInboxController#list`, `AgentJobPostingService#list`, `AgentJobPostingRepository#findPage`·`summarize`, `AgentPostingCursor` |
| 상세 | `agentinbox/AgentInboxController#detail`, `AgentJobPostingResponse` |
| 인입 확장 | `AgentJobPostingIngestRequest`, `AgentJobPostingService#toDraft`·`merge`, `AgentJobPostingRepository#insert`·`update` |
| 마감일 | `DeadlineParser`, `V10__agent_job_posting_details.sql`, `db/migration/V10_1__backfill_deadline_date` |
| 여러 건 | `AgentInboxController#importPostings`·`deletePostings`·`purgeExpired`, `AgentJobPostingRepository#markImportedAll`·`deleteAllByIds`·`deleteExpired` |
| 화면 | `features/agent-inbox/AgentInboxView`, `AgentInboxConnectPanel`, `hooks/useAgentInbox`, `services/agentInbox`, `types/agentInbox` |
| 화면 진입 | `components/AppShell` 메뉴, `App.tsx`의 `/agent-inbox` 경로·가드·`handleUseAgentPosting` |

## 검증 결과

결과는 각 PR 본문에 명령과 함께 기록합니다. 백엔드 전체 테스트는 이 환경의 프로세스 한도 때문에 패키지 묶음으로 나눠 실행하고 합산합니다.

- #510: 백엔드 483건(51개 클래스, 실패 0, 건너뜀 4) · 프론트 lint·tsc·build·149건.
- #511: 프론트 lint·tsc·build·174건(추천함 화면 32건, 유틸 7건, 화면 계약 5건 포함).
- Playwright `npm run test:e2e`: 이 작업 환경은 브라우저 내려받기가 차단되고(`npx playwright install chromium` 실패) 브라우저 도구도 loopback 주소를 열지 못해 실행하지 못했습니다. `frontend/e2e/agent-inbox.spec.ts`를 작성했고 `npx playwright test e2e/agent-inbox.spec.ts`로 로컬에서 실행할 수 있습니다.
