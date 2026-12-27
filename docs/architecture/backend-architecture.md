# 백엔드 아키텍처

## 핵심 요약

백엔드는 [`com.jdsnack`](../../backend/src/main/java/com/jdsnack/) 아래에 기능별로 패키지를 나누고 각 기능 안에서 `Controller -> Service -> Repository/External API` 경계를 지킵니다.

## 기능 패키지와 책임

- [`analysis`](../../backend/src/main/java/com/jdsnack/analysis/)에는 통합 분석의 `AnalysisController`, `AnalysisService`, 요청·응답 record와 사용량 한도 처리가 있습니다.
- [`jd`](../../backend/src/main/java/com/jdsnack/jd/)는 채용공고 수집을, [`auth`](../../backend/src/main/java/com/jdsnack/auth/)는 인증과 세션을 담당합니다. 인증에 필요한 웹 설정도 `auth`에 둡니다.
- [`common`](../../backend/src/main/java/com/jdsnack/common/)에는 공통 응답 형식과 예외 처리를 둡니다.
- Controller는 HTTP 요청을 받고 Service를 호출한 뒤 공통 형식으로 응답합니다. Service는 입력·소유권·업무 규칙을 검증하고 Repository 또는 외부 provider·adapter를 사용합니다. 요청·응답 DTO는 해당 기능의 API 경계에서 사용합니다.

## 하네스 규칙

- Service는 Controller를 의존하지 않습니다.
- DTO는 Controller 또는 퍼사드 경계에서만 사용합니다.
- 외부 AI와 JD URL 수집은 Service/provider 경계에서 검증·파싱합니다.
- Controller는 Service만 의존하고 Entity를 직접 응답하지 않습니다.
- 구조 변경 시 [코딩 표준](../../.agent-os/standards/coding-standards.md)을 함께 갱신합니다.

## Persistence and migrations

- 운영 저장소는 ADR-019에 따라 PostgreSQL이며, 접속 정보는 `postgres` 프로파일 환경변수로 주입합니다.
- H2 테스트와 PostgreSQL 운영은 `backend/src/main/resources/db/migration/`의 같은 Flyway migration을 사용합니다.
- `spring.sql.init`의 매 부팅 초기화는 사용하지 않으며, 적용된 migration은 수정하지 않고 새 버전 파일을 추가합니다.
- 실제 PostgreSQL 연결·최초 migration·재기동 멱등성은 `PostgresMigrationTest`와 PR CI의 PostgreSQL 서비스로 확인합니다.
- JD 수집 서비스는 요청 완료 시 대표 호스트와 결과 메타데이터를 `jd_fetch_log`에 한 번 기록합니다. INSERT 실패는 수집 응답과 분리하고 고정 메시지로 로깅합니다. 일일 정리는 90일보다 오래된 행을 삭제합니다.
- `GET /api/admin/jd-fetch/summary`는 기존 세션과 관리자 인가를 거쳐 같은 테이블에서 지정 기간을 집계합니다. 기간과 응답 필드는 JD 수집 결과 API 계약(#584 Spec의 `api-spec.md`)을 따릅니다.

## Common changes and gotchas

- 새 보호 API는 authentication filter, Controller test, API spec을 함께 갱신합니다.
- 외부 URL 수집은 SSRF 방어와 fixture/mock HTTP test를 유지합니다.
- Gemini/OAuth 비밀값과 provider token은 서버에만 두고 예외 메시지에도 노출하지 않습니다.

## 관련 문서

- API 계약: [분석 API 계약](analysis-api-spec.md)
- 테스트 기준: [테스트 표준](../../.agent-os/standards/testing-standards.md)
- 모듈 진입점: [backend README](../../backend/README.md)
