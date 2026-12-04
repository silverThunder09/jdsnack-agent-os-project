## 테스트 시나리오

외부 Gemini 실호출 없이 stub `HttpClient` 응답과 H2/PostgreSQL 호환 JDBC로 검증한다.

- TC-01: 5개 provider에 `usageMetadata`가 포함된 성공 응답을 주고 `SUCCESS` 행의 토큰 4종·모델·기능·prompt version·소요 ms를 확인한다.
- TC-02: HTTP 500, timeout, 잘못된 JSON 응답에서 `FAILURE` 행과 실패 코드·HTTP 상태를 확인한다.
- TC-03: 마이그레이션 컬럼 목록에 본문용 컬럼이 없고, 저장된 행에 테스트 입력 문자열과 API 키가 나타나지 않는지 확인한다.
- TC-04: 로그 저장소를 예외를 던지는 fake로 바꿔도 분석 응답과 HTTP 상태가 같은지 확인한다.
- TC-05: 단가표 모델의 비용 계산(입력·출력·thinking·캐시 토큰)과 미등록 모델 null, 원화 환산을 확인한다.
- TC-06: V5 적용 후 기존·신규 사용자 role이 `USER`이고, 허용되지 않은 값은 CHECK 제약으로 거부되며, 세션 응답에 role이 포함되는지 확인한다.
- TC-07: 관리자 API 3종의 비로그인 401, `USER` 403 `ADMIN_FORBIDDEN`, `ADMIN` 200을 확인한다.
- TC-08: KST 자정 경계 데이터로 요약·일별 합계, 기능·결과·기간 필터, 페이지네이션, 최신순, 응답 내 이메일·이름 부재를 확인한다.
- TC-09: 프론트 단위 테스트로 role별 헤더 메뉴 노출, 대시보드 렌더링, 403 안내, 빈 데이터·미계산 비용 표시를 확인하고 E2E로 관리자 화면 진입을 확인한다.
- TC-10: 보관 기간 경계 전후 행을 넣고 정리 작업 후 남는 행을 확인한다.

게이트는 `./gradlew test`, frontend lint/test/build/E2E, Docs Harness, Compose health와 `scripts/smoke-test.sh`다.
