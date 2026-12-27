package com.jdsnack.interview;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = "jdsnack.diagnosis.mode=ai-local")
@Transactional
class InterviewPreviewAiLocalModeControllerTest {

    private static final String PREVIEW_PATH = "/api/interview/preview";
    private static final String FEEDBACK_PATH = "/api/interview/feedback";
    private static final String RESUME = "Spring Boot 기반 API 개발과 테스트 자동화 경험이 있으며 배포 운영도 다뤘습니다. 장애 대응과 협업 경험을 프로젝트 중심으로 정리했습니다.";

    @Autowired
    private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;
    private MockHttpSession session;

    @MockBean
    private GeminiInterviewPreviewProvider geminiInterviewPreviewProvider;

    @BeforeEach
    void createSession() {
        session = InterviewTestSession.create(jdbc);
    }

    @Test
    void previewAndFeedbackShareThirtyReservationsBeforeCallingGemini() throws Exception {
        // AC-02, AC-04 / TC-03, TC-07
        given(geminiInterviewPreviewProvider.preview(any()))
                .willReturn(new InterviewPreviewResponse(List.of(), "답변 전략", "요약"));
        given(geminiInterviewPreviewProvider.feedback(any()))
                .willReturn(new InterviewFeedbackResponse("잘한 점", "보탤 점", "조심할 점"));
        String feedback = """
                {"question":"경험을 설명해 주세요.","answer":"테스트를 자동화했습니다.","resumeText":"%s"}
                """.formatted(RESUME);
        mockMvc.perform(post(PREVIEW_PATH).contentType(MediaType.APPLICATION_JSON).content(validRequest()))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post(PREVIEW_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeSource\":{\"type\":\"TEXT\",\"value\":\"짧은 입력\"}}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(geminiInterviewPreviewProvider);

        for (int attempt = 0; attempt < 15; attempt++) {
            mockMvc.perform(post(PREVIEW_PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(validRequest()))
                    .andExpect(status().isOk());
            mockMvc.perform(post(FEEDBACK_PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(feedback))
                    .andExpect(status().isOk());
        }
        for (String path : List.of(PREVIEW_PATH, FEEDBACK_PATH)) {
            mockMvc.perform(post(path).session(session).contentType(MediaType.APPLICATION_JSON)
                            .content(path.equals(PREVIEW_PATH) ? validRequest() : feedback))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(jsonPath("$.error.code").value("AI_QUOTA_EXCEEDED"))
                    .andExpect(jsonPath("$.error.metadata", aMapWithSize(5)))
                    .andExpect(jsonPath("$.error.metadata.quotaType").value("INTERVIEW"))
                    .andExpect(jsonPath("$.error.metadata.limit").value(30))
                    .andExpect(jsonPath("$.error.metadata.remaining").value(0))
                    .andExpect(jsonPath("$.error.metadata.resetAt").isString())
                    .andExpect(jsonPath("$.error.metadata.retryAfter").isNumber());
        }
        verify(geminiInterviewPreviewProvider, times(15)).preview(any());
        verify(geminiInterviewPreviewProvider, times(15)).feedback(any());
        assertInterviewUsage(30);
    }

    @Test
    void validRequestReturnsAiInterviewQuestions() throws Exception {
        given(geminiInterviewPreviewProvider.preview(any()))
                .willReturn(new InterviewPreviewResponse(
                        List.of(new InterviewPreviewResponse.Question(
                                "Spring Boot API 설계 경험을 설명해 주세요.",
                                "technical",
                                "설계 이유, 테스트, 운영 결과를 함께 말하세요."
                        )),
                        "기술 의사결정과 검증 과정을 중심으로 답변하세요.",
                        "백엔드 직무 질문을 생성했습니다."
                ));

        mockMvc.perform(post(PREVIEW_PATH).session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.questions[0].category").value("technical"))
                .andExpect(jsonPath("$.data.strategy").value("기술 의사결정과 검증 과정을 중심으로 답변하세요."));
    }

    @Test
    void oversizedJobContextIsRejectedBeforeReservingQuotaOrCallingGemini() throws Exception {
        expectPreviewError("", "가".repeat(10_001), "JD_TEXT_TOO_LONG");
        expectPreviewError("가".repeat(301), "", "INVALID_REQUEST");

        verifyNoInteractions(geminiInterviewPreviewProvider);
        assertThat(jdbc.queryForList("SELECT used_count FROM ai_usage_quota WHERE user_id = ?",
                Integer.class, session.getAttribute(GoogleAuthService.SESSION_USER_ID))).isEmpty();
    }

    @Test
    void jobContextAtTheLimitIsTrimmedAndPassedToGemini() throws Exception {
        given(geminiInterviewPreviewProvider.preview(any()))
                .willReturn(new InterviewPreviewResponse(List.of(), "답변 전략", "요약"));
        String padding = " ".repeat(20_000);
        String jobTitle = "가".repeat(300);
        String jdText = "나".repeat(10_000);

        mockMvc.perform(post(PREVIEW_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(previewRequest(RESUME + padding, jobTitle + padding, jdText + padding)))
                .andExpect(status().isOk());

        verify(geminiInterviewPreviewProvider).preview(new InterviewPreviewRequest(
                new InterviewPreviewRequest.ResumeSource("TEXT", RESUME), jobTitle, jdText));
    }

    private void expectPreviewError(String jobTitle, String jdText, String code) throws Exception {
        mockMvc.perform(post(PREVIEW_PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(previewRequest(RESUME, jobTitle, jdText)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value(code));
    }

    private String previewRequest(String resume, String jobTitle, String jdText) {
        return """
                {"resumeSource":{"type":"TEXT","value":"%s"},"jobTitle":"%s","jdText":"%s"}
                """.formatted(resume, jobTitle, jdText);
    }

    @Test
    void missingGeminiApiKeyReturnsServiceUnavailable() throws Exception {
        given(geminiInterviewPreviewProvider.preview(any()))
                .willThrow(new GeminiApiException(ErrorCode.GEMINI_API_KEY_MISSING));

        mockMvc.perform(post(PREVIEW_PATH).session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error.code").value("GEMINI_API_KEY_MISSING"));
    }

    @Test
    void geminiRequestFailureReturnsBadGateway() throws Exception {
        given(geminiInterviewPreviewProvider.preview(any()))
                .willThrow(new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED));

        mockMvc.perform(post(PREVIEW_PATH).session(session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validRequest()))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error.code").value("GEMINI_API_REQUEST_FAILED"));
        assertInterviewUsage(1);
    }

    private void assertInterviewUsage(int usedCount) {
        assertThat(jdbc.queryForList("SELECT used_count FROM ai_usage_quota WHERE user_id = ? AND quota_type = 'INTERVIEW'",
                Integer.class, session.getAttribute(GoogleAuthService.SESSION_USER_ID))).containsExactly(usedCount);
    }

    private String validRequest() {
        return """
                {
                  "resumeSource": {
                    "type": "TEXT",
                    "value": "%s"
                  },
                  "jobTitle": "백엔드 개발자",
                  "jdText": "Spring Boot API 개발, MySQL 운영, 테스트 자동화 경험을 요구합니다."
                }
                """.formatted(RESUME);
    }
}
