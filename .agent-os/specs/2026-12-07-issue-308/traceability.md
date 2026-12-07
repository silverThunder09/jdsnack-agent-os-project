# 추적성

| REQ | AC | TC | 계약 문서 | 테스트 | 이슈 |
|---|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md, api-spec.md | `AnalysisHistoryComparisonControllerTest.rejectsInvalidSelectionSizes`, `useAnalysisHistory.test.tsx`, `AnalysisComparisonView.test.tsx`(선택), `e2e/analysis-history-compare.spec.ts` | #308 |
| REQ-01 | AC-02 | TC-02 | ui-spec.md, api-spec.md | `AnalysisHistoryComparisonControllerTest.comparesStoredResultsInRequestOrderWithoutAiCallsOrWrites`, `JdLabelExtractorTest`, `AnalysisComparisonView.test.tsx`(비교 화면), `e2e/analysis-history-compare.spec.ts`(데스크톱·375px) | #308 |
| REQ-02 | AC-03 | TC-03 | api-spec.md | `AnalysisHistoryComparisonControllerTest.requiresLoginAndOwnership`, `comparesStoredResultsInRequestOrderWithoutAiCallsOrWrites`(AI 호출 로그·한도·이력 행 수 불변) | #308 |
| REQ-02 | AC-04 | TC-04 | ui-spec.md, api-spec.md | `AnalysisHistoryComparisonControllerTest.flagsDifferentResumesButStillCompares`, `AnalysisComparisonView.test.tsx`(이력서가 다름) | #308 |
