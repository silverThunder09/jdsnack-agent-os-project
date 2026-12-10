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

- TC-01·TC-02 통과. `JdSectionParserTest`와 `GeminiMatchPreviewProviderTest`에서 세 사이트 제목 형식, AI 보완, 기본 조건, 빈 목록, 항목 상한을 확인했습니다. #401 회귀 검증에 서두 뒤에 제목 하나만 있는 한 줄 JD를 추가했습니다.
- TC-03 통과(`97ee07d`). `AnalysisControllerTest`에서 구 포맷 이력 조회와 저장 JSON 보존을 확인했습니다. 클라우드(Linux, Chromium)에서 `npm ci`와 `npm run lint`가 성공했고, `npx vitest run` 93개와 `npx playwright test` 18개가 통과했습니다. 새 결과·구 응답·구 포맷 이력의 결과 화면, 이력 상세, Markdown, 인쇄를 검증했습니다. #401 파서 수정 후 Windows에서 Playwright를 다시 실행했으나 `spawn EPERM`으로 브라우저 검증을 완료하지 못했습니다. [Issue #401의 클라우드 검증 기록](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/401)
- TC-04 통과. `AnalysisControllerTest`에서 가짜 Gemini HTTP 응답으로 분석한 뒤 입력·분석 이력·상세 결과가 DB에 추가되지 않고 AI 호출 로그에 `match-v2` 메타데이터만 남는 것을 확인했습니다.
- 백엔드 `test bootJar` 통과(302개 성공, PostgreSQL 마이그레이션 테스트 1개 건너뜀). 프론트 Vitest 93개, lint, 빌드와 AI-readiness 검사 통과. 이 환경에서 Vitest는 스레드 풀로 실행했고, Vite의 Windows 네트워크 드라이브 조회에 한해 로컬 의존성에서 권한 오류를 처리한 뒤 원본으로 복구했습니다.
- Docker Desktop 엔진에 연결할 수 없어 Compose 재빌드·상태 확인이 막혔고, Git Bash의 Win32 권한 오류로 `scripts/smoke-test.sh`가 시작되지 않았습니다. 빌드한 백엔드와 Vite 프록시를 직접 실행해 양쪽 헬스 체크, 인증 후 텍스트·PDF·DOCX fixture 분석, 짧은 입력 오류, 이력 생성 차단을 확인했습니다.
- #401 수정본의 백엔드 `test bootJar`는 305개가 통과했고 PostgreSQL 마이그레이션 테스트 1개를 건너뛰었습니다. 새 회귀 케이스 3개는 수정 전 실패했고 수정 후 통과했습니다. 프런트 lint, Vitest 93개, 빌드와 AI-readiness 검사도 통과했습니다. Vitest는 스레드 워커 2개로 실행했고, Vitest·빌드 실행 시 Vite의 선택적 Windows 네트워크 드라이브 조회 오류를 실행 프로세스에서 처리했습니다.
- #401 수정본의 Compose와 `scripts/smoke-test.sh`는 같은 환경 오류로 실행을 마치지 못했습니다. 빌드한 백엔드와 Vite 프록시의 `/api/health`를 확인하고, fixture 모드에서 프록시를 거친 `/api/match/preview`가 한 줄 JD의 주요업무를 반환하는 것을 확인했습니다.

## T2 검증 결과

- TC-05~TC-07 통과. `GeminiMatchPreviewProviderTest`에서 공고 항목 순서, 원문 인용 복원, 창작·200자 초과·중복 인용 제거, 판정 하향, 잘못된 필드 격리, `DONE` 3개→2개 집계, 주요업무 0개 안내를 검증했습니다. 생성된 합격 확률 표현은 걸러지고 성과 백분율과 기존 `matchingScore`는 유지됩니다.
- TC-08과 TC-03의 Vitest 범위 통과. `App.test.tsx`, `AnalysisHistoryView.test.tsx`, `analysisUtils.test.ts`에서 현재 결과·이력 상세와 Markdown의 한 줄 판정, 항목별 라벨·인용·조언, 구 응답과 T1 공고 섹션 표시를 확인했습니다. Playwright route mock에는 현재 결과·이력 상세의 화면·Markdown·인쇄 검증을 추가했습니다. `npm run test:e2e -- --list`에서 20개를 확인했고, 실행은 Windows `spawn EPERM`으로 중단됐습니다.
- TC-03·TC-04 백엔드 회귀 통과. `AnalysisControllerTest`에서 구 포맷 이력 조회와 저장 JSON 보존, 현재 응답의 검증된 인용, DB에 이력·입력·인용 비저장, AI 호출 로그의 `match-v2` 메타데이터만 기록되는 동작을 확인했습니다.
- 백엔드 `gradle.bat --offline --no-daemon test bootJar`(308개 통과, PostgreSQL 전용 마이그레이션 테스트 1개 건너뜀), 프런트 `npm run lint`, `npm test -- --pool=threads --maxWorkers=2`(95개), `npm run build`, `python scripts/check-ai-readiness.py` 통과. Windows 환경에서만 Vite의 선택적 `net use` 조회 권한 오류를 실행 프로세스에서 처리했습니다.
- Docker Desktop Linux 엔진에 연결할 수 없어 Compose 재빌드·컨테이너 상태 확인을 완료하지 못했습니다. Git Bash는 Win32 오류 5로 `scripts/smoke-test.sh`를 시작하지 못했습니다. 별도로 fixture 백엔드 JAR와 Vite를 직접 실행해 양쪽 `/api/health`, 프록시 인증, 텍스트·PDF·DOCX 분석, `/api/match/preview` 반복 응답, 짧은 입력 오류, 이력 비저장·생성 차단을 확인했습니다.
- #413의 TC-05·TC-06 회귀는 미지원 문자열·숫자·판정 누락 세 경우 모두에서 주요업무와 우대사항의 원문 인용이 남는 문제를 재현했습니다. 수정 후 두 항목의 기본 판정과 빈 인용 목록을 확인했습니다. `GeminiMatchPreviewProviderTest`, `MatchPreviewAiLocalModeControllerTest`, `AnalysisControllerTest` 34개가 통과해 한 줄 판정(TC-07), 구 포맷 호환(TC-03), 무저장(TC-04)도 다시 확인했습니다.
- #413 최종 검증에서 백엔드 `test bootJar`는 311개가 통과했고 PostgreSQL 환경에서만 실행되는 마이그레이션 테스트 1개는 실행 조건을 충족하지 않았습니다. 프런트 lint와 빌드는 통과했고 Vitest 전체 실행에서 통과한 89개에 이어 시간 초과로 실패한 `App.test.tsx` 6개도 해당 케이스만 다시 실행해 통과했습니다.
- #413의 Playwright는 Vite를 직접 띄운 뒤 재시도했으나 테스트 워커를 시작할 때 Windows `spawn EPERM`이 발생했습니다. Compose는 Docker 엔진에 연결하지 못했고 `scripts/smoke-test.sh`는 Git Bash의 Win32 오류 5로 시작하지 못했습니다. 직접 실행한 fixture 서버와 Vite에서 양쪽 헬스 체크, 프록시 인증, `/api/match/preview`의 기본 판정·빈 인용·한 줄 판정을 확인했습니다.
- #415의 TC-07 회귀 테스트 4개에서 `채용될 확률은 80%` 등 예측 문구가 필터를 통과하는 문제를 재현했습니다. 수정 후 예측 문구 제거, 요약·조언의 기본 문구, 성과 백분율과 `matchingScore` 보존을 확인했습니다. `GeminiMatchPreviewProviderTest`, `MatchPreviewAiLocalModeControllerTest`, `AnalysisControllerTest` 38개가 모두 통과했습니다.
- #415의 백엔드 `test bootJar`는 315개가 통과했고 PostgreSQL 전용 마이그레이션 테스트 1개는 실행 조건을 충족하지 않았습니다. Docker 엔진에 연결하지 못해 Compose 검증을 완료하지 못했고 Git Bash의 Win32 오류 5로 `scripts/smoke-test.sh`도 시작하지 못했습니다. 직접 실행한 fixture JAR와 Vite에서 양쪽 헬스 체크, 로그인, 프록시를 거친 `/api/match/preview`의 점수·기본 판정·빈 인용·한 줄 판정을 확인했습니다. Playwright는 Windows `spawn EPERM`으로 테스트 워커를 시작하지 못했습니다.
- #415의 프런트 lint·빌드와 AI-readiness 검사 통과. Vitest 전체 실행에서 95개 중 87개가 통과했고 `App.test.tsx`의 8개가 시간 초과됐습니다. 시간 제한을 15초로 지정해 실패한 파일을 단독 실행한 결과 33개가 모두 통과했습니다. Vitest와 빌드 실행 시 Vite의 선택적 `net use` 조회 권한 오류는 실행 프로세스에서 처리했습니다.
- #416의 TC-07 회귀에서 `프로젝트로 서류 합격률을 25% 높였습니다` 등 측정 실적 4건이 수정 전 요약·강점·조언에서 빠지는 것을 재현했습니다. 수정 후 실적 문구와 검증된 인용이 유지되고, 같은 문구에 별도 합격·채용 예측이 있으면 제거되는 것을 확인했습니다. `GeminiMatchPreviewProviderTest`, `MatchPreviewAiLocalModeControllerTest`, `AnalysisControllerTest` 46개가 통과했습니다.
- #416의 백엔드 전체 `bootJar test`는 323개가 통과했고, PostgreSQL 전용 마이그레이션 테스트 1개는 실행 조건을 충족하지 않았습니다. AI-readiness 검사도 통과했습니다.
- #416의 프론트 lint·빌드와 Vitest 95개가 통과했습니다. Vitest와 빌드에서는 Vite의 선택적 Windows `net use` 조회 권한 오류를 실행 프로세스에서 처리했습니다. Compose는 Docker Desktop Linux 엔진에 연결하지 못했고 `scripts/smoke-test.sh`는 Git Bash의 Win32 오류 5로 시작되지 않았습니다. Playwright는 Windows `spawn EPERM`으로 워커를 시작하지 못했습니다. 직접 실행한 fixture JAR와 Vite에서 양쪽 `/api/health`, 프록시 인증, `/api/match/preview`의 점수와 항목별 판정 및 한 줄 판정을 확인했습니다.
- #419의 TC-07 회귀에서 `MatchNarrativeTest`와 `GeminiMatchPreviewProviderTest` 55개가 통과했습니다. `향상시켰습니다`와 `채용 전환율 30% 개선`은 요약·강점·조언에 유지되고, `서류 통과율은 60%로 예상됩니다`와 실적에 채용 예측을 덧붙인 문구는 제거됩니다. 예측을 제거할 때 기본 문구, 검증된 인용, `matchingScore` 동작도 확인했습니다.
- #419 리뷰 수정 전에는 단정형 합격률과 같은 절에 예상·예측이 포함된 문구 등 6건이 필터를 통과했습니다. 수정 후 `MatchNarrativeTest`, `GeminiMatchPreviewProviderTest`, `MatchPreviewAiLocalModeControllerTest`, `AnalysisControllerTest` 88개가 통과했습니다. TC-07의 예측 제거와 실적 보존, `MatchAssessments`를 거친 조언의 기본 문구, TC-03의 구 포맷 호환과 TC-04의 입력·결과 비저장을 확인했습니다.
- #432의 TC-07 회귀에서 측정 실적 뒤에 별도 예상이 이어지는 사례 3개가 수정 전 실패했습니다. 수정 후 `MatchNarrativeTest`와 `GeminiMatchPreviewProviderTest` 71개가 통과했습니다. 서비스 개선 예상이 이어진 실적은 요약·강점·조언에 남고, 같은 문장에 별도의 서류 통과율 예측이 있으면 해당 문구를 제거합니다.
- #437의 TC-07 회귀에서 `80%가 될 거라고` 예측이 남고 한 문장에 나열한 과거 합격률·채용 전환율이 제거되는 문제를 재현했습니다. 수정 후 `MatchNarrativeTest`와 `GeminiMatchPreviewProviderTest` 82개가 통과했습니다. 쉼표로 나열한 실적은 보존하며, 같은 문장에서 이번 지원이나 지원자의 통과율로 바뀌면 해당 예측을 제거합니다. 다음 문장의 비율은 그 문장의 문맥으로 판정합니다.

## T3 검증 결과

- TC-09~TC-11 통과. `MatchExperienceTest`에서 경력 기간 중복, 서울 기준 재직 중, 양쪽 연차 경계와 판단 불가를 검증했습니다. `GeminiMatchPreviewProviderTest`와 `MatchPreviewFixtureModeControllerTest`에서 필수 요건 인용 검증, 기술 묶음 중복 제거, JPA ↔ MyBatis, fixture 반복 응답을 확인했습니다. `MatchTimeoutConfigurationTest`와 `AnalysisControllerTest`에서 기본·PostgreSQL 프로파일의 Gemini 제한 시간, 환경 변수 재정의, 매칭 시간 초과에도 첨삭 결과가 돌아오는 동작을 확인했습니다.
- TC-03·TC-04 백엔드 회귀 통과. `AnalysisControllerTest`에서 구 JSON 이력의 저장값과 하위 호환, 새 필수 요건·경력·기술 스택 응답, 입력·결과 비저장과 `match-v2` 호출 메타데이터를 확인했습니다.
- 전체 백엔드 `gradle.bat --offline --quiet --max-workers=2 test bootJar`에서 341개가 통과했습니다. PostgreSQL 16.15를 로컬로 띄워 `PostgresMigrationTest`까지 실행했으며 실패·건너뜀은 0개입니다. Windows에서 Gradle 래퍼의 기본 캐시 잠금 파일에 접근할 수 없어 동일 버전 Gradle과 임시 의존성 캐시를 사용했습니다.
- TC-13과 TC-03의 Vitest 범위 통과. `JdSectionDetails.test.tsx`에서 미달·초과·판단 불가, 필수 요건과 검증된 근거, 기술 스택 세 묶음과 현재 결과·이력 Markdown의 순서를 확인했습니다. 관련 56개와 전체 98개, lint, 빌드가 통과했습니다. `npm run test:e2e -- --workers=1 --reporter=line`은 21개를 찾았고 Windows에서 `spawn EPERM`으로 워커 시작에 실패했습니다. Chromium 직접 실행도 플랫폼 채널 접근 오류로 종료됐습니다.
- TC-12의 jq 검증으로 세 사이트 선택, 정상 응답, 창작 인용, 매칭 시간 초과 응답의 판정을 확인했습니다. `scripts/real-url-e2e-test.sh`는 Git Bash의 Win32 오류 5로 시작하지 못했습니다. 워커 실행 시점에는 실제 공고용 `.env`와 `GEMINI_API_KEY`가 없어 실제 분석을 하지 못했습니다.
- AC-09/TC-12 실호출은 PR 게시 후 개발자 PC에서 실행했습니다(2026-12-10 KST, PR head c59ca5a, 개발자 PC `.env`의 Gemini 키, 백엔드 루프백 18080). 공고 가져오기 3/3, 분석 5/5 PASS, 시간 초과 0회입니다. 공고 가져오기는 원티드 static-html 972자, 사람인 image-ocr 2178자, 잡코리아 image-ocr 1432자입니다. 각 분석의 섹션 분리·주요업무 판정·인용 부분 문자열 검사는 스크립트 판정으로 통과했습니다.

  | 실행 | 케이스 | 사이트 | 응답 시간(초) | 판정 |
  |---|---|---|---|---|
  | 1 | wanted-text | wanted | 14.48 | PASS |
  | 2 | saramin-text | saramin | 31.74 | PASS |
  | 3 | jobkorea-detail | jobkorea | 28.12 | PASS |
  | 4 | wanted-text | wanted | 18.13 | PASS |
  | 5 | saramin-text | saramin | 43.07 | PASS |

- 위 실호출에서는 기본 사람인 공고(rec_idx=55162648)가 마감돼 임시 케이스 파일의 공고(rec_idx=55545937)를 사용했습니다. Windows Git Bash에서 `curl --data`로 전송한 한국어 요청이 `400 INVALID_REQUEST`로 끝나, 당시에는 스크립트 사본에서 `--data-binary @파일`로 실호출을 마쳤습니다.
- #427에서 저장소 스크립트도 임시 UTF-8 JSON 파일을 `curl --data-binary`로 전송하도록 수정했습니다. Windows `jq`·`curl`과 로컬 mock으로 한국어 원문을 담은 5회 요청이 통과하고 조작된 인용과 시간 초과 응답은 실패하는 것을 확인했습니다. 원문 전체를 비교하도록 mock을 보강한 뒤 직접 파일을 전송해 정상 요청은 HTTP 200, 첫 한글 글자가 손상된 요청은 HTTP 400을 확인했습니다.
- AC-09 저장소 스크립트 재실행(개발자 PC, 2026-12-10 KST, PR head 2a54713의 `--data-binary` 버전 그대로, 개발자 PC `.env`의 Gemini 키): 종료 코드 0, 공고 3/3, 분석 5/5 PASS. 사람인만 마감된 55162648 대신 살아 있는 55545937을 임시 `--cases` 파일로 지정했습니다(main의 케이스 파일은 #428에서 같은 공고로 교체).

  | 실행 | 케이스 | 사이트 | 응답 시간(초) | 판정 |
  |---|---|---|---|---|
  | 1 | wanted-text | wanted | 23.17 | PASS |
  | 2 | saramin-text | saramin | 10.42 | PASS |
  | 3 | jobkorea-detail | jobkorea | 43.05 | PASS |
  | 4 | wanted-text | wanted | 21.21 | PASS |
  | 5 | saramin-text | saramin | 22.73 | PASS |

  공고 가져오기: 원티드 static-html 972자, 사람인 image-ocr 2149자, 잡코리아 image-ocr 1408자.
- AC-06의 TC-09와 AC-07의 TC-10은 통과했고, 두 기준의 TC-13은 Vitest 범위를 통과했습니다. 워커(Windows)에서는 TC-13의 Playwright가 `spawn EPERM`으로 중단됐습니다. PR 게시 후 클라우드(Linux, Chromium)에서 PR head 2a54713으로 `CI=1 npx playwright test`(route mock)를 실행해 21개가 모두 통과했습니다. 이 중 TC-13 케이스(`TC-08·TC-13 항목 판정과 경력 경고를 화면·Markdown·인쇄에 표시한다` 현재 결과·이력 2개, `TC-13 경력을 판단할 수 없으면 경고 없이 결과와 인쇄에 상태를 표시한다`)가 필수 요건 상태와 근거, 경력 미달·초과 경고와 판단 불가 시 경고 생략, 기술 스택 세 묶음과 대체 기술의 화면·Markdown·인쇄 표시를 확인합니다. 이로써 AC-06·AC-07을 완료로 표시합니다.
- AC-08은 TC-11의 백엔드 테스트에서 JD 적합도 전용 제한 시간과 시간 초과 시 문장 첨삭 성공을 확인했습니다. 프런트 `App.test.tsx`의 부분 실패 테스트에서 JD 적합도 오류와 문장 첨삭 결과가 함께 표시되는 것을 확인했습니다.
- #427에서 PostgreSQL 마이그레이션을 포함한 백엔드 테스트 341개와 `bootJar`, Vitest 98개, 프런트 lint·빌드가 통과했습니다.
- `docker compose -f compose.local.yaml up -d --build`와 `ps`는 Docker Desktop 엔진 접근 거부로 중단됐습니다. `scripts/smoke-test.sh`는 Git Bash의 Win32 오류 5로 시작하지 못했습니다. fixture JAR와 Vite를 직접 띄워 양쪽 health, 프록시 인증, 텍스트·PDF·DOCX 분석 응답, 짧은 이력서 오류와 분석 이력 비저장을 확인했습니다.
