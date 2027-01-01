package com.jdsnack.analysis;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Date;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
@Repository
public class AiUsageQuotaRepository {
    private final JdbcTemplate jdbcTemplate;
    private final boolean postgres;

    public AiUsageQuotaRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
        this.postgres = isPostgres(jdbcTemplate.getDataSource());
    }

    @Transactional
    public AiUsageReservation consume(String userId, LocalDate usageDate, AiQuotaType quotaType, int dailyLimit,
                                       String endpoint, long retryAfterSeconds, OffsetDateTime resetAt) {
        Date date = Date.valueOf(usageDate);
        String type = quotaType.name();
        ensureQuotaRow(userId, date, type, dailyLimit, endpoint);
        int updated = jdbcTemplate.update("""
                UPDATE ai_usage_quota SET used_count = used_count + 1, daily_limit = ?, updated_at = CURRENT_TIMESTAMP
                WHERE user_id = ? AND usage_date = ? AND quota_type = ? AND used_count < ?
                """, dailyLimit, userId, date, type, dailyLimit);
        int usedCount = jdbcTemplate.queryForObject("""
                SELECT used_count FROM ai_usage_quota WHERE user_id = ? AND usage_date = ? AND quota_type = ?
                """, Integer.class, userId, date, type);
        return new AiUsageReservation(updated == 1, dailyLimit, usedCount,
                Math.max(0, dailyLimit - usedCount), resetAt, retryAfterSeconds);
    }

    /** 오늘 쓴 횟수만 읽는다. 행을 만들거나 횟수를 올리지 않는다. */
    public int usedCount(String userId, LocalDate usageDate, AiQuotaType quotaType) {
        return jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(used_count), 0) FROM ai_usage_quota
                WHERE user_id = ? AND usage_date = ? AND quota_type = ?
                """, Integer.class, userId, Date.valueOf(usageDate), quotaType.name());
    }

    private void ensureQuotaRow(String userId, Date date, String type, int dailyLimit, String endpoint) {
        if (postgres) {
            jdbcTemplate.update("""
                    INSERT INTO ai_usage_quota (user_id, usage_date, quota_type, daily_limit, used_count, endpoint,
                                                created_at, updated_at)
                    VALUES (?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT (user_id, usage_date, quota_type) DO NOTHING
                    """, userId, date, type, dailyLimit, endpoint);
        } else {
            jdbcTemplate.queryForObject("SELECT user_id FROM app_user WHERE user_id = ? FOR UPDATE", String.class,
                    userId);
            jdbcTemplate.update("""
                    INSERT INTO ai_usage_quota (user_id, usage_date, quota_type, daily_limit, used_count, endpoint,
                                                created_at, updated_at)
                    SELECT ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                    WHERE NOT EXISTS (SELECT 1 FROM ai_usage_quota WHERE user_id = ? AND usage_date = ? AND quota_type = ?)
                    """, userId, date, type, dailyLimit, endpoint, userId, date, type);
        }
    }

    private boolean isPostgres(DataSource dataSource) {
        if (dataSource == null) {
            throw new IllegalStateException("AI usage quota requires a configured DataSource");
        }
        try (Connection connection = dataSource.getConnection()) {
            return "PostgreSQL".equalsIgnoreCase(connection.getMetaData().getDatabaseProductName());
        } catch (SQLException exception) {
            throw new IllegalStateException("Could not determine database product for AI usage quota", exception);
        }
    }
}
