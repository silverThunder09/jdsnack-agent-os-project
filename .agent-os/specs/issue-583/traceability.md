# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | api-spec.md | T2 |
| REQ-04 | AC-04 | TC-04 | requirements.md | T2 |
| REQ-04 | AC-05 | TC-05 | requirements.md | T1, T2 |

## 검증 기록

- T1 (AC-01, AC-02, AC-05, TC-01, TC-02, TC-05):
  - PR #606의 최종 head `50b1ff4`(2026-12-22 머지)의 CI에서 fixture Playwright 57개가 모두 통과했습니다. #634에서 고친 두 시나리오도 포함됩니다. 같은 CI에서 프론트 lint·Vitest·build, `bash ./scripts/smoke-test.sh`, 백엔드 컨테이너 빌드, 문서 하네스가 통과했습니다. 로컬 브라우저 실행을 막던 `spawn EPERM`은 루프 Codex 샌드박스 문제였고 ADR-051로 고쳤습니다. 이 CI 결과를 근거로 개발자 승인 아래 AC-01·AC-02·AC-05의 T1 범위를 체크했습니다. [Playwright CI](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50966648337/job/157341912687) · [프론트 CI](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50966648337/job/157341912491) · [Compose smoke CI](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50966648337/job/157341912608)
  - PR #606의 리뷰 대상 `70643c0`에서 `npm run test:e2e -- --reporter=json`은 fixture Playwright 55개 통과·2개 실패였습니다. `저장된 이전 옵션과 관계없이 세 단계에서 텍스트 이력서를 한 번 제출한다`는 결과가 표시된 뒤 진행 상태 제목을 찾다가 실패했고, `적합도 부분 실패에서 문장 첨삭을 보고 Markdown과 인쇄를 사용한다`는 닫기 버튼의 클릭 응답 전에 팝업이 종료되어 실패했습니다. [CI의 Playwright 로그](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50954729219/job/157302645948)
  - 같은 리뷰 대상의 CI에서 프론트 lint·build, Vitest 161개, `bash ./scripts/smoke-test.sh`, 백엔드 컨테이너 `/api/health` 응답 검증이 통과했습니다. [프론트 CI](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50954729219/job/157302645963) · [Compose smoke CI](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50954729219/job/157302646107) · [컨테이너 health CI](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50954729219/job/157302646044)
  - #634에서 성공한 분석 결과의 제목을 정확히 검증하고, 팝업 닫기 동작은 실제 `close` 이벤트로 확인하도록 수정했습니다. 단일 POST와 요청 본문, 입력 보존·초기화, 첨삭 표시, 다운로드 내용과 인쇄 검증을 유지합니다. 현재 결과의 Markdown 섹션 순서를 설명하도록 분석 UI 정본을 갱신했습니다.
  - 수리 변경에 대해 수정한 E2E 파일의 ESLint, 프론트 TypeScript·Vite 빌드, `python scripts/check-ai-readiness.py`, `git diff --check`가 통과했습니다. Playwright의 `--list`에서 두 테스트를 모두 확인했으며, 실행은 `spawn EPERM`으로 시작하지 못했습니다. Compose 재빌드·상태 확인도 Docker Desktop Linux 엔진 연결 오류로 막혔고, 직접 health 요청은 시간 초과, smoke는 Git Bash의 신호 파이프 생성 권한 오류로 실행하지 못했습니다. 수리 변경의 브라우저 통과는 PR CI에서 확인해야 합니다.

  이전 리뷰 및 구현 검증 이력

  - PR #606의 리뷰 대상 `270637c`에서 fixture Playwright 49개 통과·8개 실패. 원본 로그에서 실패한 시나리오 8개를 모두 확인했습니다. 공통 포인트 색·결과 카드 스타일 1건, 입력 보존·이전 버튼 2건, 항목 판정·경력 경고 2건(미달·초과), 문장 첨삭 패널 3건(1280×800·390×844·375×667)입니다. [CI의 Playwright 로그](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50642107360/job/156264480061)
  - CI 증거 요약의 미식별 2건은 `미달`·`초과`입니다. 증거 목록에는 이 두 제목의 이전 이름인 `이력`·`현재 결과`와 T1에서 폐기된 과거 결과 상세 시나리오가 남아 있어 기존 항목 3건이 미보고로 집계됐습니다.
  - #611에서 결과 화면의 `한눈에 보기` 카드를 선택하고, `이전` 버튼·`주요업무` 제목·`1번 카드로 이동` 버튼을 정확한 접근성 이름으로 찾도록 수정했습니다. 기존 CSS 값·개수·상호작용·출력 검증을 유지합니다.
  - 수정한 E2E 파일 2개의 ESLint, 프론트 빌드, 문서 정적 검증이 통과했습니다. Playwright는 실패 시나리오 8개와 일반·관리자 메뉴 시나리오 2개를 `--list`로 인식했습니다. 해당 10개 실행은 `spawn EPERM`으로 시작하지 못했습니다. Compose Linux 엔진 연결이 실패했고 두 health 요청은 시간 초과됐습니다. smoke 스크립트는 셸 시작 권한 오류로 실행하지 못했습니다.
  - `cd frontend && npx vitest run src/App.test.tsx src/components/AppShell.test.tsx src/features/analysis/analysisUtils.test.ts src/features/analysis/JdSectionDetails.test.tsx src/features/admin/AdminAiUsage.test.tsx src/services/api.test.ts --reporter=dot`는 fork 생성 EPERM으로 실행 실패했습니다. 스레드 2개 재실행에서는 테스트 시간 초과 및 조회 실패가 발생했습니다. 단일 스레드에서 변경된 현재 결과 재열기·내보내기 테스트를 다시 실행하여 통과했습니다.
  - `cd frontend && npm run lint`, `npm run build`, `npm test -- --pool=threads --maxWorkers=1 --testTimeout=30000 --reporter=json --outputFile=.ticket-vitest.json` 통과. Vitest 161개 성공, 실패·건너뛴 테스트 0개. 최종 변경 E2E 파일의 ESLint 확인도 통과했습니다.
  - `cd backend && ./gradlew.bat test build --quiet` 종료 코드 0. JUnit XML 53개 클래스, 511개 중 507개 성공, 실패·오류 0개, PostgreSQL 전용 `PostgresMigrationTest` 4개는 기존 환경변수 조건에 따라 실행되지 않았습니다. JAR 생성 및 Gradle daemon의 성공 결과를 확인했고 `./gradlew.bat --stop --quiet` 종료 코드 0으로 정리했습니다.
  - `cd frontend && npm run test:e2e -- --reporter=dot`는 spawn EPERM으로 브라우저 시작 실패했습니다. 권한 요청도 실행 환경에서 거절되었습니다. `node node_modules/@playwright/test/cli.js test --list --reporter=list`에서 4개 파일 57개 테스트 인식은 확인했습니다.
  - fixture 모드에서 `docker compose -f compose.local.yaml up -d --build`를 실행했으나 Docker Desktop Linux 엔진 연결이 실패했습니다. Docker Desktop 시작 권한 요청 실패, Compose 상태 조회 실패, 백엔드와 프론트 프록시 `/api/health` 연결 실패, `scripts/smoke-test.sh` Git Bash 시작 실패를 확인했습니다.
  - `python scripts/check-ai-readiness.py`, `git diff --check` 통과. 백엔드 JD, AI 비용, migration 및 서버 API 구현의 변경 경로가 비어 있음을 확인했습니다.
- T2 (AC-03~AC-05, TC-03~TC-05)
  - 서버 기록 API 7개의 매핑과 전용 Controller·Service·Repository·모델을 제거했습니다. MockMvc는 기록의 존재 여부와 관계없는 404·`NOT_FOUND`, 비인증 401, 기존 데이터 보존, 추천함 목록의 로그아웃 후 접근 차단을 검사합니다.
  - 관련 Gradle 테스트 첫 실행은 Windows에서 Mockito의 런타임 attach 권한 오류가 발생해 중단했습니다. 임시 Gradle init script로 테스트 JVM에 Mockito agent를 미리 로드하고 `gradlew.bat -I .ticket-mockito.init.gradle test build --quiet --max-workers=2`를 실행했습니다. 전체 513개 중 509개가 통과했고 실패·오류는 0개입니다. PostgreSQL 전용 4개는 기존 환경변수 조건에 따라 실행되지 않았습니다.
  - fixture Spring Boot JAR와 Vite를 각각 로컬에서 띄워 직접 및 프록시 health의 `UP`을 확인했습니다. 같은 프록시에서 폐기 경로 7개 모두 비인증 401·`AUTHENTICATION_REQUIRED`와 인증 404·`NOT_FOUND`를 반환했고, 추천함 목록의 로그아웃 후 차단도 확인했습니다.
  - `npm run lint`와 `npm run build`는 통과했습니다. `npm test -- --reporter=dot`에서 Vitest 145개 통과·16개 실패를 확인했습니다. 실패 파일 8개는 `--maxWorkers=1` 재실행에서 63개 통과·32개 실패였고, 같은 파일을 `npm test -- --pool=threads --maxWorkers=1 --testTimeout=30000 --reporter=json`으로 재실행해 95개 전부 통과했습니다. 최초 실행과 최종 재실행을 합쳐 161개 테스트의 통과를 확인했습니다.
  - `npm run test:e2e -- --reporter=dot`에서 테스트 57개를 시작했습니다. Windows 클립보드의 줄바꿈 차이로 문장 첨삭 패널 시나리오 3개가 실패했고, 전체 실행은 결과 집계가 나오지 않아 중단했습니다. 동일 3개를 `npm run test:e2e -- --grep '문장 수와 관계없이 패널을 고정한다' --workers=1 --global-timeout=120000 --reporter=json`으로 재실행해 같은 3개 비교 실패와 Playwright 정리 단계 시간 초과를 확인했습니다.
  - `python scripts/check-ai-readiness.py`와 `git diff --check`가 통과했습니다. 프론트 소스, 백엔드 JD·AI 비용 패키지 및 Flyway migration 경로는 기준 커밋과 동일합니다.
  - fixture 모드의 `docker compose -f compose.local.yaml up -d --build`와 `docker compose -f compose.local.yaml ps`는 Docker Desktop Linux 엔진 연결 실패로 종료 코드 1을 반환했습니다. Docker Desktop 시작도 프로세스 종료로 실패했습니다. 백엔드와 프론트 프록시 health 요청은 시간 초과되었고 `bash scripts/smoke-test.sh`는 Git Bash 시작 중 권한 오류로 차단되었습니다.
  - 게시 전 검사 1·2회차에서 AI-readiness와 로컬 PR 계약은 통과했습니다. 문서 하네스는 `loop-execute-publish-test.sh`의 새 커밋 부재 검사에서 기대한 종료 코드 20 대신 127을 받아 두 차례 게시를 막았습니다. 앞서 `backends-contract-test.sh`는 두 차례 모두 `rg: command not found`를 보고했습니다.
  - 설치된 워커는 고정 Linux Node 바이너리를 절대 경로로 실행하지만, 게시 회귀 테스트는 PATH에서 `node`를 찾습니다. 워커 설정에는 이 바이너리 디렉터리를 PATH에 추가하는 항목이 없습니다. 127의 유력한 원인은 `node` 명령 탐색 실패이며, 현재 세션의 WSL 실행이 `Wsl/E_ACCESSDENIED`로 거부되어 워커의 실제 명령 해석 결과는 확인하지 못했습니다.
  - 게시 재개 전 같은 WSL 계정과 환경에서 `command -v rg node` 및 `node --version`을 확인하고 `bash scripts/docs-harness.sh --worker`를 다시 실행해야 합니다. AC-05는 통합 검증 결과가 나올 때까지 미완료입니다.
