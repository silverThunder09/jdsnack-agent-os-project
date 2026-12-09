package com.jdsnack.coverletter;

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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** stub 모드는 준비 중 응답을 반환한다. */
@SpringBootTest(properties = "jdsnack.diagnosis.mode=stub")
@AutoConfigureMockMvc
@Transactional
class CoverLetterStubModeControllerTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void stubModeReturnsNotEnabled() throws Exception {
        String userId = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at) "
                + "VALUES (?, 'google', ?, ?, 'Test User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)", userId, "subject-" + userId, userId + "@example.com");
        var session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, userId);

        mockMvc.perform(post(CoverLetterControllerTest.PATH).session(session).contentType(MediaType.APPLICATION_JSON)
                        .content(CoverLetterControllerTest.request(CoverLetterControllerTest.RESUME,
                                "{\"text\":\"협업 경험\",\"maxLength\":100}")))
                .andExpect(status().isNotImplemented())
                .andExpect(jsonPath("$.error.code").value("COVER_LETTER_NOT_ENABLED"));
    }
}
