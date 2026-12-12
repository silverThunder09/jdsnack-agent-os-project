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
import java.time.LocalDate;
import java.util.UUID;

import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** TC-12·TC-14: 관리자 API 인가와 KST 집계·사용자 검색·필터·페이지네이션. */
@SpringBootTest
@AutoConfigureMockMvc
class AiUsageAdminControllerTest {

    private static final String[] ENDPOINTS = {
            "/api/admin/ai-usage/summary", "/api/admin/ai-usage/daily", "/api/admin/ai-usage/calls",
            "/api/admin/ai-usage/users"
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
        mockMvc.perform(get("/api/admin/ai-usage/users/{ref}", AiUsageAdminService.userRef(userId)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void regularUserGets403() throws Exception {
        for (String endpoint : ENDPOINTS) {
            mockMvc.perform(get(endpoint).session(session(userId)))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("ADMIN_FORBIDDEN"))
                    .andExpect(jsonPath("$.error.message").value("관리자 권한이 필요합니다."));
        }
        mockMvc.perform(get("/api/admin/ai-usage/users/{ref}", AiUsageAdminService.userRef(userId)).session(session(userId)))
                .andExpect(status().isForbidden());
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
                .andExpect(jsonPath("$.data.userCount").value(2))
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
                "/api/admin/ai-usage/calls?size=abc",
                "/api/admin/ai-usage/users?q=",
                "/api/admin/ai-usage/users?q=AB",
                "/api/admin/ai-usage/users?q=abcdeffff",
                "/api/admin/ai-usage/users?size=51",
                "/api/admin/ai-usage/users?page=-1",
                "/api/admin/ai-usage/users/xyz",
                "/api/admin/ai-usage/calls?userRef=1234",
                "/api/admin/ai-usage/calls?userRef="
        };
        for (String url : invalid) {
            mockMvc.perform(get(url).session(session(adminId)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_ADMIN_QUERY"));
        }
    }

    @Test
    void userListSortsAndPaginatesWithinPeriodAndSearchFindsInactiveAccounts() throws Exception {
        String userRef = AiUsageAdminService.userRef(userId);
        String adminRef = AiUsageAdminService.userRef(adminId);
        LocalDate today = LocalDate.now(AiUsageAdminService.SERVICE_ZONE);
        insertQuota(userId, today, 4, 9);
        insertQuota(userId, today, 6, 20, "LEGACY_INTERVIEW_FEEDBACK");
        insert("2026-12-01T01:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.1", userId);
        insert("2026-12-01T02:00:00Z", AiCallFeature.MATCH, AiCallStatus.FAILURE, null, userId);
        insert("2026-12-01T03:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.3", adminId);
        insert("2026-12-02T03:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.4", adminId);

        mockMvc.perform(get("/api/admin/ai-usage/users?from=2026-12-01&to=2026-12-01&size=1").session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(2))
                .andExpect(jsonPath("$.data.items[0].userRef").value(userRef))
                .andExpect(jsonPath("$.data.items[0].todayUsedCount").value(4))
                .andExpect(jsonPath("$.data.items[0].dailyLimit").value(5))
                .andExpect(jsonPath("$.data.items[0].callCount").value(2))
                .andExpect(jsonPath("$.data.items[0].failureCount").value(1))
                .andExpect(jsonPath("$.data.items[0].costUsd").value(0.1))
                .andExpect(jsonPath("$.data.items[0].lastCalledAt").value("2026-12-01T11:00+09:00"))
                .andExpect(content().string(not(containsString(userId))))
                .andExpect(content().string(not(containsString("member@example.com"))))
                .andExpect(content().string(not(containsString("회원이름"))));

        mockMvc.perform(get("/api/admin/ai-usage/users?from=2026-12-01&to=2026-12-02&size=1&page=1").session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].userRef").value(userRef));

        mockMvc.perform(get("/api/admin/ai-usage/users?from=2026-12-01&to=2026-12-01&size=1&page=1").session(session(adminId)))
                .andExpect(jsonPath("$.data.items[0].userRef").value(adminRef))
                .andExpect(jsonPath("$.data.items[0].role").value("ADMIN"));

        mockMvc.perform(get("/api/admin/ai-usage/users?from=2026-12-03&to=2026-12-03")
                        .param("q", userRef.substring(0, 7)).session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.size").value(20))
                .andExpect(jsonPath("$.data.items[0].userRef").value(userRef))
                .andExpect(jsonPath("$.data.items[0].callCount").value(0))
                .andExpect(jsonPath("$.data.items[0].lastCalledAt").isEmpty());
    }

    @Test
    void detailFillsSevenKstDaysAndUsesOnlyTheSelectedUsersCalls() throws Exception {
        String ref = AiUsageAdminService.userRef(userId);
        LocalDate today = LocalDate.now(AiUsageAdminService.SERVICE_ZONE);
        Instant first = today.minusDays(6).atStartOfDay(AiUsageAdminService.SERVICE_ZONE).toInstant();
        insertQuota(userId, today.minusDays(6), 3, 9);
        insertQuota(userId, today.minusDays(7), 5, 9);
        insertQuota(userId, today, 6, 20, "LEGACY_INTERVIEW_FEEDBACK");
        insertQuota(userId, today.minusDays(6), 4, 20, "LEGACY_INTERVIEW_FEEDBACK");
        insert(first.toString(), AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.1", userId);
        insert(first.minusSeconds(1).toString(), AiCallFeature.SENTENCE, AiCallStatus.SUCCESS, "0.4", userId);
        insert(first.plusSeconds(1).toString(), AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.2", adminId);

        mockMvc.perform(get("/api/admin/ai-usage/users/{ref}", ref).session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.userRef").value(ref))
                .andExpect(jsonPath("$.data.joinedAt").isString())
                .andExpect(jsonPath("$.data.todayUsedCount").value(0))
                .andExpect(jsonPath("$.data.dailyLimit").value(5))
                .andExpect(jsonPath("$.data.lastSevenDays.length()").value(7))
                .andExpect(jsonPath("$.data.lastSevenDays[0].date").value(today.minusDays(6).toString()))
                .andExpect(jsonPath("$.data.lastSevenDays[0].analysisCount").value(3))
                .andExpect(jsonPath("$.data.lastSevenDays[6].date").value(today.toString()))
                .andExpect(jsonPath("$.data.lastSevenDays[6].analysisCount").value(0))
                .andExpect(jsonPath("$.data.byFeature.length()").value(1))
                .andExpect(jsonPath("$.data.byFeature[0].feature").value("MATCH"))
                .andExpect(jsonPath("$.data.byFeature[0].callCount").value(1))
                .andExpect(jsonPath("$.data.byFeature[0].costUsd").value(0.1))
                .andExpect(content().string(not(containsString(userId))))
                .andExpect(content().string(not(containsString("providerSubject"))))
                .andExpect(content().string(not(containsString("member@example.com"))));
    }

    @Test
    void callsCombineUserStatusAndFeatureBeforePagination() throws Exception {
        insert("2026-12-01T01:00:00Z", AiCallFeature.MATCH, AiCallStatus.FAILURE, null, userId);
        insert("2026-12-01T02:00:00Z", AiCallFeature.MATCH, AiCallStatus.FAILURE, null, userId);
        insert("2026-12-01T03:00:00Z", AiCallFeature.MATCH, AiCallStatus.FAILURE, null, adminId);
        insert("2026-12-01T04:00:00Z", AiCallFeature.MATCH, AiCallStatus.SUCCESS, "0.1", userId);
        insert("2026-12-01T05:00:00Z", AiCallFeature.SENTENCE, AiCallStatus.FAILURE, null, userId);

        String ref = AiUsageAdminService.userRef(userId);
        mockMvc.perform(get("/api/admin/ai-usage/calls?from=2026-12-01&to=2026-12-01&feature=MATCH&status=FAILURE&size=1&page=1")
                        .param("userRef", ref).session(session(adminId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalCount").value(2))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].userRef").value(ref))
                .andExpect(jsonPath("$.data.items[0].createdAt").value("2026-12-01T10:00+09:00"));
    }

    @Test
    void detailAndCallsRejectMissingOrCollidingCodes() throws Exception {
        String first = "collision-55045";
        String second = "collision-70885";
        insertUser(first, "USER", null, null);
        insertUser(second, "USER", null, null);
        try {
            for (String path : new String[]{"/users/", "/calls?userRef="}) {
                mockMvc.perform(get("/api/admin/ai-usage" + path + "45560c60").session(session(adminId)))
                        .andExpect(status().isConflict())
                        .andExpect(jsonPath("$.error.code").value("AMBIGUOUS_USER_REF"));
                mockMvc.perform(get("/api/admin/ai-usage" + path + "ffffffff").session(session(adminId)))
                        .andExpect(status().isNotFound())
                        .andExpect(jsonPath("$.error.code").value("NOT_FOUND"));
            }
        } finally {
            jdbcTemplate.update("DELETE FROM app_user WHERE user_id IN (?, ?)", first, second);
        }
    }

    private void insertQuota(String id, LocalDate date, int count, int limit) {
        insertQuota(id, date, count, limit, "ANALYSIS");
    }

    private void insertQuota(String id, LocalDate date, int count, int limit, String type) {
        jdbcTemplate.update("""
                INSERT INTO ai_usage_quota (user_id, usage_date, quota_type, daily_limit, used_count, endpoint, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, '/api/analysis', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, id, date, type, limit, count);
    }

    private MockHttpSession session(String id) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, id);
        return session;
    }

    private String insertUser(String role, String email, String name) {
        String id = UUID.randomUUID().toString();
        insertUser(id, role, email, name);
        return id;
    }

    private void insertUser(String id, String role, String email, String name) {
        jdbcTemplate.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, role, created_at, updated_at)
                VALUES (?, 'google', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, id, "admin-test-" + id, email, name, role);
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
