# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | requirements.md | T1 |
| REQ-04 | AC-04 | TC-04 | api-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | api-spec.md | T1 |
| REQ-05 | AC-06 | TC-06 | ui-spec.md | T1 |

## 검증 기록

- AC-01·AC-02 / TC-01·TC-02: `JdFetchLogIntegrationTest`에서 단축 링크 및 대체 추출을 거친 수집의 최종 한 행, 사전 차단, 저장 열, 실패 코드와 저장 장애 시 원래 HTTP 응답 및 고정 로그를 확인했습니다.
- AC-03 / TC-03: `JdFetchAdminControllerTest`에서 90일 직전·경계·직후 행과 반복 정리를 확인했습니다. PostgreSQL 16.16 단일 사용자 모드에서도 V11 SQL을 적용해 기존 데이터 보존, 만료와 기간 양쪽 경계를 확인했습니다.
- TC-01~TC-05 PostgreSQL: PostgreSQL 16.16에서 `gradlew.bat test --offline --quiet --tests com.jdsnack.schema.PostgresMigrationTest --tests com.jdsnack.jd.JdFetchAdminControllerTest --tests com.jdsnack.jd.JdFetchLogIntegrationTest`를 실행해 20건이 통과했습니다. `postgres` 프로파일로 V10.1에서 V11로 올린 격리 스키마의 기존 데이터와 마이그레이션 멱등성, 수집 기록과 관리자 API를 확인했습니다.
- AC-04·AC-05 / TC-04·TC-05: `JdFetchAdminControllerTest`에서 1·7·90일 조회, 기간 경계, 성공률, 실패 순위, 미식별 호스트, 빈 집계, 관리자 권한 및 오류 응답을 확인했습니다.
- AC-06 / TC-06: 백엔드 `gradlew.bat test build --offline --quiet`가 통과했습니다. Mockito는 의존성 캐시의 에이전트를 JVM 시작 옵션으로 지정했습니다. 테스트 529건 중 524건이 통과했고 PostgreSQL 전용 5건은 이 실행에서 조건부 생략됐습니다. `check-ai-readiness.py`, `autonomous_spec_loop.py validate --repo .`, 활성 Spec ID 대조와 기준 브랜치 대비 경로 검사, `git diff --check`가 통과했습니다. 기존 인박스 마이그레이션 테스트는 V11이 추가된 적용 순서를 확인하도록 갱신했습니다.
- AC-06 / TC-06 런타임: fixture 모드의 `java -jar build/libs/jdsnack-backend-1.0.0.jar`를 임시 로컬 포트에서 띄워 `/api/health`의 200과 관리자 집계 비인증 요청의 401을 확인했습니다. Docker Desktop 시작 실패로 `docker compose -f compose.local.yaml up -d --build`와 Compose 컨테이너 상태·health는 확인하지 못했습니다. Git Bash가 권한 오류로 종료돼 `scripts/smoke-test.sh`와 `scripts/docs-harness.sh`의 전체 실행도 막혔습니다.
