package com.jdsnack.schema;

import com.jdsnack.analysis.AiUsageQuotaService;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * CI에서 JDSNACK_DB_URL을 주입했을 때 실제 PostgreSQL에 Flyway를 적용한다.
 * 기본 H2 테스트에서는 환경변수가 없으므로 이 테스트가 실행되지 않는다.
 */
@ActiveProfiles("postgres")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
@EnabledIfEnvironmentVariable(named = "JDSNACK_DB_URL", matches = "jdbc:postgresql://.+")
class PostgresMigrationTest {

    @Autowired
    private Flyway flyway;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AiUsageQuotaService quotaService;

    @Test
    void appliesSchemaAndSeedOnceAndIsIdempotentOnPostgres() {
        assertMigrationHistory();
        assertSeedRows();
        assertThat(jdbcTemplate.queryForObject("""
                SELECT is_nullable
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'app_user'
                  AND column_name = 'email'
                """, String.class)).isEqualTo("YES");

        flyway.migrate();

        assertMigrationHistory();
        assertSeedRows();
    }

    @Test
    void agentInboxTablesAndUniqueConstraintExistOnPostgres() {
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM information_schema.tables
                WHERE table_schema = current_schema()
                  AND table_name IN ('agent_inbox_key', 'agent_job_posting')
                """, Integer.class)).isEqualTo(2);
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*)
                FROM information_schema.table_constraints
                WHERE table_schema = current_schema()
                  AND constraint_name = 'uq_agent_job_posting_user_url'
                """, Integer.class)).isEqualTo(1);
    }

    @Test
    @Transactional
    void tc07ReservesDifferentQuotaTypesForOneAccountAndDateOnPostgres() {
        String userId = UUID.randomUUID().toString();
        jdbcTemplate.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, created_at, updated_at)
                VALUES (?, 'google', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, userId, userId);

        quotaService.reserveAnalysis(userId, "/api/analysis");
        quotaService.reserveAnalysis(userId, "/api/analysis/cover-letter");
        quotaService.reserveInterview(userId, "/api/interview/preview");
        quotaService.reserveInterview(userId, "/api/interview/feedback");

        assertThat(jdbcTemplate.query("""
                SELECT quota_type, used_count FROM ai_usage_quota WHERE user_id = ? ORDER BY quota_type
                """, (row, index) -> row.getString("quota_type") + ":" + row.getInt("used_count"), userId))
                .containsExactly("ANALYSIS:2", "INTERVIEW:2");
    }

    private void assertMigrationHistory() {
        List<String> versions = jdbcTemplate.queryForList(
                "SELECT version FROM flyway_schema_history WHERE success = TRUE ORDER BY installed_rank",
                String.class
        );

        assertThat(versions).containsExactly("1", "2", "3", "4", "5", "6", "7", "8", "9");
    }

    private void assertSeedRows() {
        assertThat(count("SELECT COUNT(*) FROM resume_fixture_mapping")).isEqualTo(3);
        assertThat(count("SELECT COUNT(*) FROM fixture_analysis")).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT summary FROM fixture_analysis WHERE fixture_key = ?",
                String.class,
                "fixture-backend-junior-001"
        )).isEqualTo("백엔드 중심 경험은 분명하지만 성과 수치가 더 필요합니다.");
    }

    private int count(String sql) {
        return jdbcTemplate.queryForObject(sql, Integer.class);
    }
}
