# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-15입니다. 검증 결과는 [추적성](traceability.md)에 기록합니다. 구현과 검증에는 [완료 정의](../../../standards/definition-of-done.md)를 적용합니다.

### T1. 에이전트 인입·추천함·가져오기 흐름 구현

- 상태: `completed`
- 의존성은 없습니다. 사용자 지시에 따라 백엔드와 프론트를 한 기능으로 함께 구현합니다.
- 사용자별 연결 키(해시 저장·재발급·해제)와 키 인증 인입 API, 세션 인증 추천함 목록·가져오기·삭제 API를 추가하고, 로그인 전용 추천함 화면(메뉴·주소 가드·키 공개 1회·가져와서 분석하기)을 붙입니다.
- AC-01~AC-11과 TC-01~TC-23을 검증합니다.
- 결과: Flyway `V9__agent_job_inbox.sql`로 `agent_inbox_key`·`agent_job_posting`을 추가하고, `com.jdsnack.agentinbox` 패키지에 Controller→Service→Repository 경계로 인입·추천함·키 API를 구현했습니다. 프론트는 `features/agent-inbox/AgentInboxView`, `hooks/useAgentInbox`, `services/agentInbox`, `types/agentInbox`를 추가하고 `AppShell` 메뉴와 `App`의 `/agent-inbox` 경로·가드를 연결했습니다. 백엔드 전체 테스트(492건·실패 0건), 프론트 lint·빌드·149건 테스트와 AI 준비도 검증이 통과했고, 로컬 Docker가 없어 직접 Compose 검증은 못 했지만 PR CI의 컨테이너 빌드·Compose smoke·PostgreSQL Flyway 검증이 통과했습니다.
