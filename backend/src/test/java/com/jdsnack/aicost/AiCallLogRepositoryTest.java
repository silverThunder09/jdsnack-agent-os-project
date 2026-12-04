package com.jdsnack.aicost;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** TC-03·TC-10: H2/Flyway 위 ai_call_log 스키마, 저장 값, 보관 정리. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
class AiCallLogRepositoryTest {

    private static final Instant NOW = Instant.parse("2026-12-03T05:00:00Z");

    @Autowired
    private AiCallLogRepository repository;

    @Autowired
    private AiCostCalculator calculator;

    @Autowired
    private AiCostProperties properties;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @AfterEach
    void cleanUp() {
        jdbcTemplate.update("DELETE FROM ai_call_log");
    }

    @Test
    void schemaHasOnlyMetadataColumns() {
        List<String> columns = jdbcTemplate.queryForList("""
                SELECT LOWER(column_name) FROM information_schema.columns
                WHERE LOWER(table_name) = 'ai_call_log' ORDER BY ordinal_position
                """, String.class);

        assertThat(columns).containsExactly(
                "call_id", "user_id", "feature", "model_name", "prompt_version",
                "prompt_tokens", "output_tokens", "thinking_tokens", "cached_tokens",
                "latency_ms", "status", "failure_code", "http_status", "estimated_cost_usd", "created_at"
        );
        assertThat(columns).noneMatch(column -> column.matches(".*(prompt_text|body|content|resume|jd_|response|key|email).*"));
    }

    @Test
    void storedRowContainsNoInputTextOrApiKey() {
        var recorder = new AiCallLogRecorder(repository, calculator, Clock.fixed(NOW, ZoneOffset.UTC));
        AiCallTracker call = recorder.start(AiCallFeature.MATCH, "gemini-2.5-flash", "match-v1");
        call.response(200, "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"SECRET-RESUME-TEXT\"}]}}],"
                + GeminiCallLogFixture.USAGE + "}");
        call.succeeded();

        Map<String, Object> row = jdbcTemplate.queryForMap("SELECT * FROM ai_call_log");
        assertThat(row.values().toString()).doesNotContain("SECRET-RESUME-TEXT", "test-api-key", "key=");
        assertThat(row.get("FEATURE")).isEqualTo("MATCH");
        assertThat(row.get("PROMPT_TOKENS")).isEqualTo(1200);
        assertThat(row.get("THINKING_TOKENS")).isEqualTo(500);
        // 기본 단가표(gemini-2.5-flash): (1000 x 0.30 + 200 x 0.03 + 800 x 2.50) / 1M
        assertThat((BigDecimal) row.get("ESTIMATED_COST_USD")).isEqualByComparingTo("0.002306");
    }

    @Test
    void retentionJobDeletesOnlyRowsOlderThanRetention() {
        int retentionDays = properties.logRetentionDays();
        assertThat(retentionDays).isEqualTo(90);
        insertAt(NOW.minus(Duration.ofDays(retentionDays)).minusSeconds(60));
        insertAt(NOW.minus(Duration.ofDays(retentionDays)).plusSeconds(60));
        insertAt(NOW.minus(Duration.ofDays(1)));

        int deleted = new AiCallLogRetentionJob(repository, properties, Clock.fixed(NOW, ZoneOffset.UTC)).purgeExpired();

        assertThat(deleted).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM ai_call_log", Integer.class)).isEqualTo(2);
    }

    private void insertAt(Instant createdAt) {
        repository.insert(new AiCallLog(
                UUID.randomUUID().toString(), null, AiCallFeature.DIAGNOSIS, "gemini-2.5-flash", "diagnosis-v1",
                AiCallUsage.EMPTY, 10, AiCallStatus.SUCCESS, null, 200, BigDecimal.ZERO, createdAt
        ));
    }
}
