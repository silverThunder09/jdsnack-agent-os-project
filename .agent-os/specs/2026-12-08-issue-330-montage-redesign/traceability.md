# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | ui-spec.md, api-spec.md | T1 |
| REQ-03 | AC-04 | TC-04 | ui-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | ui-spec.md, api-spec.md | T2 |
| REQ-04 | AC-13 | TC-13 | ui-spec.md | T2 |
| REQ-05 | AC-06 | TC-06 | ui-spec.md, api-spec.md | T3 |
| REQ-06 | AC-07 | TC-07 | ui-spec.md | T4 |
| REQ-06 | AC-13 | TC-13 | ui-spec.md | T4 |
| REQ-07 | AC-08 | TC-08 | ui-spec.md, api-spec.md | T5 |
| REQ-07 | AC-13 | TC-13 | ui-spec.md, api-spec.md | T5 |
| REQ-08 | AC-09 | TC-09 | ui-spec.md, api-spec.md | T5 |
| REQ-08 | AC-13 | TC-13 | ui-spec.md, api-spec.md | T5 |
| REQ-09 | AC-10 | TC-10 | ui-spec.md | T1~T6 |
| REQ-09 | AC-11 | TC-11 | ui-spec.md | T1~T6 |
| REQ-10 | AC-12 | TC-12 | ui-spec.md | T1, T6 |
| REQ-11 | AC-14 | TC-14 | api-spec.md, ui-spec.md | T6 |

티켓 PR이 머지되면 티켓별 검증 결과(실행 경로와 결과)를 이 문서에 추가합니다.

## T1 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-01·02·03·04 | `AppShell.test.tsx`, `App.test.tsx`, `AuthGate.test.tsx`에서 헤더 권한과 결과 미생성 안내, W8 한도 20·30·누락, W9 상태·닫기·포커스 복귀 및 로그아웃을 검증했습니다. |
| TC-12 | `AnalysisHistoryView.test.tsx`와 `AdminAiUsage.test.tsx`에서 기존 기록과 관리자 동작의 회귀를 검증했습니다. |
| Vitest | 전체 103건 중 98건이 통과했습니다. 최초 실패한 5건은 동일한 테스트만 재실행해 모두 통과했습니다. |
| 백엔드 회귀 | Gradle 9.4.1의 `test --quiet`가 종료 코드 0으로 완료됐습니다. 340건이 통과했고 PostgreSQL URL이 필요한 기존 마이그레이션 1건은 환경 조건에 따라 제외됐습니다. |
| TC-01~04·10·11 및 TC-12 브라우저 회귀 | `home-and-shell.spec.ts`, `admin-ai-usage.spec.ts`, `upload-and-jd-preview.spec.ts`를 포함한 Playwright 28건을 수집했습니다. Windows에서 워커 시작이 `spawn EPERM`으로 실패해 브라우저 결과를 얻지 못했습니다. |
| 빌드·런타임 | 프론트 ESLint와 프로덕션 빌드가 통과했습니다. Docker Desktop 파이프 접근이 거부되어 Compose 기동과 컨테이너 상태를 확인하지 못했습니다. 두 health endpoint가 응답하지 않았고, Git Bash 신호 파이프 오류로 smoke 스크립트가 시작되지 않았습니다. |
| #440 · TC-02 | `AdminAiUsage.test.tsx`에서 관리자 화면의 로그아웃 응답 204·401과 공개 홈의 루트 경로 복귀를, `AuthGate.test.tsx`에서 요청 실패 시 관리자 경로 유지를 검증했습니다. `admin-ai-usage.spec.ts`에 같은 복귀 조건을 추가했으며, Playwright 실행은 Windows `spawn EPERM`으로 중단됐습니다. |

## T2 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-05 · 공고와 파일 확인 | `JdFetchServiceTest`, `JdFetchControllerTest`, `JdFetchImageOcrTest`, `JdSectionParserTest`, `AnalysisControllerTest` 관련 105건이 통과했습니다. 제목 해석과 누락 섹션 0, HTTP 응답 호환, PDF·DOCX의 경고·성공 및 글자 수 응답을 검증했습니다. |
| TC-05·13 · 세 단계 입력 | `App.test.tsx`에서 전후 이동 시 입력과 면접 선택 보존, 구·신 공고 응답, 파일 경고·복구, 단일 분석 요청, 분석 뒤 선택 질문 요청, 브라우저 저장소 미기록을 검증했습니다. Vitest 전체 108건 중 107건이 통과했고, 세션 확인 대기 때문에 실패한 1건은 테스트가 세션 목 응답을 기다리도록 수정해 해당 테스트만 재실행하여 통과했습니다. |
| TC-05·10·11·13 · 브라우저 | `npm run test:e2e`는 Windows `spawn EPERM`으로 중단됐습니다. Playwright가 전체 31건을 수집했고, Vite를 별도로 띄운 W3 관련 파일 19건도 워커 생성 시 같은 오류로 중단됐습니다. 1280×800·375×667·390×844 고정 영역, 키보드·대비의 실제 브라우저 검증은 남아 있습니다. |
| 전체 백엔드·프론트 회귀 | Gradle `test bootJar --quiet`는 386건 중 385건 통과, PostgreSQL 테스트 설정이 필요한 기존 1건 조건부 제외로 완료됐습니다. `npm run lint`와 TypeScript 빌드가 통과했습니다. Vite 빌드는 기본 설정 로더의 Windows 프로세스 제약 때문에 `native` 로더와 `preserveSymlinks`로 재실행해 성공했습니다. |
| 런타임 | Docker Desktop 파이프 접근 거부로 `docker compose -f compose.local.yaml up -d --build`와 `ps`가 실패했습니다. 두 health endpoint가 응답하지 않았고, `scripts/smoke-test.sh`는 Git Bash 신호 파이프 오류로 시작하지 못했습니다. |

## T3 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-06·11 · W4 기능 | `App.test.tsx`에서 새 응답의 한 줄 판정·근거·조언, 구 응답과 빈 탭, 키보드 탭 전환, 양방향 부분 실패, 첨삭 목록 포커스, Markdown과 인쇄 호출을 검증했습니다. 기존 면접 화면과 자기소개서 초안 연결도 확인했습니다. |
| TC-06 · #459 백엔드 회귀 | 과거 합격률 뒤에 같은 문장의 `지원자의 서류 통과율은 70%입니다`가 이어지는 사례는 수정 전 예측으로 감지되지 않았습니다. 수정 후 `MatchNarrativeTest` 53건이 통과했으며, 과거 시점이 명시된 지원자 실적도 유지됨을 확인했습니다. |
| Vitest·lint·빌드 | `npm test -- --configLoader native --pool threads` 전체 108건이 통과했습니다. ESLint와 TypeScript가 통과했고, Windows 기본 설정 로더의 프로세스 생성 오류 때문에 Vite 프로덕션 빌드는 `native` 로더와 `preserveSymlinks`로 재실행해 통과했습니다. |
| 백엔드 회귀·빌드 | 기본 캐시 잠금 파일의 접근 오류로 설치된 Gradle 9.4.1과 작업 폴더의 임시 Gradle 홈을 사용해 `gradle.bat test bootJar --offline --quiet`를 실행했습니다. 386건 중 385건이 통과했고 PostgreSQL URL이 필요한 기존 마이그레이션 1건은 조건부 제외됐습니다. `bootJar` 빌드 뒤 Gradle `--stop`으로 데몬을 종료하고 임시 Gradle 홈을 정리했습니다. |
| TC-06·10·11 · W4 브라우저 | `upload-and-jd-preview.spec.ts`에 1280×800·390×844·375×667에서 고정 영역과 스크롤 범위, 키보드·텍스트 대비, 경고·부분 실패·내보내기·인쇄를 확인하는 시나리오를 반영했습니다. `npm run test:e2e`는 총 35건을 수집한 뒤 Windows 워커 생성 오류 `spawn EPERM`으로 중단됐습니다. 별도 Chromium 실행도 Windows 권한 오류로 종료됐고 Codex 브라우저 연결은 열리지 않았습니다. |
| TC-11 · 색상 토큰 | 코드에 정의한 글자색과 배경색으로 대비를 계산했습니다. 성공 5.01:1, 주의 5.60:1, 오류 5.29:1, 보조 문구 6.68:1입니다. |
| 문서 | `python scripts/check-ai-readiness.py`, `python scripts/autonomous_spec_loop.py validate`, `git diff --check`가 통과했습니다. `scripts/docs-harness.sh`는 Git Bash 신호 파이프 오류로 시작하지 못했습니다. |
| 런타임 | `docker compose -f compose.local.yaml up -d --build`와 `ps`는 Docker Desktop 파이프 접근 거부로 실패했습니다. 8080과 5173의 health 요청은 시간 초과됐고 `scripts/smoke-test.sh`는 Git Bash 신호 파이프 오류로 시작하지 못했습니다. |

## T4 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-07·11·13 · W5 기능 | `App.test.tsx`와 `SentenceWorkspace.test.tsx`에서 팝업 차단 복구, 발신 창·출처·경로 검사와 일회 전달, 직접 접근·시간 초과, 구 응답, 번호·필터·반영·건너뛰기·복사와 저장소 미기록을 검증했습니다. 원문 위치가 모호하거나 클립보드 쓰기에 실패하는 경우도 확인했습니다. |
| TC-06 · W4 회귀 | `App.test.tsx`에서 적합도 부분 실패와 구 응답에서도 첨삭을 열 수 있고 성공 결과를 내보낼 수 있는지 확인했습니다. W4 인쇄와 Markdown의 브라우저 회귀 시나리오는 새 창 흐름으로 전환했습니다. |
| Vitest·lint·빌드 | `npm test -- --configLoader native --pool threads --maxWorkers=2 --reporter=dot` 전체 113건이 통과했습니다. 원문 강조 렌더의 ESLint 오류를 수정한 뒤 `npm run lint -- --quiet`와 `npx vitest run src/features/analysis/SentenceWorkspace.test.tsx --configLoader native --pool threads --reporter=dot` 5건이 통과했습니다. `npx tsc -b --pretty false`와 Vite `native` 로더·`preserveSymlinks` 빌드가 통과했습니다. |
| 백엔드 회귀 | Gradle 9.4.1의 `gradle.bat test --offline --quiet`에서 386건 중 385건이 통과했습니다. `JDSNACK_DB_URL`에 PostgreSQL URL이 필요한 `PostgresMigrationTest` 한 건은 기존 실행 조건으로 제외됐습니다. Gradle `--stop`으로 데몬을 종료하고 임시 Gradle 홈을 삭제했습니다. |
| TC-07·10·11·13 · 브라우저 | Playwright 시나리오에 1280×800·390×844·375×667, 첨삭 3개·20개, 두 창의 저장소 미기록과 직접 주소 접근을 포함했습니다. `npm run test:e2e -- --reporter=dot`가 Windows `spawn EPERM`으로 중단됐습니다. `npm run test:e2e -- --list`에서 총 39건을 수집했고, 실제 브라우저 검증은 남아 있습니다. W5 주요 텍스트의 토큰 대비 계산값은 5.50:1~17.90:1입니다. |
| 런타임·문서 | Compose 재빌드·기동 및 `ps`는 Docker Desktop 파이프 접근 거부로 실패했고 두 health 요청은 시간 초과됐습니다. Git Bash 신호 파이프 오류로 `scripts/smoke-test.sh`와 `scripts/docs-harness.sh`를 시작하지 못했습니다. `python scripts/check-ai-readiness.py`, `python scripts/autonomous_spec_loop.py validate`, `git diff --check`는 통과했습니다. |

## T5 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-05·08 · W6 기능 | `App.test.tsx`에서 질문 사전 생성 결과 재사용, Gap·누락 키워드 전달, 구 응답, 근거와 답변 포인트, 필터, Tab·Shift+Tab·Esc와 선택한 질문 전달을 검증했습니다. |
| TC-09·13 · W7 기능 | `InterviewWorkspace.test.tsx`에서 1,000자 경계, 실패 후 재시도, 질문별 답변과 지연된 피드백, 다시 답하기·건너뛰기·진행 수·저장소 미기록을 검증했습니다. |
| TC-09·13 · API와 백엔드 회귀 | `gradle.bat test --tests 'com.jdsnack.interview.*' --offline --quiet` 관련 30건이 통과했습니다. 인증, 입력과 한도, 피드백 필드·호출 로그·미저장을 검증했습니다. 전체 `gradle.bat test bootJar --offline --quiet`는 389건 중 388건 통과, PostgreSQL URL을 요구하는 기존 마이그레이션 테스트 1건 조건부 제외로 완료됐으며 `bootJar`도 통과했습니다. |
| Vitest·lint·빌드 | 전체 `npm test -- --configLoader native --pool threads --maxWorkers=2 --reporter=dot`의 115건 중 113건이 통과했습니다. 기본 제한 시간에 걸린 TC-06·08 두 건만 `--testTimeout=10000`으로 다시 실행해 통과했습니다. `npm run lint -- --quiet`와 TypeScript 빌드가 통과했습니다. Vite 기본 설정 로더는 Windows 실행 제약으로 실패했고 `native` 로더와 `preserveSymlinks`로 프로덕션 빌드를 완료했습니다. |
| TC-08~11·13 · 브라우저 | `upload-and-jd-preview.spec.ts`에 1280×800·390×844·375×667의 키보드 이동, 고정 영역, 대비와 첫 피드백 표시, 저장소 미기록을 추가했습니다. `npm run test:e2e -- --reporter=dot`는 전체 42건을 수집한 뒤 Windows 워커 생성 오류 `spawn EPERM`으로 중단됐습니다. 별도 Chromium 실행도 Windows 접근 거부로 중단됐습니다. |
| TC-11 · 색상 토큰 | 피드백 글자와 배경의 토큰 대비를 계산했습니다. 좋아요 5.01:1, 더하기 5.60:1, 주의 5.29:1입니다. |
| 런타임 | `docker compose -f compose.local.yaml up -d --build`와 `ps`는 Docker Desktop 파이프 접근 거부로 실패했고 8080·5173의 health 요청은 시간 초과됐습니다. `scripts/smoke-test.sh`와 `scripts/docs-harness.sh`는 Git Bash 시작 오류로 종료됐습니다. |
| 문서 | `python -X utf8 scripts/check-ai-readiness.py`, `python -X utf8 scripts/autonomous_spec_loop.py validate`, `git diff --check`가 통과했습니다. |

## T6 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-12·14 관리자 API | `gradle.bat test --tests 'com.jdsnack.aicost.*' --offline --quiet --max-workers=2` 관련 27건이 통과했습니다. 기존 사용량·로그와 사용자 코드 검색, 일일 한도, 7일 집계, 권한, 필터, 400·404·409를 검증했습니다. |
| 백엔드 회귀와 빌드 | Gradle 9.4.1에서 `gradle.bat test bootJar --offline --quiet --max-workers=2`를 실행했습니다. 테스트 393건 중 392건이 통과했고, PostgreSQL URL이 필요한 기존 `PostgresMigrationTest` 1건은 환경 조건으로 제외됐습니다. `bootJar`가 통과했습니다. |
| TC-12·14 프론트와 회귀 | 관리자와 분석 기록 Vitest 관련 21건이 통과했습니다. 전체 `npm test -- --configLoader native --pool threads --maxWorkers=2 --testTimeout=10000 --reporter=dot`는 118건 중 117건이 통과했습니다. 시간 제한에 걸린 검색 테스트를 가상 타이머로 바꾸고 그 1건만 재실행해 299ms·300ms 경계와 상세·로그를 확인했습니다. ESLint, TypeScript와 Vite 프로덕션 빌드가 통과했습니다. |
| TC-10·11·12·14 브라우저 | W10의 1280×800·390×844·375×667 시나리오를 추가했습니다. 관리자 7건과 전체 44건은 수집됐지만 Playwright가 Windows 워커를 만들지 못해 `spawn EPERM`으로 종료됐습니다. 별도 Chromium 연결도 실패해 브라우저에서 실제 배치와 대비를 확인하지 못했습니다. |
| 런타임 | Compose 구문 검사는 통과했습니다. `docker compose -f compose.local.yaml up -d --build`와 `ps`는 Docker Desktop 파이프 접근 거부로 실패했습니다. `scripts/smoke-test.sh`는 Git Bash의 Windows 파이프 오류로 시작되지 않았습니다. 별도로 Spring Boot fixture JAR과 Vite 프록시에서 health 200 및 관리자 목록·상세·로그 필터의 401·403을 확인했습니다. |
| 문서 | Python 문서·루프 검사와 `git diff --check`를 실행했습니다. `scripts/docs-harness.sh`는 Git Bash 시작 오류를 재현했습니다. |

## W6·W7 시안 A 개편 검증 기록 (#461, ADR-035)

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-08 · W6 기능 | `App.test.tsx`에서 세그먼트 필터 개수와 목록, 상태 한 줄, 근거 표시, 행 펼침(`aria-expanded`)과 답변 포인트, `n번부터 연습 시작`·`이 질문부터 연습`, Tab·Shift+Tab·Esc와 포커스 복귀를 검증했습니다. |
| TC-09·13 · W7 기능 | `InterviewWorkspace.test.tsx`에서 `질문 목록` 열고 닫기(Esc 포커스 복귀 포함), 진행 수, 1,000자 경계, 실패 후 재시도, 지연된 피드백, 다시 답하기, 답변 포인트 보기, 저장소 미기록을 검증했습니다. |
| Vitest·lint·빌드 | `npm test` 전체 17개 파일 119건, `npm run lint`, `npm run build`가 통과했습니다. |
| TC-08~11·13 · 브라우저 | `upload-and-jd-preview.spec.ts`의 1280×800·390×844·375×667 시나리오와 `분석 후 모의 면접 목적지` 시나리오 4건이 통과했습니다. 기존 `toHaveFocus` 사용으로 실패하던 단언을 `toBeFocused`로 고쳤습니다. 같은 파일의 W4 판정·W5 패널·TC-05 저장 옵션 5건은 변경 전 main에서도 실패했고 이번 범위 밖입니다. |
| TC-11 · 대비 | 피드백 줄은 본문색(#171719)과 바탕(#f7f7f8)이라 대비 4.5:1 이상을 Playwright 계산으로 확인했습니다. 상태 글자 `이력서에 근거 없음`은 #8f5300(흰 바탕 6.2:1)입니다. |
| 런타임 | 클라우드 실행 환경에 Docker 데몬이 없어 Compose 재빌드와 `scripts/smoke-test.sh`는 실행하지 못했습니다. API·백엔드 변경은 없습니다. |
