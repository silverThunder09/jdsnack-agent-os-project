| 요구사항 | 수용 기준 | 테스트 시나리오 | 계약 문서 | 비고 | 구현 테스트(PR #290) |
| --- | --- | --- | --- | --- | --- |
| REQ-01 | AC-01 | TC-01 | api-spec.md | 성공 호출 기록 | `*CallLogTest` 5종(진단·매칭·첨삭·면접·OCR) |
| REQ-01 | AC-02 | TC-02 | api-spec.md | 실패 호출 기록 | `*CallLogTest` HTTP 500·timeout·잘못된 JSON, `AiCallTrackerTest` |
| REQ-02 | AC-03 | TC-03 | api-spec.md | 본문 무저장 | `AiCallLogRepositoryTest` |
| REQ-03 | AC-04 | TC-04 | api-spec.md | 기록 실패 격리 | `*CallLogTest.logWriteFailureDoesNotChangeTheResult` |
| REQ-04 | AC-05 | TC-05 | api-spec.md | 예상 비용 계산 | `AiCostCalculatorTest` |
| REQ-05 | AC-06 | TC-06 | api-spec.md | role 컬럼·세션 | `UserRoleTest`, `PostgresMigrationTest` |
| REQ-06 | AC-07 | TC-07 | api-spec.md | 관리자 인가 | `AiUsageAdminControllerTest` |
| REQ-07 | AC-08 | TC-08 | api-spec.md | 관리자 API 집계 | `AiUsageAdminControllerTest` |
| REQ-08 | AC-09 | TC-09 | ui-spec.md | 관리자 화면 | `AdminAiUsage.test.tsx`, `e2e/admin-ai-usage.spec.ts` |
| REQ-09 | AC-10 | TC-10 | api-spec.md | 보관 기간 정리 | `AiCallLogRepositoryTest` |
