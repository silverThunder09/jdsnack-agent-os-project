package com.jdsnack.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.BooleanNode;
import com.jdsnack.JdSnackApplication;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.RestClient;

import static org.assertj.core.api.Assertions.assertThat;

class SessionCookieHttpTest {

    /** #673 AC-01~03 / TC-01~03: 내장 HTTP 서버에서 세션 쿠키 발급과 만료를 확인한다. */
    @ParameterizedTest
    @CsvSource({"postgres, true", "default, false"})
    void sessionCookieFollowsTheActiveProfile(String profile, boolean secure) {
        // 운영 프로필의 쿠키 설정은 그대로 로드하고, 저장소만 테스트용 H2로 바꾼다.
        try (var context = new SpringApplicationBuilder(JdSnackApplication.class)
                .profiles(profile)
                .run("--server.address=127.0.0.1",
                        "--server.port=0",
                        "--jdsnack.auth.smoke.enabled=true",
                        "--spring.datasource.driver-class-name=org.h2.Driver",
                        "--spring.datasource.url=jdbc:h2:mem:session-cookie-" + profile,
                        "--spring.datasource.username=sa",
                        "--spring.datasource.password=")) {
            int port = ((ServletWebServerApplicationContext) context).getWebServer().getPort();
            RestClient client = RestClient.create("http://127.0.0.1:" + port);

            var session = client.get().uri("/api/auth/session").retrieve().toEntity(JsonNode.class);
            assertThat(session.getStatusCode()).isEqualTo(HttpStatus.OK);
            assertThat(session.getBody().at("/data/authenticated")).isEqualTo(BooleanNode.FALSE);
            String cookie = session.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
            assertThat(cookie).matches("JSESSIONID=[^;]+;.*");
            assertCookieAttributes(cookie, secure);

            // 운영 프록시가 HTTPS 요청의 Cookie를 백엔드 HTTP 연결로 전달하는 경우도 재현한다.
            String sessionCookie = cookie.split(";", 2)[0];
            var login = client.post().uri("/internal/test-auth/session")
                    .header(HttpHeaders.COOKIE, sessionCookie).retrieve().toBodilessEntity();
            assertThat(login.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
            assertThat(authenticatedState(client, sessionCookie)).isEqualTo(BooleanNode.TRUE);

            var logout = client.post().uri("/api/auth/logout")
                    .header(HttpHeaders.COOKIE, sessionCookie).retrieve().toBodilessEntity();
            assertThat(logout.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
            String expiredCookie = logout.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
            assertThat(expiredCookie).startsWith("JSESSIONID=;").contains("; Max-Age=0");
            assertCookieAttributes(expiredCookie, secure);
            assertThat(authenticatedState(client, sessionCookie)).isEqualTo(BooleanNode.FALSE);
        }
    }

    private static JsonNode authenticatedState(RestClient client, String sessionCookie) {
        JsonNode session = client.get().uri("/api/auth/session")
                .header(HttpHeaders.COOKIE, sessionCookie).retrieve().body(JsonNode.class);
        return session.at("/data/authenticated");
    }

    private static void assertCookieAttributes(String cookie, boolean secure) {
        assertThat(cookie).contains("; Path=/", "; HttpOnly", "; SameSite=Lax");
        if (secure) {
            assertThat(cookie).contains("; Secure");
        } else {
            assertThat(cookie).doesNotContain("; Secure");
        }
    }
}
