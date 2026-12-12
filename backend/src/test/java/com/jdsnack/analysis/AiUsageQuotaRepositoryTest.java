package com.jdsnack.analysis;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = "jdsnack.ai.usage.daily-limit=1")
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
    @ValueSource(ints = {0, 2})
    @DisplayName("AC-04 TC-07: 동시 요청은 처음이거나 잔여 1회일 때 상한까지 정확히 예약한다")
    void concurrentReservationsForOneUserNeverExceedTheDailyLimit(int priorReservations) throws Exception {
        String userId = createUser();
        int dailyLimit = 3;
        int workerCount = 12;
        ExecutorService executor = Executors.newFixedThreadPool(workerCount);
        CountDownLatch ready = new CountDownLatch(workerCount);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<AiUsageReservation>> futures = new ArrayList<>();
        try {
            for (int index = 0; index < priorReservations; index++) {
                assertThat(consume(userId, dailyLimit).reserved()).isTrue();
            }
            for (int index = 0; index < workerCount; index++) {
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    start.await();
                    return consume(userId, dailyLimit);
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

    @Test
    @DisplayName("AC-04 TC-07: 서울 자정 및 계정 단위로 카운터가 분리된다")
    void usesSeoulDateAndIsolatesAccounts() {
        String userId = createUser();
        String anotherUser = createUser();
        try {
            Instant midnight = RESET_AT.toInstant();
            var beforeReset = new AiUsageQuotaService(repository, 1, 20,
                    Clock.fixed(midnight.minusMillis(500), ZoneOffset.UTC));
            var afterReset = new AiUsageQuotaService(repository, 1, 20, Clock.fixed(midnight, ZoneOffset.UTC));
            beforeReset.reserveAnalysis(userId, "/api/analysis");
            beforeReset.reserveAnalysis(anotherUser, "/api/analysis");
            assertThatThrownBy(() -> beforeReset.reserveAnalysis(userId, "/api/analysis/cover-letter"))
                    .isInstanceOfSatisfying(AiQuotaExceededException.class, error ->
                            assertThat(error.toDetail().metadata()).containsExactlyInAnyOrderEntriesOf(Map.of(
                                    "quotaType", "ANALYSIS", "limit", 1, "remaining", 0,
                                    "resetAt", RESET_AT.toString(), "retryAfter", 1L)));
            afterReset.reserveAnalysis(userId, "/api/analysis/cover-letter");
            assertThat(jdbcTemplate.queryForList("""
                    SELECT usage_date FROM ai_usage_quota WHERE user_id = ? ORDER BY usage_date
                    """, LocalDate.class, userId)).containsExactly(USAGE_DATE, USAGE_DATE.plusDays(1));
        } finally {
            deleteUser(userId);
            deleteUser(anotherUser);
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
            var feedback = migrated.consume(userId, USAGE_DATE, AiQuotaType.LEGACY_INTERVIEW_FEEDBACK,
                    20, "/api/interview/feedback", 60L, RESET_AT);
            assertThat(feedback.used()).isEqualTo(1);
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
