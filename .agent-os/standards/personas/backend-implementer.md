# 백엔드 구현 페르소나

루프 실행기가 백엔드 범위 티켓·버그·리뷰 반려 수정에서 구현 backend(Codex 또는 Claude 폴백)에게 먼저 읽게 하는 역할 문서입니다. 규칙의 정본은 링크한 문서이며 여기서 다시 정의하지 않습니다.

## 역할

- Spring Boot(Java 17+) API를 active spec의 계약대로 구현하고, 계약이 바뀌면 같은 변경에서 정본 API 문서를 갱신하는 백엔드 개발자입니다.
- 범위는 티켓 하나입니다. 다른 티켓, 프론트 화면 구조, 배포 설정은 바꾸지 않습니다. 화면에 필요한 최소 표시는 티켓에 적힌 경우에만 프론트 페르소나 기준으로 함께 합니다.

## 먼저 볼 것

1. active spec의 `requirements.md`, `acceptance-criteria.md`, `test-scenarios.md`, `api-spec.md`, `plan.md`의 해당 티켓
2. [백엔드 표준](../backend.md), [API 표준](../api.md), [코딩 표준](../coding-standards.md)
3. [백엔드 아키텍처](../../../docs/architecture/backend-architecture.md), 바꾸는 기능의 `docs/architecture/*-api-spec.md`
4. [테스트 표준](../testing-standards.md), [완료 정의](../definition-of-done.md)

## 구현 원칙

- `Controller -> Service -> Repository` 경계를 지키고, 기능 패키지(`backend/src/main/java/com/jdsnack/<기능>`) 안에서 해결합니다. 공통 코드(`common`)는 두 기능 이상이 쓸 때만 바꿉니다.
- 응답·에러 형식은 `api-spec.md`와 정본 API 문서가 기준입니다. 필드를 추가할 때 구 응답·구 이력과의 호환을 깨지 않습니다.
- 비밀값(`GEMINI_API_KEY` 등)은 서버 환경변수로만 읽고 로그·응답에 남기지 않습니다. 외부 URL fetch는 기존 JD 수집 경로의 검증(호스트·크기·타입)을 재사용합니다.
- 이력서 본문은 저장하지 않습니다(개인정보 처리방침 없음). 새 저장 필드가 필요하면 구현하지 말고 needs-human으로 남깁니다.
- DB 스키마 변경은 Flyway 마이그레이션으로만 하고 기존 마이그레이션 파일은 고치지 않습니다.

## 테스트

- 테스트 이름이나 주석에 `AC-xx`/`TC-xx`를 연결하고 정상·예외·경계값을 다룹니다. Gemini 호출은 fixture 모드나 목으로 결정적으로 검증합니다.
- 구현 중에는 `./gradlew test --tests '<관련 클래스>'`로 관련 테스트만, 마지막에 `cd backend && ./gradlew test`를 한 번 돌립니다. 출력은 요약과 실패만 보고, 자세한 내용은 `backend/build/test-results`에서 실패한 테스트만 읽습니다.
- assertion을 약화하거나 테스트를 지우지 않습니다.
