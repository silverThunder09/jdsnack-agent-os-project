package com.jdsnack.jd;

import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.util.UUID;

import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.greaterThan;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class JdFetchControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private JdFetchService jdFetchService;

    @Autowired
    private AiUsageQuotaService quotaService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void validRequestReturnsFetchedJdContent() throws Exception {
        // AC-05 / TC-05: 기존 필드와 네 개수를 같은 응답에 담는다.
        given(jdFetchService.fetch(eq("jd-test-user"), any()))
                .willReturn(new JdFetchResponse(
                        "Spring Boot 기반 REST API 개발과 운영 경험이 필요합니다. 테스트 자동화와 배포 경험이 있으면 좋습니다.",
                        "https://example.com/jobs/backend",
                        "Backend Engineer",
                        "static-html",
                        "saramin",
                        new JdFetchResponse.SectionCounts(2, 0, 1, 3)
                ));

        mockMvc.perform(post("/api/jd/fetch")
                        .sessionAttr(GoogleAuthService.SESSION_USER_ID, "jd-test-user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "jdUrl": "https://example.com/jobs/backend"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.jdText").isString())
                .andExpect(jsonPath("$.data.sourceUrl").value("https://example.com/jobs/backend"))
                .andExpect(jsonPath("$.data.title").value("Backend Engineer"))
                .andExpect(jsonPath("$.data.fetchMode").value("static-html"))
                .andExpect(jsonPath("$.data.sourceSite").value("saramin"))
                .andExpect(jsonPath("$.data.sectionCounts.responsibilities").value(2))
                .andExpect(jsonPath("$.data.sectionCounts.requirements").value(0))
                .andExpect(jsonPath("$.data.sectionCounts.preferred").value(1))
                .andExpect(jsonPath("$.data.sectionCounts.techStack").value(3));
    }

    @Test
    void imageOcrResponseKeepsExistingContract() throws Exception {
        given(jdFetchService.fetch(eq("jd-test-user"), any()))
                .willReturn(new JdFetchResponse(
                        "이미지에서 추출한 백엔드 개발자 채용 공고 본문입니다. Java와 Spring Boot 운영 경험이 필요합니다.",
                        "https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123",
                        "백엔드 개발자 채용",
                        "image-ocr",
                        "saramin"
                ));

        mockMvc.perform(post("/api/jd/fetch")
                        .sessionAttr(GoogleAuthService.SESSION_USER_ID, "jd-test-user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "jdUrl": "https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.jdText").isString())
                .andExpect(jsonPath("$.data.fetchMode").value("image-ocr"))
                .andExpect(jsonPath("$.data.sourceSite").value("saramin"));
    }

    @Test
    void invalidUrlReturnsBadRequest() throws Exception {
        given(jdFetchService.fetch(eq("jd-test-user"), any()))
                .willThrow(new ApiException(ErrorCode.INVALID_JD_URL));

        mockMvc.perform(post("/api/jd/fetch")
                        .sessionAttr(GoogleAuthService.SESSION_USER_ID, "jd-test-user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "jdUrl": "not-a-url"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_JD_URL"));
    }

    @Test
    void ocrQuotaExceededReturnsShared429Metadata() throws Exception {
        // AC-03 / AC-04 / TC-05 / TC-07: 기본 10회와 공통 429 응답을 확인한다.
        String userId = UUID.randomUUID().toString();
        jdbcTemplate.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at)
                VALUES (?, 'google', ?, ?, 'OCR quota test', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, userId, userId, userId + "@example.com");
        try {
            for (int i = 0; i < 10; i++) {
                quotaService.reserveJdOcr(userId);
            }
            given(jdFetchService.fetch(eq(userId), any())).willAnswer(call -> {
                quotaService.reserveJdOcr(userId);
                throw new AssertionError("Expected OCR quota to reject the request");
            });

            mockMvc.perform(post("/api/jd/fetch")
                            .sessionAttr(GoogleAuthService.SESSION_USER_ID, userId)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"jdUrl":"https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123"}
                                    """))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.data").isEmpty())
                    .andExpect(jsonPath("$.error.code").value("AI_QUOTA_EXCEEDED"))
                    .andExpect(jsonPath("$.error.metadata.quotaType").value("JD_OCR"))
                    .andExpect(jsonPath("$.error.metadata.limit").value(10))
                    .andExpect(jsonPath("$.error.metadata.remaining").value(0))
                    .andExpect(jsonPath("$.error.metadata.resetAt")
                            .value(endsWith("T00:00+09:00")))
                    .andExpect(jsonPath("$.error.metadata.retryAfter").value(greaterThan(0)));
        } finally {
            jdbcTemplate.update("DELETE FROM app_user WHERE user_id = ?", userId);
        }
    }

    @Test
    void unauthenticatedJdFetchCannotReachQuotaOrProvider() throws Exception {
        // AC-04 / TC-07: 인증 없이 공고 수집을 시작할 수 없다.
        mockMvc.perform(post("/api/jd/fetch")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"jdUrl":"https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123"}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        verifyNoInteractions(jdFetchService);
    }

    @Test
    void emptyContentReturnsUnprocessableEntity() throws Exception {
        given(jdFetchService.fetch(eq("jd-test-user"), any()))
                .willThrow(new ApiException(ErrorCode.JD_FETCH_EMPTY_CONTENT));

        mockMvc.perform(post("/api/jd/fetch")
                        .sessionAttr(GoogleAuthService.SESSION_USER_ID, "jd-test-user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "jdUrl": "https://example.com/jobs/backend"
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("JD_FETCH_EMPTY_CONTENT"));
    }

    @Test
    void unsupportedSourceReturnsUnprocessableEntity() throws Exception {
        given(jdFetchService.fetch(eq("jd-test-user"), any()))
                .willThrow(new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE));

        mockMvc.perform(post("/api/jd/fetch")
                        .sessionAttr(GoogleAuthService.SESSION_USER_ID, "jd-test-user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "jdUrl": "https://example.com/jobs/backend"
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error.code").value("JD_FETCH_UNSUPPORTED_SOURCE"));
    }

    @Test
    void fetchFailureReturnsBadGateway() throws Exception {
        given(jdFetchService.fetch(eq("jd-test-user"), any()))
                .willThrow(new ApiException(ErrorCode.JD_FETCH_FAILED));

        mockMvc.perform(post("/api/jd/fetch")
                        .sessionAttr(GoogleAuthService.SESSION_USER_ID, "jd-test-user")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "jdUrl": "https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123456"
                                }
                                """))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error.code").value("JD_FETCH_FAILED"));
    }
}
