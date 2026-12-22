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
  - PR #606의 리뷰 대상 `270637c`에서 fixture Playwright 49개 통과·8개 실패. 원본 로그에서 실패한 시나리오 8개를 모두 확인했습니다. 공통 포인트 색·결과 카드 스타일 1건, 입력 보존·이전 버튼 2건, 항목 판정·경력 경고 2건(미달·초과), 문장 첨삭 패널 3건(1280×800·390×844·375×667)입니다. [CI의 Playwright 로그](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50642107360/job/156264480061)
  - CI 증거 요약의 미식별 2건은 `미달`·`초과`입니다. 증거 목록에는 이 두 제목의 이전 이름인 `이력`·`현재 결과`와 T1에서 폐기된 과거 결과 상세 시나리오가 남아 있어 기존 항목 3건이 미보고로 집계됐습니다.
  - #611에서 결과 화면의 `한눈에 보기` 카드를 선택하고, `이전` 버튼·`주요업무` 제목·`1번 카드로 이동` 버튼을 정확한 접근성 이름으로 찾도록 수정했습니다. 기존 CSS 값·개수·상호작용·출력 검증을 유지합니다.
  - 수정한 E2E 파일 2개의 ESLint, 프론트 빌드, 문서 정적 검증이 통과했습니다. Playwright는 실패 시나리오 8개와 일반·관리자 메뉴 시나리오 2개를 `--list`로 인식했습니다. 해당 10개 실행은 `spawn EPERM`으로 시작하지 못했습니다. Compose Linux 엔진 연결이 실패했고 두 health 요청은 시간 초과됐습니다. smoke 스크립트는 셸 시작 권한 오류로 실행하지 못했습니다. 수정 후 브라우저와 Compose 결과를 확인할 때까지 T1 및 AC-05는 검증 대기입니다.
  - `cd frontend && npx vitest run src/App.test.tsx src/components/AppShell.test.tsx src/features/analysis/analysisUtils.test.ts src/features/analysis/JdSectionDetails.test.tsx src/features/admin/AdminAiUsage.test.tsx src/services/api.test.ts --reporter=dot`는 fork 생성 EPERM으로 실행 실패했습니다. 스레드 2개 재실행에서는 테스트 시간 초과 및 조회 실패가 발생했습니다. 단일 스레드에서 변경된 현재 결과 재열기·내보내기 테스트를 다시 실행하여 통과했습니다.
  - `cd frontend && npm run lint`, `npm run build`, `npm test -- --pool=threads --maxWorkers=1 --testTimeout=30000 --reporter=json --outputFile=.ticket-vitest.json` 통과. Vitest 161개 성공, 실패·건너뛴 테스트 0개. 최종 변경 E2E 파일의 ESLint 확인도 통과했습니다.
  - `cd backend && ./gradlew.bat test build --quiet` 종료 코드 0. JUnit XML 53개 클래스, 511개 중 507개 성공, 실패·오류 0개, PostgreSQL 전용 `PostgresMigrationTest` 4개는 기존 환경변수 조건에 따라 실행되지 않았습니다. JAR 생성 및 Gradle daemon의 성공 결과를 확인했고 `./gradlew.bat --stop --quiet` 종료 코드 0으로 정리했습니다.
  - `cd frontend && npm run test:e2e -- --reporter=dot`는 spawn EPERM으로 브라우저 시작 실패했습니다. 권한 요청도 실행 환경에서 거절되었습니다. `node node_modules/@playwright/test/cli.js test --list --reporter=list`에서 4개 파일 57개 테스트 인식은 확인했습니다.
  - fixture 모드에서 `docker compose -f compose.local.yaml up -d --build`를 실행했으나 Docker Desktop Linux 엔진 연결이 실패했습니다. Docker Desktop 시작 권한 요청 실패, Compose 상태 조회 실패, 백엔드와 프론트 프록시 `/api/health` 연결 실패, `scripts/smoke-test.sh` Git Bash 시작 실패를 확인했습니다.
  - `python scripts/check-ai-readiness.py`, `git diff --check` 통과. 백엔드 JD, AI 비용, migration 및 서버 API 구현의 변경 경로가 비어 있음을 확인했습니다.
- T2 (AC-03~AC-05, TC-03~TC-05): 구현 및 검증 대기.
