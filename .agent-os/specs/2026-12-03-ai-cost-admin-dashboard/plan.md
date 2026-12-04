# 실행 계획

- 구현 상태: `completed`
- 활성화: 완료 Spec 보관(#265, #266) 뒤 개발자 승인으로 활성화. 머지되면 자동 루프가 준비된 첫 티켓을 Codex에 디스패치한다.
- 출처: Issue #263, 기획안 https://claude.ai/artifact/KeriqWb6yRupuJRQ9LJ2DS
- 구현: PR #290(T1~T3). Codex 사용 한도로 개발자 승인 아래 Claude 구현 폴백(`backend: claude-fallback`)으로 진행했고, 남은 티켓 재디스패치를 막으려고 한 PR에 묶었다.

### T1. 백엔드 호출 로그·비용 계산

- 상태: `completed`
- 범위: REQ-01~REQ-04, REQ-09. V5의 `ai_call_log`, 공통 기록기(`AiCallLogRecorder`)와 5개 Gemini provider 연결, 단가표 설정·비용 계산, 기록 실패 격리, 보관 정리 작업.
- 의존성: 없음.
- 완료 조건: AC-01~AC-05, AC-10과 TC-01~TC-05, TC-10, `./gradlew test`, Compose health/smoke.

### T2. 관리자 role·관리자 API

- 상태: `completed`
- 범위: REQ-05~REQ-07. V5(또는 V6)의 `app_user.role`, 세션 응답 role, `/api/admin/**` 인가와 `ADMIN_FORBIDDEN`, 요약·일별·목록 API.
- 의존성: T1.
- 완료 조건: AC-06~AC-08과 TC-06~TC-08, `./gradlew test`, PostgreSQL 마이그레이션 검증.

### T3. 관리자 대시보드 화면

- 상태: `completed`
- 범위: REQ-08. 헤더 관리자 메뉴, `/admin/ai-usage` 페이지, 관리자 서비스 계층, 권한 없음·빈 상태.
- 의존성: T2.
- 완료 조건: AC-09와 TC-09, frontend lint/test/build/E2E, Compose health/smoke.
