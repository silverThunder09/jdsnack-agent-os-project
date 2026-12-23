# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-22입니다. 한 티켓에서 수집 결과를 기록하고, 관리자 조회와 보관 만료까지 검증합니다. [완료 정의](../../../standards/definition-of-done.md)를 따르고 결과를 [추적성](traceability.md)에 남깁니다.

### T1. JD 수집 결과 기록과 관리자 사이트별 성공률 조회 제공

- 상태: `completed`
- 의존성은 없습니다.
- paths: [backend/src/main/java/com/jdsnack/jd/, backend/src/main/resources/db/migration/V11__jd_fetch_log.sql, backend/src/test/java/com/jdsnack/jd/, backend/src/test/java/com/jdsnack/schema/PostgresMigrationTest.java, backend/src/test/java/com/jdsnack/agentinbox/AgentInboxMigrationTest.java, docs/architecture/backend-architecture.md, docs/architecture/system-overview.md, .agent-os/specs/issue-584/api-spec.md, .agent-os/specs/issue-584/plan.md, .agent-os/specs/issue-584/traceability.md]
- `JdFetchService`의 완료 지점에 기록을 연결합니다. JD 패키지에 기록 모델·저장소·기록 서비스와 정리 작업을 두고 저장 장애를 수집 결과에서 격리합니다. 기존 스케줄러를 이용해 만료 행을 일일 정리하고 신규 Flyway 버전은 구현 시 최신 main에서 확인합니다.
- JD 패키지에 관리자 조회 Controller, 집계 Service, 응답 DTO를 둡니다. 기존 세션 및 관리자 인터셉터를 사용하고, 응답은 집계 DTO를 반환합니다. 백엔드 아키텍처 및 런타임 맵에 기록과 집계 데이터 흐름을 연결합니다.
- AC-01~AC-06을 TC-01~TC-06으로 검증합니다. 수집·기록·조회·만료를 실제 저장 및 HTTP 경계에서 확인하고 추적성에 테스트와 Compose 검증 결과를 남깁니다.
- 결과: 수집 완료 기록, 90일 정리, 관리자 집계를 구현했습니다. 백엔드 전체 테스트·빌드와 문서 정적 검증을 통과했으며 실행 환경 검증 결과는 [추적성](traceability.md#검증-기록)에 남겼습니다.
