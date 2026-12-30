# 인증 API 세션 계약

- `GET /api/auth/session`에서 새 세션을 만들면 `Set-Cookie`에 `JSESSIONID`를 발급합니다. 쿠키 속성은 `Path=/`, `HttpOnly`, `SameSite=Lax`입니다.
- 인증된 `POST /api/auth/logout`은 서버 세션을 무효화하고 `204 No Content`를 반환합니다. `Set-Cookie`의 `JSESSIONID` 값은 비어 있고 `Max-Age=0`이며, 발급 쿠키와 같은 경로와 보안 속성을 갖습니다.
- 운영 `postgres` 프로필에서는 프록시가 백엔드로 HTTP 요청을 전달해도 발급과 만료 쿠키에 `Secure`가 붙습니다. 기본 프로필의 로컬 HTTP에서는 두 쿠키에 `Secure`가 붙지 않습니다.

## #673 수용 기준과 테스트

| 수용 기준 | 검증 시나리오 |
| --- | --- |
| AC-01 운영 세션 쿠키 발급 | TC-01 `postgres` 프로필에서 HTTP로 세션을 조회하고 발급된 쿠키의 `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`를 확인합니다. |
| AC-02 운영 로그아웃 쿠키 만료 | TC-02 같은 프로필에서 로그아웃하고 발급과 같은 쿠키 속성, 빈 값, `Max-Age=0`, 서버 세션 무효화를 확인합니다. |
| AC-03 로컬 HTTP 세션 호환 | TC-03 기본 프로필에서 테스트 로그인 후 쿠키로 인증 상태를 조회하고, 로그아웃 후 비인증 상태와 만료 쿠키를 확인합니다. 발급과 만료 쿠키 모두 `Secure`가 없어야 합니다. |

세 시나리오는 [SessionCookieHttpTest](../../backend/src/test/java/com/jdsnack/auth/SessionCookieHttpTest.java)에서 내장 HTTP 서버를 기동해 검증합니다.

## #702 오늘 남은 분석 횟수

- 로그인한 `GET /api/auth/session` 응답은 `data.remainingAnalysisCount`에 오늘(`Asia/Seoul`) 남은 분석 횟수를 담습니다. 현재 상한에서 `ANALYSIS` 사용 횟수를 뺀 값이고 0보다 작아지지 않습니다. 오늘 사용 기록이 없으면 상한과 같습니다.
- 조회는 횟수를 쓰거나 사용량 행을 만들지 않습니다. 비로그인 응답에는 이 필드가 없습니다.
- 자기소개서 초안과, 분석 뒤 30분이 지난 문장 첨삭도 같은 횟수를 씁니다. 화면은 분석, 문장 첨삭, 자기소개서 초안 요청이 끝날 때마다 세션을 다시 조회합니다.

| 수용 기준 | 검증 시나리오 |
| --- | --- |
| AC-01 조회만으로 횟수가 줄거나 행이 생기지 않는다 | TC-01 세션을 두 번 조회한 뒤 남은 횟수가 상한과 같고 사용량 행이 없는지 확인합니다. |
| AC-02 분석 한 번에 1 줄고 0에서 멈춘다 | TC-02 상한 2회에서 분석을 세 번 요청하며 매번 남은 횟수를 확인합니다. |
| AC-03 서울 자정이 지나면 다시 채워진다 | TC-03 고정한 시계로 자정 직전과 자정의 남은 횟수를 비교합니다. |
| AC-04 비로그인 응답에는 값이 없다 | TC-04 세션 없이 조회해 필드가 없는지 확인합니다. |

TC-01·02·04는 [AnalysisControllerTest](../../backend/src/test/java/com/jdsnack/analysis/AnalysisControllerTest.java), TC-03은 [AiUsageQuotaRepositoryTest](../../backend/src/test/java/com/jdsnack/analysis/AiUsageQuotaRepositoryTest.java)에서 검증합니다.
