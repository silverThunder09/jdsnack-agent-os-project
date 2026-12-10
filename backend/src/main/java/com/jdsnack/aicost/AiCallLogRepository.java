package com.jdsnack.aicost;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

@Repository
public class AiCallLogRepository {

    private final JdbcTemplate jdbcTemplate;

    public AiCallLogRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void insert(AiCallLog log) {
        AiCallUsage usage = log.usage() == null ? AiCallUsage.EMPTY : log.usage();
        jdbcTemplate.update("""
                        INSERT INTO ai_call_log (
                            call_id, user_id, feature, model_name, prompt_version,
                            prompt_tokens, output_tokens, thinking_tokens, cached_tokens,
                            latency_ms, status, failure_code, http_status, estimated_cost_usd, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                log.callId(),
                log.userId(),
                log.feature().name(),
                log.modelName(),
                log.promptVersion(),
                usage.promptTokens(),
                usage.outputTokens(),
                usage.thinkingTokens(),
                usage.cachedTokens(),
                log.latencyMs(),
                log.status().name(),
                log.failureCode(),
                log.httpStatus(),
                log.estimatedCostUsd(),
                utc(log.createdAt())
        );
    }

    public int deleteCreatedBefore(Instant cutoff) {
        return jdbcTemplate.update("DELETE FROM ai_call_log WHERE created_at < ?", utc(cutoff));
    }


    private static final String SELECT_COLUMNS = """
            SELECT call_id, user_id, feature, model_name, prompt_version,
                   prompt_tokens, output_tokens, thinking_tokens, cached_tokens,
                   latency_ms, status, failure_code, http_status, estimated_cost_usd, created_at
            FROM ai_call_log
            """;

    /** [from, to) 범위의 행 전체. 관리자 집계용(최대 92일). */
    List<AiCallLogRow> findBetween(Instant from, Instant to) {
        return findBetween(from, to, null);
    }

    List<AiCallLogRow> findBetween(Instant from, Instant to, String userId) {
        return jdbcTemplate.query(
                SELECT_COLUMNS + filterClause(null, null, userId),
                (resultSet, rowNum) -> row(resultSet),
                filterArgs(from, to, null, null, userId).toArray()
        );
    }

    /** 최신순 목록. feature·status가 null이면 거르지 않는다. */
    List<AiCallLogRow> findPage(Instant from, Instant to, String feature, String status, String userId,
                                int offset, int limit) {
        List<Object> args = filterArgs(from, to, feature, status, userId);
        args.add(limit);
        args.add(offset);
        return jdbcTemplate.query(
                SELECT_COLUMNS + filterClause(feature, status, userId)
                        + " ORDER BY created_at DESC, call_id DESC LIMIT ? OFFSET ?",
                (resultSet, rowNum) -> row(resultSet),
                args.toArray()
        );
    }

    long count(Instant from, Instant to, String feature, String status, String userId) {
        Long total = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM ai_call_log" + filterClause(feature, status, userId),
                Long.class,
                filterArgs(from, to, feature, status, userId).toArray()
        );
        return total == null ? 0 : total;
    }

    private static String filterClause(String feature, String status, String userId) {
        return " WHERE created_at >= ? AND created_at < ?"
                + (feature == null ? "" : " AND feature = ?")
                + (status == null ? "" : " AND status = ?")
                + (userId == null ? "" : " AND user_id = ?");
    }

    private static List<Object> filterArgs(Instant from, Instant to, String feature, String status, String userId) {
        List<Object> args = new ArrayList<>(List.of(utc(from), utc(to)));
        if (feature != null) {
            args.add(feature);
        }
        if (status != null) {
            args.add(status);
        }
        if (userId != null) {
            args.add(userId);
        }
        return args;
    }

    private static AiCallLogRow row(ResultSet resultSet) throws SQLException {
        return new AiCallLogRow(
                resultSet.getString("call_id"),
                resultSet.getString("user_id"),
                resultSet.getString("feature"),
                resultSet.getString("model_name"),
                resultSet.getString("prompt_version"),
                integer(resultSet, "prompt_tokens"),
                integer(resultSet, "output_tokens"),
                integer(resultSet, "thinking_tokens"),
                integer(resultSet, "cached_tokens"),
                resultSet.getInt("latency_ms"),
                resultSet.getString("status"),
                resultSet.getString("failure_code"),
                integer(resultSet, "http_status"),
                resultSet.getBigDecimal("estimated_cost_usd"),
                resultSet.getTimestamp("created_at").toLocalDateTime().toInstant(ZoneOffset.UTC)
        );
    }

    private static Integer integer(ResultSet resultSet, String column) throws SQLException {
        int value = resultSet.getInt(column);
        return resultSet.wasNull() ? null : value;
    }

    /** created_at은 JVM 시간대와 무관하게 UTC 벽시계 값으로 저장한다. */
    static Timestamp utc(Instant instant) {
        return Timestamp.valueOf(LocalDateTime.ofInstant(instant, ZoneOffset.UTC));
    }
}
