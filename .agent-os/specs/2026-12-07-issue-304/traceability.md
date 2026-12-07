# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md | T1 |
| REQ-01 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-01 | AC-02 | TC-03 | api-spec.md | T1 |
| REQ-02 | AC-03 | TC-04 | ui-spec.md | T1 |
| REQ-03 | AC-04 | TC-05 | ui-spec.md | T2 |
| REQ-03 | AC-04 | TC-07 | ui-spec.md | T2 |
| REQ-03 | AC-05 | TC-06 | api-spec.md | T2 |
| REQ-04 | AC-06 | TC-08 | api-spec.md | T1 |
| REQ-05 | AC-07 | TC-09 | ui-spec.md | T3 |
| REQ-05 | AC-08 | TC-10 | api-spec.md | T3 |

## T1 검증 결과

| 시나리오 | 실행 경로 | 결과 |
|---|---|---|
| TC-01 | `frontend/src/App.test.tsx`, `frontend/e2e/upload-and-jd-preview.spec.ts` | Vitest 통과. Playwright 브라우저 실행은 환경 권한에 차단됨. |
| TC-02 | `AnalysisControllerTest`, 빌드한 백엔드와 프론트 프록시 | 옵션 없는 JSON·PDF·DOCX 및 기존 옵션이 있는 JSON의 기본 분석과 요청당 한도 1회 차감을 검증했다. 프록시를 거친 세 입력 형식 모두 성공했다. |
| TC-03 | `AnalysisControllerTest`, `App.test.tsx`, `analysisProgress.test.ts`, `AnalysisProgress.test.tsx` | 양쪽 부분 실패, 무효 입력, 한도 차단과 초기화 안내, 분석 데이터 무저장을 검증했다. |
| TC-04 | `App.test.tsx`, `frontend/e2e/upload-and-jd-preview.spec.ts` | Vitest에서 누락 키워드의 위치·중복·빈 상태, 생성된 Markdown, 인쇄 호출을 검증했다. 브라우저 다운로드와 인쇄 레이아웃은 실행하지 못했다. |
| TC-08 | `AnalysisControllerTest`, `AnalysisHistoryView.test.tsx`, `analysisUtils.test.ts` | 이전 필드 유무에 따른 조회·내보내기, 저장 JSON 보존, 타 사용자 접근 거부를 검증했다. |

- 백엔드 `gradlew.bat test build`는 260건 통과, PostgreSQL 통합 테스트 1건 건너뜀. 프론트 Vitest 75건, lint와 빌드 통과. Windows에서 Vite 설정은 `--configLoader native`로 로드했다.
- Compose는 Docker 엔진 접근 권한에 차단됐다. Git Bash의 파이프 생성 오류로 `scripts/smoke-test.sh`를 실행하지 못했다. 빌드한 JAR과 Vite 프리뷰를 직접 실행한 fixture 검증에서 프론트 루트, 백엔드 및 프록시 health, 테스트 세션, JSON·PDF·DOCX 분석과 빈 분석 이력을 확인했다.
- T2·T3 검증은 `not-run`이다.
