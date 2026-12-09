# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-01 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-08 | AC-10 | TC-03 | api-spec.md, ui-spec.md | T1 |
| REQ-08 | AC-11 | TC-04 | api-spec.md | T1 |
| REQ-02 | AC-03 | TC-05 | api-spec.md | T2 |
| REQ-03 | AC-04 | TC-06 | api-spec.md | T2 |
| REQ-06 | AC-05 | TC-07 | api-spec.md, ui-spec.md | T2 |
| REQ-02 | AC-03 | TC-08 | ui-spec.md | T2 |
| REQ-03 | AC-04 | TC-08 | ui-spec.md | T2 |
| REQ-04 | AC-06 | TC-09 | api-spec.md | T3 |
| REQ-04 | AC-06 | TC-13 | ui-spec.md | T3 |
| REQ-05 | AC-07 | TC-10 | api-spec.md | T3 |
| REQ-05 | AC-07 | TC-13 | ui-spec.md | T3 |
| REQ-07 | AC-08 | TC-11 | api-spec.md | T3 |
| REQ-07 | AC-09 | TC-12 | api-spec.md | T3 |
| REQ-01 | AC-09 | TC-12 | api-spec.md | T3 |

T2·T3는 각 티켓 완료 시 TC-03(구 포맷 호환)과 TC-04(무저장)를 회귀로 다시 실행합니다.

## T1 검증 결과

- TC-01·TC-02 통과. `JdSectionParserTest`와 `GeminiMatchPreviewProviderTest`에서 세 사이트 제목 형식, AI 보완, 기본 조건, 빈 목록, 항목 상한을 확인했습니다.
- TC-03 부분 검증. `AnalysisControllerTest`에서 구 포맷 이력 조회와 저장 JSON 보존을, Vitest에서 새 결과·구 포맷 화면과 Markdown을 확인했습니다. Playwright는 18개 테스트를 발견했으나 Windows의 워커 프로세스 생성 오류(`spawn EPERM`)로 결과·이력 상세의 브라우저 및 인쇄 검증을 마치지 못했습니다.
- TC-04 통과. `AnalysisControllerTest`에서 가짜 Gemini HTTP 응답으로 분석한 뒤 입력·분석 이력·상세 결과가 DB에 추가되지 않고 AI 호출 로그에 `match-v2` 메타데이터만 남는 것을 확인했습니다.
- 백엔드 `test bootJar` 통과(302개 성공, PostgreSQL 마이그레이션 테스트 1개 건너뜀). 프론트 Vitest 93개, lint, 빌드와 AI-readiness 검사 통과. 이 환경에서 Vitest는 스레드 풀로 실행했고, Vite의 Windows 네트워크 드라이브 조회에 한해 로컬 의존성에서 권한 오류를 처리한 뒤 원본으로 복구했습니다.
- Docker Desktop 엔진에 연결할 수 없어 Compose 재빌드·상태 확인이 막혔고, Git Bash의 Win32 권한 오류로 `scripts/smoke-test.sh`가 시작되지 않았습니다. 빌드한 백엔드와 Vite 프록시를 직접 실행해 양쪽 헬스 체크, 인증 후 텍스트·PDF·DOCX fixture 분석, 짧은 입력 오류, 이력 생성 차단을 확인했습니다.

## T2 검증 결과

아직 실행하지 않았습니다.

## T3 검증 결과

아직 실행하지 않았습니다.
