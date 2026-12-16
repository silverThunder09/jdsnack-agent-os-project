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
| REQ-06 | AC-09 | TC-12 | ui-spec.md | `AgentInboxView.test.tsx` 목록+상세 구성 |
| REQ-06 | AC-10 | TC-13 | ui-spec.md | `AgentInboxView.test.tsx` 탭·검색·정렬·더 보기 |
| REQ-07 | AC-11 | TC-14 | ui-spec.md | `AgentInboxView.test.tsx` 선택 모드 |
| REQ-08 | AC-12 | TC-15 | ui-spec.md | `AgentInboxView.test.tsx` 모바일 상세 전환·바텀시트 |
| REQ-09 | AC-13 | TC-16, TC-17 | ui-spec.md | `AgentInboxView.test.tsx`, `AgentInboxConnectPanel.test.tsx` |
| REQ-10 | AC-14 | TC-18 | ui-spec.md | `AgentInboxView.test.tsx` 대비·터치 영역 |
| REQ-11 | AC-15 | TC-19 | test-scenarios.md | `backend ./gradlew test`, `frontend npm run lint && npm test`, `npm run test:e2e` |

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
