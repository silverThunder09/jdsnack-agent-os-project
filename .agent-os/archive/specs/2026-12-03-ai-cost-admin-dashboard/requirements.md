# AI 비용·호출 로그 관리자 대시보드 (#263)

운영자가 Google AI Studio에 들어가지 않고 서비스 안에서 Gemini 예상 비용과 호출 상태를 확인한다. 이번 Spec은 Phase 1이며, 실제 청구액 연동(Phase 3)과 예산 경고(Phase 2)는 범위 밖이다.

- REQ-01: Gemini `generateContent`를 호출하는 5개 경로(이력서 진단, JD 매칭, 문장 첨삭, 면접 질문, JD 이미지 OCR)는 호출 1건마다 `ai_call_log`에 1행을 남긴다. 성공과 실패(HTTP 오류, timeout, 응답 파싱 실패)를 모두 기록한다.
- REQ-02: 로그 행은 숫자·식별 메타데이터만 담는다. 기능, 모델, prompt version, `promptTokenCount`·`candidatesTokenCount`·`thoughtsTokenCount`·`cachedContentTokenCount`, 소요 ms, 결과(`SUCCESS`/`FAILURE`), 실패 코드, HTTP 상태, 내부 `user_id`(없으면 null), 생성 시각이다. 프롬프트, 이력서, JD, AI 응답 본문, API 키는 어떤 컬럼에도 저장하지 않는다.
- REQ-03: 로그 기록 실패(DB 오류 등)는 경고 로그만 남기고 분석 요청의 성공·실패 결과와 응답을 바꾸지 않는다.
- REQ-04: 예상 비용은 모델별 단가표 설정값(입력·출력 USD per 1M tokens)으로 계산한다. thinking 토큰은 출력 단가로 계산한다. 단가표에 없는 모델은 비용을 null(미계산)로 둔다. 원화 표시는 고정 환율 설정값으로 환산한다.
- REQ-05: `app_user.role`(`USER`/`ADMIN`, 기본 `USER`)을 추가한다. 권한 부여는 운영 DB에서 직접 수행하며 마이그레이션에 특정 사용자를 넣지 않는다. 세션 응답에 role을 포함한다.
- REQ-06: `/api/admin/**`는 백엔드에서 role을 판정한다. 비로그인은 401 `AUTHENTICATION_REQUIRED`, `USER`는 403 `ADMIN_FORBIDDEN`이다.
- REQ-07: 관리자 API는 기간 요약, 일별 집계, 호출 목록(필터·페이지네이션)을 제공한다. 응답에 다른 사용자의 이메일·이름을 넣지 않는다.
- REQ-08: 관리자 화면 `/admin/ai-usage`는 요약 카드, 30일 일별 추이, 기능·모델별 비중, 최근 호출 로그 표를 보여준다. 관리자는 일반 사용자와 같은 세션으로 서비스를 쓰며 헤더에 관리자 메뉴만 추가로 보인다.
- REQ-09: `ai_call_log`는 90일(설정 가능)이 지난 행을 매일 삭제한다.

Controller → Service → Repository/External API 경계를 지키고, 프론트는 `frontend/src/services/`로만 API를 호출한다. 외부 Gemini 실호출 테스트와 Google 결제 API 연동은 범위에서 제외한다.
