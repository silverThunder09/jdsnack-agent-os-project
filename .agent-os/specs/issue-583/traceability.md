# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | api-spec.md | T2 |
| REQ-04 | AC-04 | TC-04 | requirements.md | T2 |
| REQ-04 | AC-05 | TC-05 | requirements.md | T1, T2 |

## 검증 기록

- T1 (AC-01, AC-02, TC-01, TC-02, TC-05):
  - `cd frontend && npx vitest run src/App.test.tsx src/components/AppShell.test.tsx src/features/analysis/analysisUtils.test.ts src/features/analysis/JdSectionDetails.test.tsx src/features/admin/AdminAiUsage.test.tsx src/services/api.test.ts --reporter=dot`는 fork 생성 EPERM으로 실행 실패했습니다. 스레드 2개 재실행에서는 테스트 시간 초과 및 조회 실패가 발생했습니다. 단일 스레드에서 변경된 현재 결과 재열기·내보내기 테스트를 다시 실행하여 통과했습니다.
  - `cd frontend && npm run lint`, `npm run build`, `npm test -- --pool=threads --maxWorkers=1 --testTimeout=30000 --reporter=json --outputFile=.ticket-vitest.json` 통과. Vitest 161개 성공, 실패·건너뛴 테스트 0개. 최종 변경 E2E 파일의 ESLint 확인도 통과했습니다.
  - `cd backend && ./gradlew.bat test build --quiet` 종료 코드 0. JUnit XML 53개 클래스, 511개 중 507개 성공, 실패·오류 0개, PostgreSQL 전용 `PostgresMigrationTest` 4개는 기존 환경변수 조건에 따라 실행되지 않았습니다. JAR 생성 및 Gradle daemon의 성공 결과를 확인했고 `./gradlew.bat --stop --quiet` 종료 코드 0으로 정리했습니다.
  - `cd frontend && npm run test:e2e -- --reporter=dot`는 spawn EPERM으로 브라우저 시작 실패했습니다. 권한 요청도 실행 환경에서 거절되었습니다. `node node_modules/@playwright/test/cli.js test --list --reporter=list`에서 4개 파일 57개 테스트 인식은 확인했습니다.
  - fixture 모드에서 `docker compose -f compose.local.yaml up -d --build`를 실행했으나 Docker Desktop Linux 엔진 연결이 실패했습니다. Docker Desktop 시작 권한 요청 실패, Compose 상태 조회 실패, 백엔드와 프론트 프록시 `/api/health` 연결 실패, `scripts/smoke-test.sh` Git Bash 시작 실패를 확인했습니다.
  - `python scripts/check-ai-readiness.py`, `git diff --check` 통과. 백엔드 JD, AI 비용, migration 및 서버 API 구현의 변경 경로가 비어 있음을 확인했습니다.
  - 실제 브라우저·Compose 검증은 CI에서 확인해야 합니다.
- T2 (AC-03~AC-05, TC-03~TC-05): 구현 및 검증 대기.
