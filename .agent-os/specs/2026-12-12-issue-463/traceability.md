# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01, TC-02 | api-spec.md, ui-spec.md | T1 |
| REQ-02 | AC-02 | TC-03, TC-04 | api-spec.md, ui-spec.md | T2 |
| REQ-03 | AC-03 | TC-05, TC-06 | api-spec.md, ui-spec.md | T3 |
| REQ-04 | AC-04 | TC-07 | api-spec.md | T1, T2, T3 |
| REQ-05 | AC-05 | TC-08 | api-spec.md | T4 |
| REQ-02 | AC-06 | TC-09 | ui-spec.md, ../../../docs/architecture/interview-api-spec.md | T2, T4 |

## 검증 기록

- T1 / TC-01·TC-07(분석): `CoverLetterControllerTest`, `AnalysisControllerTest`, `AiUsageQuotaRepositoryTest`, `AiUsageAdminControllerTest`, `AuthenticationFilterTest`, `InterviewFeedbackControllerTest` 통과(56건). H2에서 V7→V8 이관, 서울 자정, 계정 분리, 잔여 1회 경쟁, 제공자 차단 및 관리자 집계를 확인했습니다. `PostgresMigrationTest`는 실DB 접속 설정이 없어 로컬 미실행입니다.
- T1 / TC-02: `App.test.tsx`, `CoverLetterSection.test.tsx`와 프론트 전체 Vitest(121건) 통과. `upload-and-jd-preview.spec.ts`의 서울 외 시간대 시나리오는 탐색되었으나 Playwright가 `spawn EPERM`으로 시작하지 못했습니다. Compose·health·스모크도 로컬 환경에서 검증하지 못했습니다.
- T2 / TC-03·TC-07(면접): `InterviewPreviewAiLocalModeControllerTest`, `InterviewPreviewFixtureModeControllerTest`, `InterviewFeedbackControllerTest`, `AiUsageQuotaRepositoryTest` 및 관련 회귀 테스트 72건을 통과했습니다. 두 경로의 기본 30회 공유와 차단 시 제공자 미호출, 분석 한도와의 독립성, 환경 설정·서울 자정·계정 격리·동시 예약을 확인했습니다. `PostgresMigrationTest` 2건은 실DB 접속 설정이 없어 실행되지 않았습니다.
- T2 / TC-04: `App.test.tsx`, `InterviewWorkspace.test.tsx`에서 자동·직접 질문 생성과 피드백 429, 구 응답 및 상태 보존을 확인했습니다. Playwright 시나리오는 로컬 실행이 `spawn EPERM`으로 시작되지 않았습니다.
- T2 / TC-09: 독립 실행한 Spring Boot `fixture`와 Vite 프록시의 health가 모두 정상입니다. 테스트 로그인 세션으로 분석·질문·피드백 성공, 면접 두 API의 429, 초과 후 분석 재요청 성공을 확인했습니다. Chromium 직접 실행과 Docker 데몬 접근, Git Bash 스모크 실행은 권한 제약으로 실패했습니다. 브라우저 기반 TC-09와 Compose 통합 스모크는 미검증입니다.
- T3~T4의 티켓별 검증 상태는 `not-run`입니다. 후속 결과는 [실행 계획](plan.md)에 따라 기록합니다.
