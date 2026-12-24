# 인증 API 세션 쿠키 계약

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
