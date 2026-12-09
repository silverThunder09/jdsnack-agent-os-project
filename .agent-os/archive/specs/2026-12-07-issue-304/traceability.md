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
| REQ-05 | AC-08 | TC-10 | api-spec.md, ui-spec.md | T3 |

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

## T2 검증 결과

| 시나리오 | 실행 경로 | 결과 |
|---|---|---|
| TC-05 | `frontend/src/App.test.tsx`, `frontend/e2e/upload-and-jd-preview.spec.ts`, 빌드한 API와 프론트 프록시 | Vitest에서 경고 표시와 제출 제한, 파일 교체·텍스트 입력 복구, 두 분석 결과를 검증했다. 실제 이미지 PDF와 짧은 DOCX로 프록시를 거쳐 `LOW_EXTRACTABLE_TEXT`를 확인했다. Playwright 워커 실행은 Windows의 `spawn EPERM`으로 차단됐고, 이후 클라우드 Chromium에서 이미지 PDF·짧은 DOCX 경고와 복구 시나리오를 포함한 15건이 통과했다. |
| TC-06 | `AnalysisControllerTest`, 빌드한 API와 프론트 프록시 | PDF·DOCX의 0·49·50자, 최대 길이 초과, 잘못된 형식, 깨진 파일, 파일 누락·크기 초과와 비로그인 요청을 검증했다. 성공 응답은 검사 상태만 반환했다. 검사 경로에 분석·한도·이력 부작용이 없음을 확인했다. |
| TC-07 | `frontend/src/App.test.tsx` | 검사 중 제출 제한, 파일 교체·삭제, 텍스트 전환, 초기화 이후 지연 응답 무시와 네트워크 오류 후 같은 파일 재검사를 확인했다. |

- 백엔드 `test build`는 264건 통과, PostgreSQL 마이그레이션 테스트 1건 건너뜀. 프론트 Vitest 82건, lint, 타입 검사와 빌드 통과. Windows에서 Vite 설정은 `--configLoader native`로 로드했다. Vitest는 프로세스 생성 제한과 기본 제한 시간 초과 이후 `--pool threads --maxWorkers 1 --testTimeout 10000`으로 다시 실행했다.
- Compose는 Docker Desktop 엔진 연결 실패로 컨테이너를 시작하지 못했다. `scripts/smoke-test.sh`는 Git Bash의 신호 파이프 생성 권한 오류로 실행하지 못했다. JAR과 Vite 프록시를 직접 시작한 fixture 검증에서는 프론트 루트, 양쪽 health, 로그인 세션, 파일 검사 및 로그인 경계, 분석 제출의 재검증, 적합도·첨삭, 한도 1회 차감과 빈 이력을 확인했다.
- 2026-12-08 PR #336: `npx playwright test`(Chromium, 리뷰 지적 후 재실행) 15건 통과. PR CI의 Compose smoke, Flyway, 백엔드·프론트 테스트·빌드 통과.

## T3 검증 결과

| 시나리오 | 실행 경로 | 결과 |
|---|---|---|
| TC-09 | `App.test.tsx`, `AnalysisHistoryView.test.tsx`, `AnalysisControllerTest` | 품질 필드를 추가한 테스트 응답에서 새 결과·이전 이력 상세와 Markdown에 품질 점수·버전이 나타나지 않고, JD 적합도 등 지원 결과는 표시됐다. 저장 JSON에 미지원 품질 필드가 있으면 API가 이를 건너뛰고 원본을 보존했다. Vitest에서 인쇄 호출을 확인했다. |
| TC-10 | `AdminAiUsage.test.tsx`, `AiUsageAdminControllerTest`, fixture 프론트 프록시 | 호출 기록을 표시하는 관리자 화면과 호출 기록이 빈 화면에서 품질 평가 빈 상태를 확인했다. 기능·모델별 집계, 필터·페이지와 권한 경계를 회귀 검증했다. 관리자 API는 일반 사용자에게 403, 비로그인 요청에 401을 반환했다. |

- 현재 스키마와 API에 저장된 품질 평가를 조회하는 경로가 없다. [호출 로그 스키마](../../../../backend/src/main/resources/db/migration/V5__ai_call_log.sql)의 비용·호출 정보는 [기존 관리자 집계 서비스](../../../../backend/src/main/java/com/jdsnack/aicost/AiUsageAdminService.java)가 제공한다. 관리자 품질 영역은 요약·일별 조회에 성공한 경우 빈 상태를 표시한다.
- Gradle `test build`는 264건 통과, PostgreSQL 마이그레이션 테스트 1건 건너뜀. 프론트 Vitest 82건과 타입 검사·빌드, lint, 문서 검증을 통과했다.
- `admin-ai-usage.spec.ts`와 `upload-and-jd-preview.spec.ts`에 관리자 권한·빈 상태, 새 결과와 이전 이력 상세 및 Markdown, 인쇄 미디어의 품질 비노출을 검증하는 케이스를 반영했다. Playwright는 17건을 수집한 뒤 Windows 워커 시작에서 `spawn EPERM`으로 중단됐다. 이후 최신 main(#338 포함)과 합친 상태로 클라우드 Chromium에서 Playwright 17건이 통과했다(PR #341).
- Compose 이미지 빌드는 성공했다. 기본 실행은 기존 컨테이너 이름 충돌, 격리 실행은 Docker 엔진 접근 거부로 차단됐다. `scripts/smoke-test.sh`는 Git Bash 신호 파이프 생성 권한 오류로 실행하지 못했다. JAR과 Vite 프리뷰를 직접 실행한 fixture 검증에서는 프론트 루트와 양쪽 health, 테스트 로그인, 관리자 API 401·403, 분석 응답과 빈 이력, 정상·본문 부족 PDF·DOCX의 파일 확인을 검증했다.
