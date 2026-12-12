package com.jdsnack.interview;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.auth.GoogleAuthService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** AC-09·13, TC-09·13: 답변 제한, 로그인·일일 한도와 내용 미저장. */
@SpringBootTest(properties = {"jdsnack.ai.usage.legacy-feedback-daily-limit=1", "jdsnack.diagnosis.mode=fixture"})
@AutoConfigureMockMvc
@Transactional
class InterviewFeedbackControllerTest {

    private static final String PATH = "/api/interview/feedback";
    private static final String RESUME = "Spring Boot 기반 결제 API를 설계하고 배포 과정에 테스트 자동화를 도입해 팀의 회귀 확인 시간을 줄였습니다.";

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper mapper;

    @Test
    void validatesBeforeConsumingQuotaAndReturnsFeedbackForExactlyOneThousandCharacters() throws Exception {
        String userId = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at) "
                + "VALUES (?, 'google', ?, ?, 'Test User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                userId, "subject-" + userId, userId + "@example.com");
        var session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, userId);

        mvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(body("답변")))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        for (String invalid : new String[]{" ", "가".repeat(1_001)}) {
            mvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body(invalid)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_FEEDBACK_INPUT"));
        }

        mvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body("가".repeat(1_000))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.good").isNotEmpty())
                .andExpect(jsonPath("$.data.add").isNotEmpty())
                .andExpect(jsonPath("$.data.caution").isNotEmpty())
                .andExpect(jsonPath("$.data.answer").doesNotExist())
                .andExpect(jsonPath("$.data.resumeText").doesNotExist());
        mvc.perform(post(PATH).session(session).contentType(MediaType.APPLICATION_JSON).content(body("다시 답변")))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error.code").value("AI_QUOTA_EXCEEDED"))
                .andExpect(jsonPath("$.error.metadata.remaining").value(0));

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM analysis_history WHERE user_id = ?", Integer.class, userId)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM ai_call_log WHERE user_id = ?", Integer.class, userId)).isZero();
    }

    private String body(String answer) throws Exception {
        return mapper.writeValueAsString(new InterviewFeedbackRequest("테스트 자동화 경험을 설명해 주세요.", answer, RESUME, "API 개발"));
    }
}
