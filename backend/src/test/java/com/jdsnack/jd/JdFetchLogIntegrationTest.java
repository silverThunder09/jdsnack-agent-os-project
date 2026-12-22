package com.jdsnack.jd;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class JdFetchLogIntegrationTest {
    private static final String USER = "private-user-marker";
    private static final String URL = "https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123&secret=private-query#private-fragment";
    private static final String TEXT = "주요업무 Java Spring Boot 기반 API를 개발하고 운영합니다. 자격요건 테스트 자동화와 장애 대응 경험이 필요합니다. private-body";
    private static final String HTML = "<section class=\"job-description\"><p>" + TEXT + "</p></section>";
    private static final String IMAGE_HTML = """
            <div class="user_content"><img src="/images/private-path.png" width="1200" height="2400"></div>
            """;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private HttpClient http;
    @Autowired private JdImageOcr ocr;
    @Autowired private AiUsageQuotaService quota;
    @MockitoSpyBean private JdFetchLogRepository repository;

    @BeforeEach
    void resetFixtures() {
        reset(http, ocr, quota);
        jdbc.update("DELETE FROM jd_fetch_log");
    }

    @Test
    void tc01RecordsOnlyFinalResultForRedirectOcrAndFailures() throws Exception {
        when(ocr.isAvailable()).thenReturn(true);
        when(ocr.extractText(any(), any())).thenReturn(TEXT);
        stubHttp(request -> {
            if (request.uri().getHost().equals("saram.in")) {
                return response(request, 302, "", Map.of("Location", List.of("https://r.saramin.co.kr/r=123")));
            }
            if (request.uri().getHost().equals("r.saramin.co.kr")) {
                return response(request, 302, "", Map.of("Location", List.of(URL)));
            }
            return switch (request.uri().getPath()) {
                case "/zf_user/jobs/view" -> html(request, HTML);
                case "/images/private-path.png" -> response(request, 200, "image",
                        Map.of("Content-Type", List.of("image/png")));
                case "/Recruit/GI_Read/123" -> html(request, "");
                case "/zf_user/jobs/relay/view" -> html(request,
                        "rec_idx=123".equals(request.uri().getRawQuery()) ? HTML : IMAGE_HTML);
                case "/zf_user/jobs/relay/view-ajax", "/zf_user/jobs/relay/view-detail" -> html(request, "");
                default -> throw new IOException("private-upstream-exception");
            };
        });
        Instant before = Instant.now().minusMillis(1);
        mvc.perform(fetch("https://saram.in/s/private-link")).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fetchMode").value("static-html"));
        mvc.perform(fetch("https://M.SARAMIN.CO.KR/job-search/view?rec_idx=456")).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fetchMode").value("image-ocr"));
        mvc.perform(fetch("https://m.jobkorea.co.kr/Recruit/GI_Read/123")).andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("JD_FETCH_UNSUPPORTED_SOURCE"));
        mvc.perform(fetch("https://www.wanted.co.kr/wd/123")).andExpect(status().isBadGateway());
        mvc.perform(fetch("https://www.wanted.co.kr/private-path")).andExpect(status().isBadRequest());
        mvc.perform(fetch("https://example.com/private-path")).andExpect(status().isUnprocessableEntity());
        mvc.perform(fetch("private-input")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/jd/fetch").contentType(MediaType.APPLICATION_JSON)
                .content("{\"jdUrl\":\"" + URL + "\"}")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/jd/fetch").sessionAttr(GoogleAuthService.SESSION_USER_ID, USER)
                .contentType(MediaType.APPLICATION_JSON).content("{")).andExpect(status().isBadRequest());

        assertThat(jdbc.query("""
                SELECT * FROM jd_fetch_log ORDER BY id
                """, (row, index) -> {
            assertThat(row.getLong("duration_ms")).isNotNegative();
            assertThat(row.getObject("completed_at", OffsetDateTime.class).toInstant())
                    .isBetween(before, Instant.now().plusMillis(1));
            return new Outcome(row.getString("site_host"), row.getBoolean("success"),
                    row.getString("failure_code"), row.getString("fetch_mode"));
        })).containsExactly(
                new Outcome("saramin.co.kr", true, null, "static-html"),
                new Outcome("saramin.co.kr", true, null, "image-ocr"),
                new Outcome("jobkorea.co.kr", false, "JD_FETCH_UNSUPPORTED_SOURCE", "static-html"),
                new Outcome("wanted.co.kr", false, "JD_FETCH_FAILED", "static-html"),
                new Outcome("wanted.co.kr", false, "INVALID_JD_URL", null),
                new Outcome(null, false, "JD_FETCH_UNSUPPORTED_SOURCE", null),
                new Outcome(null, false, "INVALID_JD_URL", null));
        assertThat(jdbc.queryForMap("SELECT * FROM jd_fetch_log ORDER BY id LIMIT 1").keySet())
                .extracting(name -> name.toLowerCase(Locale.ROOT))
                .containsExactlyInAnyOrder("id", "site_host", "success", "failure_code", "fetch_mode",
                        "duration_ms", "completed_at");
        verify(quota).reserveJdOcr(USER);
        verify(repository, times(7)).insert(any());
    }

    @Test
    void tc02InsertFailurePreservesSuccessAndOcrQuotaError() throws Exception {
        when(ocr.isAvailable()).thenReturn(true);
        doThrow(new ApiException(ErrorCode.AI_QUOTA_EXCEEDED, Map.of("remaining", 0, "quotaType", "JD_OCR")))
                .when(quota).reserveJdOcr(USER);
        stubHttp(request -> switch (request.uri().getPath()) {
            case "/zf_user/jobs/view" -> html(request, HTML);
            case "/images/private-path.png" -> response(request, 200, "image",
                    Map.of("Content-Type", List.of("image/png")));
            default -> html(request, IMAGE_HTML);
        });
        String imageUrl = "https://m.saramin.co.kr/job-search/view?rec_idx=123";
        MvcResult success = mvc.perform(fetch(URL)).andExpect(status().isOk()).andReturn();
        MvcResult failure = mvc.perform(fetch(imageUrl)).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("AI_QUOTA_EXCEEDED"))
                .andExpect(jsonPath("$.error.metadata.quotaType").value("JD_OCR")).andReturn();
        assertThat(jdbc.queryForObject("SELECT fetch_mode FROM jd_fetch_log WHERE NOT success", String.class))
                .isEqualTo("image-ocr");

        doThrow(new DataAccessResourceFailureException("private-storage-exception " + URL))
                .when(repository).insert(any());
        Logger logger = (Logger) LoggerFactory.getLogger(JdFetchLogRecorder.class);
        var logs = new ListAppender<ILoggingEvent>();
        logs.start();
        logger.addAppender(logs);
        try {
            assertSameResponse(success, mvc.perform(fetch(URL)).andReturn());
            assertSameResponse(failure, mvc.perform(fetch(imageUrl)).andReturn());
        } finally {
            logger.detachAppender(logs);
            logs.stop();
        }
        assertThat(logs.list).hasSize(2).allSatisfy(event -> {
            assertThat(event.getFormattedMessage()).isEqualTo("JD fetch outcome could not be recorded");
            assertThat(event.getThrowableProxy()).isNull();
        });
        verify(repository, times(4)).insert(any());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM jd_fetch_log", Long.class)).isEqualTo(2);
    }

    @Test
    void tc01UnexpectedCollectionFailureRecordsInternalError() throws Exception {
        stubHttp(request -> { throw new IllegalStateException("private-upstream-exception"); });
        mvc.perform(fetch(URL)).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
        assertThat(jdbc.queryForObject("SELECT failure_code FROM jd_fetch_log", String.class))
                .isEqualTo("INTERNAL_ERROR");
        verify(repository).insert(any());
    }

    private MockHttpServletRequestBuilder fetch(String url) throws Exception {
        return post("/api/jd/fetch").sessionAttr(GoogleAuthService.SESSION_USER_ID, USER)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(new JdFetchRequest(url)));
    }

    private void assertSameResponse(MvcResult expected, MvcResult actual) throws IOException {
        assertThat(actual.getResponse().getStatus()).isEqualTo(expected.getResponse().getStatus());
        var actualBody = json.readTree(actual.getResponse().getContentAsByteArray());
        var expectedBody = json.readTree(expected.getResponse().getContentAsByteArray());
        assertThat(actualBody.get("data")).isEqualTo(expectedBody.get("data"));
        assertThat(actualBody.get("error")).isEqualTo(expectedBody.get("error"));
    }

    private void stubHttp(HttpFixture fixture) throws Exception {
        when(http.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenAnswer(call -> fixture.respond(call.getArgument(0)));
    }

    private HttpResponse<InputStream> html(HttpRequest request, String body) {
        return response(request, 200, body, Map.of("Content-Type", List.of("text/html")));
    }

    private HttpResponse<InputStream> response(HttpRequest request, int status, String body,
                                               Map<String, List<String>> headers) {
        HttpResponse<InputStream> response = mock(HttpResponse.class);
        when(response.uri()).thenReturn(request.uri());
        when(response.statusCode()).thenReturn(status);
        when(response.headers()).thenReturn(HttpHeaders.of(headers, (name, value) -> true));
        when(response.body()).thenReturn(new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
        return response;
    }

    private interface HttpFixture {
        HttpResponse<InputStream> respond(HttpRequest request) throws IOException;
    }

    private record Outcome(String siteHost, boolean success, String failureCode, String fetchMode) {}

    @TestConfiguration
    static class Fixtures {
        @Bean @Primary HttpClient fixtureHttp() {
            return mock(HttpClient.class);
        }

        @Bean @Primary JdImageOcr fixtureOcr() {
            return mock(JdImageOcr.class);
        }

        @Bean @Primary AiUsageQuotaService fixtureQuota() {
            return mock(AiUsageQuotaService.class);
        }

        @Bean @Primary JdFetchService fixtureService(HttpClient http, JdHtmlExtractor extractor,
                JdImageOcr ocr, AiUsageQuotaService quota, JdFetchLogRecorder recorder) {
            return new JdFetchService(http, http, extractor, ocr, quota, recorder);
        }
    }
}
