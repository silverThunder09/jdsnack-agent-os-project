package com.jdsnack.aicost;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

@Repository
class AiUsageUserRepository {
    private final JdbcTemplate jdbc;

    AiUsageUserRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    List<Account> accounts() {
        return jdbc.query("""
                SELECT user_id, role, CAST(created_at AS TIMESTAMP WITH TIME ZONE) AS joined_at
                FROM app_user ORDER BY user_id
                """, (row, index) -> new Account(
                row.getString("user_id"), row.getString("role"),
                row.getObject("joined_at", OffsetDateTime.class).toInstant()
        ));
    }

    List<PeriodUsage> periodUsage(Instant from, Instant to) {
        return jdbc.query("""
                SELECT user_id, COUNT(*) AS call_count,
                       SUM(CASE WHEN status = 'FAILURE' THEN 1 ELSE 0 END) AS failure_count,
                       COALESCE(SUM(estimated_cost_usd), 0) AS cost_usd, MAX(created_at) AS last_called_at
                FROM ai_call_log
                WHERE created_at >= ? AND created_at < ? AND user_id IS NOT NULL
                GROUP BY user_id
                """, (row, index) -> new PeriodUsage(
                row.getString("user_id"), row.getLong("call_count"), row.getLong("failure_count"),
                row.getBigDecimal("cost_usd"),
                row.getObject("last_called_at", LocalDateTime.class).toInstant(ZoneOffset.UTC)
        ), LocalDateTime.ofInstant(from, ZoneOffset.UTC), LocalDateTime.ofInstant(to, ZoneOffset.UTC));
    }

    List<Quota> quotas(LocalDate from, LocalDate to, String userId) {
        return jdbc.query("""
                SELECT user_id, usage_date, used_count, daily_limit
                FROM ai_usage_quota WHERE usage_date BETWEEN ? AND ?
                """ + (userId == null ? "" : " AND user_id = ?"), (row, index) -> new Quota(
                row.getString("user_id"), row.getObject("usage_date", LocalDate.class),
                row.getInt("used_count"), row.getInt("daily_limit")
        ), userId == null ? new Object[]{from, to} : new Object[]{from, to, userId});
    }

    record Account(String userId, String role, Instant joinedAt) {}

    record PeriodUsage(String userId, long callCount, long failureCount, BigDecimal costUsd, Instant lastCalledAt) {}

    record Quota(String userId, LocalDate date, int usedCount, int dailyLimit) {}
}
