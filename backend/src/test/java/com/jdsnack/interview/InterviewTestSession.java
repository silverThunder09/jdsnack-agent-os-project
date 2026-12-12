package com.jdsnack.interview;

import com.jdsnack.auth.GoogleAuthService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;

import java.util.UUID;

final class InterviewTestSession {

    private InterviewTestSession() {
    }

    static MockHttpSession create(JdbcTemplate jdbc) {
        String userId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at)
                VALUES (?, 'google', ?, ?, 'Test User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, userId, "subject-" + userId, userId + "@example.com");
        var session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, userId);
        return session;
    }
}
