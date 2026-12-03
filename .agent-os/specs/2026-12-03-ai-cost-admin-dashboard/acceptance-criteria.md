## 수용 기준

- AC-01: 5개 Gemini 경로 각각에서 성공 호출은 토큰 4종·모델·기능·prompt version·소요 ms가 채워진 `SUCCESS` 행 1개를 남긴다.
- AC-02: HTTP 오류·timeout·파싱 실패 호출은 토큰이 null일 수 있는 `FAILURE` 행 1개와 실패 코드를 남긴다.
- AC-03: `ai_call_log` 스키마와 저장 값 어디에도 입력·출력 본문이나 API 키가 없다.
- AC-04: 로그 저장소가 예외를 던져도 분석 API 응답은 로그가 없을 때와 같다.
- AC-05: 단가표에 있는 모델은 기대 USD 비용(thinking 포함 출력 단가)이 계산되고, 없는 모델은 비용이 null이다.
- AC-06: 신규·기존 사용자의 role 기본값은 `USER`이고, 세션 응답 `user.role`이 DB 값과 같다.
- AC-07: 비로그인 401, `USER` 403 `ADMIN_FORBIDDEN`, `ADMIN` 200으로 관리자 API 접근이 갈린다.
- AC-08: 요약·일별·목록 API가 Asia/Seoul 날짜 경계로 집계하고, 필터·페이지네이션·최신순 정렬을 지키며, 이메일·이름을 포함하지 않는다.
- AC-09: `ADMIN`은 헤더 메뉴로 `/admin/ai-usage`에 들어가 카드·추이·비중·로그 표를 보고, `USER`는 메뉴가 없고 직접 접근 시 권한 없음 안내를 본다.
- AC-10: 보관 기간이 지난 로그 행은 정리 작업 후 삭제되고, 기간 안의 행은 남는다.

모든 AC는 TC·traceability와 연결하며 backend test, frontend lint/test/build/E2E, Docs Harness, Compose health/smoke 게이트를 통과한다.
