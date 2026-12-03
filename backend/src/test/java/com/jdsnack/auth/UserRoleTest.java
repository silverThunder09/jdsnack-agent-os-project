package com.jdsnack.auth;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** TC-06: role 기본값·CHECK 제약·세션 응답 role. */
@SpringBootTest
@AutoConfigureMockMvc
class UserRoleTest {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private MockMvc mockMvc;

    @Test
    void newUsersDefaultToUserRole() {
        UserRecord user = userRepository.saveGoogleUser(profile());

        assertThat(user.role()).isEqualTo(UserRole.USER);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT role FROM app_user WHERE user_id = ?", String.class, user.id())).isEqualTo("USER");
    }

    @Test
    void checkConstraintRejectsUnknownRole() {
        UserRecord user = userRepository.saveGoogleUser(profile());

        assertThatThrownBy(() -> jdbcTemplate.update(
                "UPDATE app_user SET role = 'OWNER' WHERE user_id = ?", user.id()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void sessionResponseReflectsTheCurrentDatabaseRole() throws Exception {
        UserRecord user = userRepository.saveGoogleUser(profile());
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, user.id());
        session.setAttribute(GoogleAuthService.SESSION_PROFILE,
                new AuthenticatedUserResponse(user.id(), "user@example.com", "사용자"));

        mockMvc.perform(get("/api/auth/session").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.user.role").value("USER"));

        jdbcTemplate.update("UPDATE app_user SET role = 'ADMIN' WHERE user_id = ?", user.id());

        mockMvc.perform(get("/api/auth/session").session(session))
                .andExpect(jsonPath("$.data.user.role").value("ADMIN"))
                .andExpect(jsonPath("$.data.user.email").value("user@example.com"));
    }

    private GoogleUserProfile profile() {
        return new GoogleUserProfile("role-subject-" + UUID.randomUUID(), "user@example.com", "사용자");
    }
}
