package com.jdsnack.interview;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.auth.GoogleAuthService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = "jdsnack.diagnosis.mode=fixture")
@Transactional
class InterviewPreviewFixtureModeControllerTest {

    private static final String RESUME = "Spring Boot 기반 API 개발과 테스트 자동화 경험이 있으며 배포 운영도 다뤘습니다. 장애 대응과 협업 경험을 프로젝트 중심으로 정리했습니다.";

    @Autowired
    private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper mapper;
    private MockHttpSession session;

    @BeforeEach
    void createSession() {
        session = InterviewTestSession.create(jdbc);
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 5})
    void analysisAndSevenFeedbackRequestsHaveIndependentQuotas(int analysisRequests) throws Exception {
        // AC-02 / TC-03: 분석이 소진되어도 면접을 진행할 수 있고 질문 생성과 피드백 7건만 면접에 기록된다.
        String analysis = """
                {"resumeText":"%s","jdText":"Spring Boot 기반 주문 결제 REST API를 개발합니다. Redis 캐시와 테스트 자동화 경험이 필요합니다."}
                """.formatted(RESUME);
        for (int attempt = 0; attempt < analysisRequests; attempt++) {
            mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON).content(analysis))
                    .andExpect(status().isOk());
        }
        if (analysisRequests == 5) {
            mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON).content(analysis))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.error.metadata.quotaType").value("ANALYSIS"));
        }
        mockMvc.perform(post("/api/interview/preview").session(session).contentType(MediaType.APPLICATION_JSON).content(validRequest()))
                .andExpect(status().isOk());
        for (int question = 1; question <= 7; question++) {
            String body = mapper.writeValueAsString(new InterviewFeedbackRequest("질문 " + question, "답변", RESUME, null));
            mockMvc.perform(post("/api/interview/feedback").session(session).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk());
        }
        String userId = (String) session.getAttribute(GoogleAuthService.SESSION_USER_ID);
        assertThat(jdbc.queryForList("SELECT used_count FROM ai_usage_quota WHERE user_id = ? ORDER BY quota_type",
                Integer.class, userId)).containsExactly(analysisRequests, 8);
        if (analysisRequests == 1) {
            jdbc.update("UPDATE ai_usage_quota SET used_count = 30 WHERE user_id = ? AND quota_type = 'INTERVIEW'", userId);
            mockMvc.perform(post("/api/interview/preview").session(session).contentType(MediaType.APPLICATION_JSON).content(validRequest()))
                    .andExpect(status().isTooManyRequests());
            mockMvc.perform(post("/api/analysis").session(session).contentType(MediaType.APPLICATION_JSON).content(analysis))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void validRequestReturnsFixtureInterviewQuestions() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions").isArray())
                .andExpect(jsonPath("$.data.questions[0].question").isString())
                .andExpect(jsonPath("$.data.questions[0].category").value("experience"))
                .andExpect(jsonPath("$.data.questions[0].keypoints").isString())
                .andExpect(jsonPath("$.data.questions[0].evidence").doesNotExist())
                .andExpect(jsonPath("$.data.strategy").isString())
                .andExpect(jsonPath("$.data.summary").isString());
    }

    @Test
    void analysisContextPutsGapBasedQuestionsFirst() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest().replace(
                                "\"jobTitle\"",
                                "\"analysisContext\": {\"gaps\": [\"테스트 자동화 사례가 부족합니다.\"], \"missingKeywords\": [\"Kubernetes\"]}, \"jobTitle\"")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions[0].evidence.type").value("GAP"))
                .andExpect(jsonPath("$.data.questions[0].evidence.text").value("테스트 자동화 사례가 부족합니다."))
                .andExpect(jsonPath("$.data.questions[0].keypoints").isString())
                .andExpect(jsonPath("$.data.questions[1].evidence.type").value("MISSING_KEYWORD"))
                .andExpect(jsonPath("$.data.questions[1].evidence.text").value("Kubernetes"))
                .andExpect(jsonPath("$.data.questions[2].category").value("experience"))
                .andExpect(jsonPath("$.data.questions[2].evidence").doesNotExist());
    }

    @Test
    void emptyAnalysisContextKeepsExistingQuestions() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest().replace(
                                "\"jobTitle\"",
                                "\"analysisContext\": {\"gaps\": [\"  \"], \"missingKeywords\": null}, \"jobTitle\"")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions.length()").value(3))
                .andExpect(jsonPath("$.data.questions[0].category").value("experience"))
                .andExpect(jsonPath("$.data.questions[0].evidence").doesNotExist());
    }

    @Test
    void malformedJsonReturnsInvalidRequest() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeSource\": "))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    }

    @Test
    void unsupportedContentTypeReturnsInvalidRequest() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("resume"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
    }

    @Test
    void shortResumeReturnsValidationError() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "resumeSource": {
                                    "type": "TEXT",
                                    "value": "짧은 이력서"
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_SHORT"));
    }

    @Test
    void emptyResumeReturnsValidationError() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "resumeSource": {
                                    "type": "TEXT",
                                    "value": "   "
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("EMPTY_RESUME"));
    }

    @Test
    void tooLongResumeReturnsValidationError() throws Exception {
        mockMvc.perform(post("/api/interview/preview").session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "resumeSource": {
                                    "type": "TEXT",
                                    "value": "%s"
                                  }
                                }
                                """.formatted("a".repeat(10_001))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("TEXT_TOO_LONG"));
    }

    private String validRequest() {
        return """
                {
                  "resumeSource": {
                    "type": "TEXT",
                    "value": "Spring Boot 기반 API 개발과 테스트 자동화 경험이 있으며 배포 운영도 다뤘습니다. 장애 대응과 협업 경험을 프로젝트 중심으로 정리했습니다."
                  },
                  "jobTitle": "백엔드 개발자",
                  "jdText": "Spring Boot API 개발, MySQL 운영, 테스트 자동화 경험을 요구합니다."
                }
                """;
    }
}
