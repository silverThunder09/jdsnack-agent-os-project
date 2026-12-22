package com.jdsnack.jd;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class JdFetchAdminControllerTest {
    private static final String SUMMARY = "/api/admin/jd-fetch/summary";
    private static final Instant NOW = Instant.parse("2026-12-22T05:45:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @MockitoSpyBean private JdFetchLogRepository repository;

    private String admin;
    private String member;

    @BeforeEach
    void setUp() {
        jdbc.update("DELETE FROM jd_fetch_log");
        admin = createUser("ADMIN");
        member = createUser("USER");
    }

    @Test
    void tc03RetentionDeletesOnlyRowsStrictlyOlderThanNinetyDays() {
        Instant cutoff = NOW.minus(90, ChronoUnit.DAYS);
        insert("jobkorea.co.kr", null, cutoff.minus(1, ChronoUnit.MICROS));
        insert("saramin.co.kr", null, cutoff);
        insert("wanted.co.kr", null, cutoff.plus(1, ChronoUnit.MICROS));
        var job = new JdFetchLogRetentionJob(repository, CLOCK);

        job.purgeExpired();
        assertRetainedHosts();
        job.purgeExpired();
        assertRetainedHosts();
    }

    @Test
    void tc04SummaryUsesHalfOpenPeriodAndRanksThreeFailureCodes() throws Exception {
        Instant from = NOW.minus(7, ChronoUnit.DAYS);
        insert("jobkorea.co.kr", null, from);
        insert("jobkorea.co.kr", null, NOW.minusSeconds(1));
        insert("jobkorea.co.kr", ErrorCode.JD_FETCH_FAILED, NOW.minusSeconds(2));
        insert("jobkorea.co.kr", ErrorCode.JD_FETCH_FAILED, NOW.minusSeconds(3));
        insert("jobkorea.co.kr", ErrorCode.INVALID_JD_URL, NOW.minusSeconds(4));
        insert("jobkorea.co.kr", ErrorCode.INTERNAL_ERROR, NOW.minusSeconds(5));
        insert("jobkorea.co.kr", ErrorCode.JD_FETCH_EMPTY_CONTENT, NOW.minusSeconds(6));
        insert("saramin.co.kr", null, NOW.minusSeconds(1));
        insert(null, ErrorCode.INVALID_JD_URL, NOW.minusSeconds(1));
        insert(null, ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, NOW.minusSeconds(1));
        insert("wanted.co.kr", null, NOW);
        insert("wanted.co.kr", null, from.minus(1, ChronoUnit.MICROS));
        insert("wanted.co.kr", null, NOW.minus(90, ChronoUnit.DAYS));
        insert("wanted.co.kr", null, NOW.minus(90, ChronoUnit.DAYS).minusSeconds(1));

        mvc.perform(get(SUMMARY).sessionAttr(GoogleAuthService.SESSION_USER_ID, admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.days").value(7))
                .andExpect(jsonPath("$.data.from").value(from.toString()))
                .andExpect(jsonPath("$.data.to").value(NOW.toString()))
                .andExpect(jsonPath("$.data.sites.length()").value(3))
                .andExpect(jsonPath("$.data.sites[0].siteHost").value("jobkorea.co.kr"))
                .andExpect(jsonPath("$.data.sites[0].attemptCount").value(7))
                .andExpect(jsonPath("$.data.sites[0].successCount").value(2))
                .andExpect(jsonPath("$.data.sites[0].successRate").value(28.57))
                .andExpect(jsonPath("$.data.sites[0].topFailureReasons.length()").value(3))
                .andExpect(jsonPath("$.data.sites[0].topFailureReasons[0].code").value("JD_FETCH_FAILED"))
                .andExpect(jsonPath("$.data.sites[0].topFailureReasons[0].count").value(2))
                .andExpect(jsonPath("$.data.sites[0].topFailureReasons[1].code").value("INTERNAL_ERROR"))
                .andExpect(jsonPath("$.data.sites[0].topFailureReasons[2].code").value("INVALID_JD_URL"))
                .andExpect(jsonPath("$.data.sites[1].siteHost").value("saramin.co.kr"))
                .andExpect(jsonPath("$.data.sites[1].successRate").value(100.0))
                .andExpect(jsonPath("$.data.sites[1].topFailureReasons").isEmpty())
                .andExpect(jsonPath("$.data.sites[2].siteHost").value(nullValue()))
                .andExpect(jsonPath("$.data.sites[2].attemptCount").value(2))
                .andExpect(jsonPath("$.data.sites[2].successRate").value(0.0));

        mvc.perform(get(SUMMARY).param("days", "1").sessionAttr(GoogleAuthService.SESSION_USER_ID, admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.from").value(NOW.minus(1, ChronoUnit.DAYS).toString()))
                .andExpect(jsonPath("$.data.sites[0].attemptCount").value(6));
        mvc.perform(get(SUMMARY).param("days", "90").sessionAttr(GoogleAuthService.SESSION_USER_ID, admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.from").value(NOW.minus(90, ChronoUnit.DAYS).toString()))
                .andExpect(jsonPath("$.data.sites[2].siteHost").value("wanted.co.kr"))
                .andExpect(jsonPath("$.data.sites[2].attemptCount").value(2));
    }

    @Test
    void tc04EmptyPeriodHasEmptySites() throws Exception {
        insert("wanted.co.kr", null, NOW);
        mvc.perform(get(SUMMARY).sessionAttr(GoogleAuthService.SESSION_USER_ID, admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sites").isEmpty());
    }

    @Test
    void tc05UnauthenticatedAndNonAdminRequestsNeverQueryTheRepository() throws Exception {
        clearInvocations(repository);
        mvc.perform(get(SUMMARY)).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_REQUIRED"));
        mvc.perform(get(SUMMARY).sessionAttr(GoogleAuthService.SESSION_USER_ID, member))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("ADMIN_FORBIDDEN"));
        verifyNoInteractions(repository);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "abc", "1.5", "0", "91", "2147483648"})
    void tc05InvalidDaysReturnBadRequest(String days) throws Exception {
        clearInvocations(repository);
        mvc.perform(get(SUMMARY).param("days", days).sessionAttr(GoogleAuthService.SESSION_USER_ID, admin))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST"));
        verifyNoInteractions(repository);
    }

    @Test
    void tc05SummaryRepositoryFailureReturnsInternalError() throws Exception {
        doThrow(new DataAccessResourceFailureException("summary unavailable"))
                .when(repository).countOutcomes(any(), any());
        mvc.perform(get(SUMMARY).sessionAttr(GoogleAuthService.SESSION_USER_ID, admin))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error.code").value("INTERNAL_ERROR"));
    }

    private void assertRetainedHosts() {
        assertThat(jdbc.queryForList("SELECT site_host FROM jd_fetch_log ORDER BY completed_at", String.class))
                .containsExactly("saramin.co.kr", "wanted.co.kr");
    }

    private void insert(String host, ErrorCode code, Instant at) {
        repository.insert(new JdFetchLog(host, code, "static-html", 0, at));
    }

    private String createUser(String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, role, created_at, updated_at)
                VALUES (?, 'google', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, id, id, role);
        return id;
    }

    @TestConfiguration
    static class FixedClock {
        @Bean @Primary JdFetchSummaryService fixedSummary(JdFetchLogRepository repository) {
            return new JdFetchSummaryService(repository, CLOCK);
        }
    }
}
