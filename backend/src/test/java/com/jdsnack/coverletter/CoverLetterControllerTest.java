package com.jdsnack.coverletter;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.match.MatchPreviewService;
import com.jdsnack.sentence.SentencePreviewService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** TC-02·TC-03: 문항별 결과, 로그인·입력 검증 뒤 한도 1회 사용, 한도 초과 시 provider 미호출. */
@SpringBootTest(properties = "jdsnack.diagnosis.mode=fixture")
@AutoConfigureMockMvc
@Transactional
class CoverLetterControllerTest {

    static final String PATH = "/api/analysis/cover-letter";
    static final String RESUME = "- 결제 API 응답 시간을 Redis 캐시로 40% 줄였습니다.\\n"
            + "- 협업 과정에서 디자이너와 주간 리뷰를 운영했습니다.\\n"
            + "Spring Boot 기반 주문 서비스를 설계하고 테스트 자동화를 도입했습니다.";

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    @MockitoSpyBean private FixtureCoverLetterProvider fixtureProvider;
    @MockitoSpyBean private MatchPreviewService matchService;
    @MockitoSpyBean private SentencePreviewService sentenceService;
    private String userId;
    private MockHttpSession session;

    @BeforeEach
    void login() {
        userId = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at) "
                + "VALUES (?, 'google', ?, ?, 'Test User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)", userId, "subject-" + userId, userId + "@example.com");
        session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, userId);
    }

    @Test
    void returnsPerQuestionResultsInInputOrderAndUsesQuotaOnce() throws Exception {
        String body = request(RESUME, """
                {"text":" 협업 경험을 설명해 주세요 ","maxLength":100},
                {"text":"해외 영업 실적","maxLength":300},
                {"text":"캐시 성능 개선","maxLength":5}
                """);

        mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.answers.length()").value(3))
                .andExpect(jsonPath("$.data.answers[0].question").value("협업 경험을 설명해 주세요"))
                .andExpect(jsonPath("$.data.answers[0].maxLength").value(100))
                .andExpect(jsonPath("$.data.answers[0].status").value("READY"))
                .andExpect(jsonPath("$.data.answers[0].experiences[0]").value("협업 과정에서 디자이너와 주간 리뷰를 운영했습니다."))
                .andExpect(jsonPath("$.data.answers[0].outline[0]").value("협업 과정에서 디자이너와 주간 리뷰를 운영했습니다."))
                .andExpect(jsonPath("$.data.answers[0].draft").value("협업 과정에서 디자이너와 주간 리뷰를 운영했습니다."))
                .andExpect(jsonPath("$.data.answers[1].question").value("해외 영업 실적"))
                .andExpect(jsonPath("$.data.answers[1].status").value("INSUFFICIENT_EVIDENCE"))
                .andExpect(jsonPath("$.data.answers[1].experiences.length()").value(0))
                .andExpect(jsonPath("$.data.answers[1].outline.length()").value(0))
                .andExpect(jsonPath("$.data.answers[1].draft").value(""))
                .andExpect(jsonPath("$.data.answers[2].status").value("LIMIT_TOO_SHORT"))
                .andExpect(jsonPath("$.data.answers[2].experiences.length()").value(1))
                .andExpect(jsonPath("$.data.answers[2].draft").value(""));

        assertThat(usedCount()).isEqualTo(1);
        assertThat(count("analysis_history")).isZero();
        assertThat(count("analysis_input_snapshot")).isZero();
    }

    @Test
    void unauthenticatedAndInvalidRequestsDoNotUseQuotaOrCallTheProvider() throws Exception {
        String valid = request(RESUME, "{\"text\":\"협업 경험\",\"maxLength\":100}");
        mockMvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(valid))
                .andExpect(status().isUnauthorized());

        String sixQuestions = String.join(",", java.util.Collections.nCopies(6, "{\"text\":\"질문\",\"maxLength\":100}"));
        String[] invalidQuestions = {
                "",
                sixQuestions,
                "{\"text\":\"   \",\"maxLength\":100}",
                "{\"text\":\"" + "가".repeat(501) + "\",\"maxLength\":100}",
                "{\"text\":\"질문\",\"maxLength\":0}",
                "{\"text\":\"질문\",\"maxLength\":3001}",
                "{\"text\":\"질문\",\"maxLength\":10.5}",
                "{\"text\":\"질문\",\"maxLength\":\"100\"}",
                "{\"text\":\"질문\"}"
        };
        for (String questions : invalidQuestions) {
            mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(request(RESUME, questions)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_COVER_LETTER_INPUT"));
        }
        mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(request("짧은 이력서", "{\"text\":\"질문\",\"maxLength\":100}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_SHORT"));

        assertThat(usedCount()).isZero();
        verifyNoInteractions(fixtureProvider);
    }

    @Test
    void quotaRejectionReturns429MetadataBeforeCallingTheProvider() throws Exception {
        String body = request(RESUME, "{\"text\":\"협업 경험\",\"maxLength\":100}");
        for (int attempt = 0; attempt < 5; attempt++) {
            mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk());
        }

        mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("AI_QUOTA_EXCEEDED"))
                .andExpect(jsonPath("$.error.metadata.quotaType").value("ANALYSIS"))
                .andExpect(jsonPath("$.error.metadata.remaining").value(0))
                .andExpect(jsonPath("$.error.metadata.limit").value(5))
                .andExpect(jsonPath("$.error.metadata.retryAfter").isNumber())
                .andExpect(jsonPath("$.error.metadata.resetAt").isString());

        verify(fixtureProvider, times(5)).select(any(), any());
        assertThat(usedCount()).isEqualTo(5);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1})
    @DisplayName("AC-01 TC-01: 분석과 문항 묶음이 기본 5회를 공유하고 초과 시 AI를 호출하지 않는다")
    void analysisAndCoverLetterShareFiveReservations(int coverLetterRequests) throws Exception {
        String coverLetter = request(RESUME, """
                {"text":"협업 경험","maxLength":100},
                {"text":"캐시 성능 개선","maxLength":100}
                """);
        String analysis = """
                {"resumeText":"%s","jdText":"Spring Boot 기반 주문 결제 REST API를 개발합니다. Redis 캐시와 테스트 자동화 경험이 필요합니다."}
                """.formatted(RESUME);
        if (coverLetterRequests == 1) {
            mockMvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(coverLetter))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.answers.length()").value(2));
        }
        int analysisRequests = 5 - coverLetterRequests;
        for (int attempt = 0; attempt < analysisRequests; attempt++) {
            mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON).content(analysis))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.match.result.matchingScore").isNumber())
                    .andExpect(jsonPath("$.data.sentence.result.edits").isArray());
        }
        for (String path : new String[]{"/api/analysis", PATH}) {
            mockMvc.perform(post(path).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(path.equals(PATH) ? coverLetter : analysis))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.error.code").value("AI_QUOTA_EXCEEDED"))
                    .andExpect(jsonPath("$.error.metadata", aMapWithSize(5)))
                    .andExpect(jsonPath("$.error.metadata.quotaType").value("ANALYSIS"))
                    .andExpect(jsonPath("$.error.metadata.limit").value(5))
                    .andExpect(jsonPath("$.error.metadata.remaining").value(0));
        }
        verify(matchService, times(analysisRequests)).preview(any());
        verify(sentenceService, times(analysisRequests)).preview(any());
        verify(fixtureProvider, times(coverLetterRequests)).select(any(), any());
        assertThat(usedCount()).isEqualTo(5);
    }

    static String request(String resume, String questions) {
        return "{\"resumeText\":\"" + resume + "\",\"questions\":[" + questions + "]}";
    }

    private Integer usedCount() {
        var values = jdbc.queryForList("SELECT used_count FROM ai_usage_quota WHERE user_id = ?", Integer.class, userId);
        return values.isEmpty() ? 0 : values.get(0);
    }

    private int count(String table) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE user_id = ?", Integer.class, userId);
    }
}
