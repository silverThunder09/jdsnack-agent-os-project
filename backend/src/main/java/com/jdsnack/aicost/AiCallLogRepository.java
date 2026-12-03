package com.jdsnack.aicost;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;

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

    /** created_at은 JVM 시간대와 무관하게 UTC 벽시계 값으로 저장한다. */
    static Timestamp utc(Instant instant) {
        return Timestamp.valueOf(LocalDateTime.ofInstant(instant, ZoneOffset.UTC));
    }
}
