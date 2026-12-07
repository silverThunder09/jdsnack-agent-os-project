package com.jdsnack.aicost;

import com.jdsnack.auth.GoogleAuthService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** TC-07·TC-08: 관리자 API 인가와 KST 집계·필터·페이지네이션. */
@SpringBootTest
@AutoConfigureMockMvc
class AiUsageAdminControllerTest {

    private static final String[] ENDPOINTS = {
            "/api/admin/ai-usage/summary", "/api/admin/ai-usage/daily", "/api/admin/ai-usage/calls"
    };

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AiCallLogRepository repository;

    private String adminId;
    private String userId;

    @BeforeEach
    void setUp() {
        adminId = insertUser("ADMIN", "admin@example.com", "관리자이름");
        userId = insertUser("USER", "member@example.com", "회원이름");
    }

    @AfterEach
    void cleanUp() {
        jdbcTemplate.update("DELETE FROM ai_call_log");
        jdbcTemplate.update("DELETE FROM app_user WHERE user_id IN (?, ?)", adminId, userId);
    }

    @Test
    void anonymousGets401() throws Exception {
        for (String endpoint : ENDPOINTS) {
            mockMvc.perform(get(endpoint))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        }
    }

    @Test
    void regularUserGets403() throws Exception {
        for (String endpoint : ENDPOINTS) {
            mockMvc.perform(get(endpoint).session(session(userId)))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("ADMIN_FORBIDDEN"))
                    .andExpect(jsonPath("$.error.message").value("관리자 권한이 필요합니다."));
        }
    }

    @Test
    void adminGets200() throws Exception {
        for (String endpoint : ENDPOINTS) {
            mockMvc.perform(get(endpoint).session(session(adminId)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true));
        }
    }

    @Test
    void summaryAndDailyUseSeoulDateBoundaries() throws Exception {
        // 2026-11-30T15:00Z = 2026-12-01 00:00 KST
        insert("2026-11-30T14:59:59Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.100000", userId);
        insert("2026-11-30T15:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.200000", userId);
        insert("2026-12-01T14:59:59Z", AiCallFeature.DIAGNOSIS, AiCallStatus.FAILURE, null, null);
        insert("2026-12-01T15:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.300000", adminId);

        mockMvc.perform(get("/api/admin/ai-usage/summary?from=2026-12-01&to=2026-12-02").session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.callCount").value(3))
                .andExpect(jsonPath("$.data.failureCount").value(1))
                .andExpect(jsonPath("$.data.uncostedCallCount").value(1))
                .andExpect(jsonPath("$.data.periodCostUsd").value(0.5))
                .andExpect(jsonPath("$.data.byFeature[0].feature").value("MATCH"))
                .andExpect(jsonPath("$.data.byFeature[0].callCount").value(2))
                .andExpect(jsonPath("$.data.byModel[0].model").value("gemini-2.5-flash"));

        mockMvc.perform(get("/api/admin/ai-usage/daily?from=2026-11-30&to=2026-12-03").session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(4))
                .andExpect(jsonPath("$.data[0].date").value("2026-11-30"))
                .andExpect(jsonPath("$.data[0].costUsd").value(0.1))
                .andExpect(jsonPath("$.data[1].date").value("2026-12-01"))
                .andExpect(jsonPath("$.data[1].callCount").value(2))
                .andExpect(jsonPath("$.data[1].failureCount").value(1))
                .andExpect(jsonPath("$.data[2].callCount").value(1))
                .andExpect(jsonPath("$.data[3].callCount").value(0));
    }

    @Test
    void callsFilterPaginateNewestFirstWithoutPersonalData() throws Exception {
        insert("2026-12-01T01:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.1", userId);
        insert("2026-12-01T02:00:00Z", AiCallFeature.MATCH, AiCallStatus.FAILURE, null, userId);
        insert("2026-12-01T03:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.1", userId);
        insert("2026-12-01T04:00:00Z", AiCallFeature.SENTENCE, AiCallStatus.SUCCESS, "0.1", userId);

        mockMvc.perform(get("/api/admin/ai-usage/calls?from=2026-12-01&to=2026-12-01&feature=MATCH&size=2&page=0")
                        .session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(3))
                .andExpect(jsonPath("$.data.items.length()").value(2))
                .andExpect(jsonPath("$.data.items[0].createdAt").value("2026-12-01T12:00+09:00"))
                .andExpect(jsonPath("$.data.items[1].status").value("FAILURE"))
                .andExpect(jsonPath("$.data.items[0].userRef").value(AiUsageAdminService.userRef(userId)))
                .andExpect(content().string(not(containsString("member@example.com"))))
                .andExpect(content().string(not(containsString("회원이름"))))
                .andExpect(content().string(not(containsString(userId))));

        mockMvc.perform(get("/api/admin/ai-usage/calls?from=2026-12-01&to=2026-12-01&feature=MATCH&size=2&page=1")
                        .session(session(adminId)))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].createdAt").value("2026-12-01T10:00+09:00"));

        mockMvc.perform(get("/api/admin/ai-usage/calls?from=2026-12-01&to=2026-12-01&status=FAILURE")
                        .session(session(adminId)))
                .andExpect(jsonPath("$.data.totalCount").value(1));
    }

    @Test
    void coverLetterCallsAreSummarizedAndFilterableSeparately() throws Exception {
        insert("2026-12-01T01:00:00Z", AiCallFeature.COVER_LETTER, AiCallStatus.SUCCESS, "0.400000", userId);
        insert("2026-12-01T02:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.100000", userId);

        mockMvc.perform(get("/api/admin/ai-usage/summary?from=2026-12-01&to=2026-12-01").session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.byFeature[0].feature").value("COVER_LETTER"))
                .andExpect(jsonPath("$.data.byFeature[0].callCount").value(1))
                .andExpect(jsonPath("$.data.byFeature[0].costUsd").value(0.4));

        mockMvc.perform(get("/api/admin/ai-usage/calls?from=2026-12-01&to=2026-12-01&feature=COVER_LETTER")
                        .session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(1))
                .andExpect(jsonPath("$.data.items[0].feature").value("COVER_LETTER"));
    }

    @Test
    void invalidQueriesGet400() throws Exception {
        String[] invalid = {
                "/api/admin/ai-usage/summary?from=2026/12/01",
                "/api/admin/ai-usage/summary?from=2026-02-30",
                "/api/admin/ai-usage/daily?from=2026-12-03&to=2026-12-01",
                "/api/admin/ai-usage/daily?from=2026-01-01&to=2026-12-01",
                "/api/admin/ai-usage/calls?feature=UNKNOWN",
                "/api/admin/ai-usage/calls?status=OK",
                "/api/admin/ai-usage/calls?size=101",
                "/api/admin/ai-usage/calls?page=-1",
                "/api/admin/ai-usage/calls?size=abc"
        };
        for (String url : invalid) {
            mockMvc.perform(get(url).session(session(adminId)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ADMIN_QUERY"));
        }
    }

    private MockHttpSession session(String id) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, id);
        return session;
    }

    private String insertUser(String role, String email, String name) {
        String id = UUID.randomUUID().toString();
        jdbcTemplate.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, role, created_at, updated_at)
                VALUES (?, 'google', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, id, "admin-test-" + id, email, name, role);
        return id;
    }

    private void insert(String createdAt, AiCallFeature feature, AiCallStatus status, String cost, String user) {
        repository.insert(new AiCallLog(
                UUID.randomUUID().toString(), user, feature, "gemini-2.5-flash", null,
                new AiCallUsage(100, 20, 30, 0), 1500, status,
                status == AiCallStatus.FAILURE ? "TIMEOUT" : null, status == AiCallStatus.FAILURE ? null : 200,
                cost == null ? null : new BigDecimal(cost), Instant.parse(createdAt)
        ));
    }
}
