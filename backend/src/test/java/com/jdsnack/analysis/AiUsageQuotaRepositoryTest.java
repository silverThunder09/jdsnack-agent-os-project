package com.jdsnack.analysis;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "jdsnack.ai.usage.daily-limit=1", "JDSNACK_AI_USAGE_JD_OCR_DAILY_LIMIT=2"
})
/** H2/Flyway-backed contract tests for the AI usage quota repository and service. */
class AiUsageQuotaRepositoryTest {
    private static final LocalDate USAGE_DATE = LocalDate.of(2026, 9, 16);
    private static final OffsetDateTime RESET_AT = OffsetDateTime.parse("2026-09-17T00:00:00+09:00");
    @Autowired
    private AiUsageQuotaRepository repository;
    @Autowired
    private AiUsageQuotaService service;
    @Autowired
    private JdbcTemplate jdbcTemplate;
    @Test
    void consumesOneUseWithoutWritingALedgerEntry() {
        String userId = createUser();
        try {
            AiUsageReservation usage = consume(userId, 2);
            assertThat(usage.reserved()).isTrue();
            assertThat(usage.used()).isEqualTo(1);
            assertThat(usage.limit()).isEqualTo(2);
            assertThat(usage.remaining()).isEqualTo(1);
            assertThat(count("ai_usage_quota", "used_count", userId)).isEqualTo(1);
            assertThat(count("ai_usage_ledger", "COUNT(*)", userId)).isZero();
        } finally {
            deleteUser(userId);
        }
    }
    @Test
    void rejectsReservationAfterTheDailyLimitWithoutIncreasingUsage() {
        String userId = createUser();
        try {
            AiUsageReservation first = consume(userId, 1);
            AiUsageReservation second = consume(userId, 1);
            assertThat(first.reserved()).isTrue();
            assertThat(second.reserved()).isFalse();
            assertThat(second.used()).isEqualTo(1);
            assertThat(second.remaining()).isZero();
            assertThat(count("ai_usage_quota", "used_count", userId)).isEqualTo(1);
            assertThat(count("ai_usage_ledger", "COUNT(*)", userId)).isZero();
        } finally {
            deleteUser(userId);
        }
    }
    @ParameterizedTest
    @CsvSource({"ANALYSIS,0", "ANALYSIS,2", "INTERVIEW,0", "INTERVIEW,2", "JD_OCR,0", "JD_OCR,2"})
    @DisplayName("AC-04 TC-07: 동시 요청은 처음이거나 잔여 1회일 때 상한까지 정확히 예약한다")
    void concurrentReservationsForOneUserNeverExceedTheDailyLimit(AiQuotaType type, int priorReservations) throws Exception {
        String userId = createUser();
        int dailyLimit = 3;
        int workerCount = 12;
        ExecutorService executor = Executors.newFixedThreadPool(workerCount);
        CountDownLatch ready = new CountDownLatch(workerCount);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<AiUsageReservation>> futures = new ArrayList<>();
        String endpoint = switch (type) {
            case ANALYSIS -> "/api/analysis";
            case INTERVIEW -> "/api/interview/preview";
            case JD_OCR -> "/api/jd/fetch";
        };
        try {
            for (int index = 0; index < priorReservations; index++) {
                assertThat(repository.consume(userId, USAGE_DATE, type, dailyLimit, endpoint, 60L, RESET_AT).reserved()).isTrue();
            }
            for (int index = 0; index < workerCount; index++) {
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    start.await();
                    return repository.consume(userId, USAGE_DATE, type, dailyLimit, endpoint, 60L, RESET_AT);
                }));
            }
            ready.await();
            start.countDown();
            long successfulReservations = 0;
            for (Future<AiUsageReservation> future : futures) {
                if (future.get().reserved()) {
                    successfulReservations++;
                }
            }
            assertThat(successfulReservations).isEqualTo(dailyLimit - priorReservations);
            assertThat(count("ai_usage_quota", "used_count", userId)).isEqualTo(dailyLimit);
            assertThat(count("ai_usage_ledger", "COUNT(*)", userId)).isZero();
        } finally {
            executor.shutdownNow();
            deleteUser(userId);
        }
    }
    @Test
    void serviceThrowsQuotaExceededWithRetryMetadata() {
        String userId = createUser();
        try {
            service.reserveAnalysis(userId, "/api/analysis");
            assertThatThrownBy(() -> service.reserveAnalysis(userId, "/api/analysis"))
                    .isInstanceOf(AiQuotaExceededException.class)
                    .satisfies(throwable -> {
                        AiQuotaExceededException exception = (AiQuotaExceededException) throwable;
                        Map<String, Object> metadata = exception.toDetail().metadata();
                        assertThat(metadata)
                                .containsKeys("retryAfter", "limit", "remaining", "resetAt")
                                .containsEntry("quotaType", "ANALYSIS")
                                .containsEntry("limit", 1)
                                .containsEntry("remaining", 0);
                        assertThat(metadata.get("retryAfter")).isInstanceOf(Long.class);
                        assertThat((Long) metadata.get("retryAfter")).isGreaterThanOrEqualTo(0L);
                        assertThat(metadata.get("resetAt")).isInstanceOf(String.class);
                        assertThat(OffsetDateTime.parse((String) metadata.get("resetAt"))).isNotNull();
                    });
        } finally {
            deleteUser(userId);
        }
    }

    @ParameterizedTest
    @EnumSource(AiQuotaType.class)
    @DisplayName("AC-04 TC-07: 서울 자정 및 계정 단위로 카운터가 분리된다")
    void usesSeoulDateAndIsolatesAccounts(AiQuotaType type) {
        String userId = createUser();
        String anotherUser = createUser();
        try {
            Instant midnight = RESET_AT.toInstant();
            var beforeReset = new AiUsageQuotaService(repository, 1, 1, 1,
                    Clock.fixed(midnight.minusMillis(500), ZoneOffset.UTC));
            var afterReset = new AiUsageQuotaService(repository, 1, 1, 1, Clock.fixed(midnight, ZoneOffset.UTC));
            reserve(beforeReset, type, userId);
            reserve(beforeReset, type, anotherUser);
            assertThatThrownBy(() -> reserve(beforeReset, type, userId))
                    .isInstanceOfSatisfying(AiQuotaExceededException.class, error ->
                            assertThat(error.toDetail().metadata()).containsExactlyInAnyOrderEntriesOf(Map.of(
                                    "quotaType", type.name(), "limit", 1, "remaining", 0,
                                    "resetAt", RESET_AT.toString(), "retryAfter", 1L)));
            reserve(afterReset, type, userId);
            assertThat(jdbcTemplate.queryForList("""
                    SELECT usage_date FROM ai_usage_quota WHERE user_id = ? ORDER BY usage_date
                    """, LocalDate.class, userId)).containsExactly(USAGE_DATE, USAGE_DATE.plusDays(1));
        } finally {
            deleteUser(userId);
            deleteUser(anotherUser);
        }
    }

    @Test
    @DisplayName("#702: 남은 분석 횟수는 읽기만 하고 서울 자정에 다시 채워지며 0보다 작아지지 않는다")
    void readsRemainingAnalysesForTheSeoulDateWithoutWriting() {
        String userId = createUser();
        try {
            Instant midnight = RESET_AT.toInstant();
            var today = Clock.fixed(midnight.minusMillis(500), ZoneOffset.UTC);
            var quota = new AiUsageQuotaService(repository, 2, 5, 5, today);
            assertThat(quota.remainingAnalysisCount(userId)).isEqualTo(2);
            assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM ai_usage_quota WHERE user_id = ?",
                    Integer.class, userId)).isZero();

            quota.reserveInterview(userId, "/api/interview/preview");
            quota.reserveAnalysis(userId, "/api/analysis");
            assertThat(quota.remainingAnalysisCount(userId)).isEqualTo(1);
            quota.reserveAnalysis(userId, "/api/analysis");
            assertThat(quota.remainingAnalysisCount(userId)).isZero();
            assertThat(new AiUsageQuotaService(repository, 1, 5, 5, today).remainingAnalysisCount(userId)).isZero();
            assertThat(new AiUsageQuotaService(repository, 2, 5, 5, Clock.fixed(midnight, ZoneOffset.UTC))
                    .remainingAnalysisCount(userId)).isEqualTo(2);
        } finally {
            deleteUser(userId);
        }
    }

    @Test
    @DisplayName("AC-04 TC-07: V8은 기존 횟수를 분석으로 이관하고 당일 설정값을 즉시 적용한다")
    void migratesLegacyUsageAndHonorsCurrentLimit() throws Exception {
        var dataSource = new DriverManagerDataSource("jdbc:h2:mem:quota-migration;MODE=PostgreSQL", "sa", "");
        try (var connection = dataSource.getConnection()) {
            assertThat(connection.isValid(1)).isTrue();
            Flyway.configure().dataSource(dataSource).target("7").load().migrate();
            var jdbc = new JdbcTemplate(dataSource);
            String userId = createUser(jdbc);
            jdbc.update("""
                    INSERT INTO ai_usage_quota (user_id, usage_date, daily_limit, used_count, endpoint, created_at, updated_at)
                    VALUES (?, ?, 20, 7, '/api/analysis', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """, userId, USAGE_DATE);
            Flyway.configure().dataSource(dataSource).load().migrate();

            var migrated = new AiUsageQuotaRepository(jdbc);
            var rejected = migrated.consume(userId, USAGE_DATE, AiQuotaType.ANALYSIS, 5, "/api/analysis", 60L, RESET_AT);
            assertThat(rejected).isEqualTo(new AiUsageReservation(false, 5, 7, 0, RESET_AT, 60L));
            var accepted = migrated.consume(userId, USAGE_DATE, AiQuotaType.ANALYSIS, 8, "/api/analysis", 60L, RESET_AT);
            assertThat(accepted).isEqualTo(new AiUsageReservation(true, 8, 8, 0, RESET_AT, 60L));
            jdbc.update("""
                    INSERT INTO ai_usage_quota (user_id, usage_date, quota_type, daily_limit, used_count, endpoint, created_at, updated_at)
                    VALUES (?, ?, 'LEGACY_INTERVIEW_FEEDBACK', 20, 20, '/api/interview/feedback', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """, userId, USAGE_DATE);
            var interview = migrated.consume(userId, USAGE_DATE, AiQuotaType.INTERVIEW,
                    30, "/api/interview/feedback", 60L, RESET_AT);
            assertThat(interview).isEqualTo(new AiUsageReservation(true, 30, 1, 29, RESET_AT, 60L));
        }
    }

    @Test
    @DisplayName("AC-04 TC-07: OCR 설정값은 별도 카운터에 적용된다")
    void ocrUsesItsConfiguredLimitIndependently() {
        String userId = createUser();
        try {
            service.reserveJdOcr(userId);
            service.reserveJdOcr(userId);
            assertThatThrownBy(() -> service.reserveJdOcr(userId))
                    .isInstanceOfSatisfying(AiQuotaExceededException.class, error ->
                            assertThat(error.toDetail().metadata())
                                    .containsEntry("quotaType", "JD_OCR")
                                    .containsEntry("limit", 2)
                                    .containsEntry("remaining", 0));
            service.reserveAnalysis(userId, "/api/analysis");
            service.reserveInterview(userId, "/api/interview/preview");
            assertThat(jdbcTemplate.query("""
                    SELECT quota_type, used_count FROM ai_usage_quota WHERE user_id = ?
                    """, (row, index) -> Map.entry(row.getString("quota_type"), row.getInt("used_count")), userId))
                    .containsExactlyInAnyOrder(Map.entry("JD_OCR", 2), Map.entry("ANALYSIS", 1), Map.entry("INTERVIEW", 1));
        } finally {
            deleteUser(userId);
        }
    }

    private void reserve(AiUsageQuotaService quotaService, AiQuotaType type, String userId) {
        switch (type) {
            case ANALYSIS -> quotaService.reserveAnalysis(userId, "/api/analysis");
            case INTERVIEW -> quotaService.reserveInterview(userId, "/api/interview/feedback");
            case JD_OCR -> quotaService.reserveJdOcr(userId);
        }
    }

    private String createUser() {
        return createUser(jdbcTemplate);
    }

    private String createUser(JdbcTemplate jdbc) {
        String userId = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, "
                + "updated_at) VALUES (?, 'google', ?, ?, 'Quota Test User', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                userId, "quota-subject-" + userId, "quota-" + userId + "@example.com");
        return userId;
    }
    private AiUsageReservation consume(String userId, int dailyLimit) {
        return repository.consume(userId, USAGE_DATE, AiQuotaType.ANALYSIS, dailyLimit, "/api/analysis", 60L, RESET_AT);
    }
    private int count(String table, String expression, String userId) {
        return jdbcTemplate.queryForObject("SELECT " + expression + " FROM " + table
                + " WHERE user_id = ? AND usage_date = ?", Integer.class, userId, java.sql.Date.valueOf(USAGE_DATE));
    }
    private void deleteUser(String userId) {
        jdbcTemplate.update("DELETE FROM app_user WHERE user_id = ?", userId);
    }
}
