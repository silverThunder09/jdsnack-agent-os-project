# 분석 기록 메뉴와 API 제거

마지막 수정일은 2026-12-20입니다. [GitHub Issue #583](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/583)에서 승격합니다.

[ADR-023](../../../adr/adr-023-no-server-resume-storage.md) 적용 이후 새 분석의 원문과 상세 결과는 서버에 저장하지 않습니다. 따라서 새 분석을 수행해도 기록 목록에 추가되지 않아 사용자에게 사용 가능한 기능처럼 보이는 빈 메뉴와 조회·삭제 코드가 남았습니다.

## REQ-01 분석 기록 화면 제거

로그인한 일반 사용자와 관리자의 데스크톱·모바일 메뉴에서 `분석 기록`을 제거합니다. 해당 화면, 상태 훅, 조회·삭제 호출, 기록 전용 타입·내보내기 처리 및 스타일을 정리합니다. [UI 계약](ui-spec.md)을 따릅니다.

## REQ-02 현재 사용자 흐름 유지

새 분석, 현재 분석 결과 확인·내보내기, 문장 첨삭, 모의 면접 및 기존 추천함·관리자 접근을 유지합니다. 현재 결과를 화면 메모리에서 사용하는 동작과 로그인·로그아웃, 사용량 제한 및 원문 무저장 동작을 보존합니다.

## REQ-03 분석 기록 API 폐기

기록 목록·상세 조회 및 삭제와 이미 폐기된 생성·파일·재시도·피드백 API를 제거합니다. 인증된 요청은 기존 미등록 API 오류 계약에 따라 404를 반환합니다. 기록 전용 Controller, Service, Repository, 응답·저장 모델과 사용되지 않는 연관 코드·테스트를 정리합니다. [API 계약](api-spec.md)을 따릅니다.

## REQ-04 변경 경계 및 회귀 검증

기존 DB 테이블·데이터·Flyway migration은 유지하며 테이블 삭제·데이터 파기는 별도 작업으로 둡니다. `backend/src/main/java/com/jdsnack/jd/`, `backend/src/main/java/com/jdsnack/aicost/`, `backend/src/main/resources/db/migration/`에 변경을 두지 않습니다. 실제 변경 경로와 백엔드·프론트 테스트, lint, build, Compose smoke 및 Playwright 검증 결과를 추적성에 기록합니다.
