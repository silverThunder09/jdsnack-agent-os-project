package com.jdsnack.schema;

import com.jdsnack.agentinbox.AgentInboxKey;
import com.jdsnack.agentinbox.AgentInboxKeyRepository;
import com.jdsnack.agentinbox.AgentJobPosting;
import com.jdsnack.agentinbox.AgentJobPostingDraft;
import com.jdsnack.agentinbox.AgentJobPostingRepository;
import com.jdsnack.agentinbox.AgentJobPostingStatus;
import com.jdsnack.analysis.AiUsageQuotaService;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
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

    @Autowired
    private AgentInboxKeyRepository agentInboxKeyRepository;

    @Autowired
    private AgentJobPostingRepository agentJobPostingRepository;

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
    void tc03AddsOnlyJdFetchLogMigrationAndPreservesExistingRows() {
        String schema = "jd_fetch_upgrade_" + UUID.randomUUID().toString().replace("-", "");
        var dataSource = flyway.getConfiguration().getDataSource();
        Flyway previous = Flyway.configure().dataSource(dataSource).schemas(schema).target("10.1").load();
        Flyway current = Flyway.configure().dataSource(dataSource).schemas(schema).target("11").load();
        try {
            previous.migrate();
            jdbcTemplate.update("""
                    INSERT INTO %s.app_user (user_id, provider, provider_subject, created_at, updated_at)
                    VALUES ('prior-user', 'google', 'prior-subject', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """.formatted(schema));

            assertThat(current.migrate().migrationsExecuted).isEqualTo(1);
            assertThat(current.info().current().getVersion().getVersion()).isEqualTo("11");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT provider_subject FROM " + schema + ".app_user WHERE user_id = 'prior-user'",
                    String.class)).isEqualTo("prior-subject");

            OffsetDateTime cutoff = OffsetDateTime.parse("2026-09-23T05:45:00Z");
            jdbcTemplate.update("""
                    INSERT INTO %s.jd_fetch_log (site_host, success, failure_code, fetch_mode, duration_ms, completed_at)
                    VALUES ('jobkorea.co.kr', TRUE, NULL, 'static-html', 0, ?),
                           ('saramin.co.kr', TRUE, NULL, 'image-ocr', 1, ?),
                           (NULL, FALSE, 'INVALID_JD_URL', NULL, 0, ?)
                    """.formatted(schema), cutoff.minusNanos(1000), cutoff, cutoff.plusNanos(1000));
            String purge = "DELETE FROM " + schema + ".jd_fetch_log WHERE completed_at < ?";
            assertThat(jdbcTemplate.update(purge, cutoff)).isEqualTo(1);
            assertThat(jdbcTemplate.update(purge, cutoff)).isZero();
            assertThat(jdbcTemplate.queryForList(
                    "SELECT completed_at FROM " + schema + ".jd_fetch_log ORDER BY completed_at",
                    OffsetDateTime.class)).containsExactly(cutoff, cutoff.plusNanos(1000));
            assertThat(current.migrate().migrationsExecuted).isZero();
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    /** V12는 과거 분석 테이블 셋만 지우고, 계정과 사용량처럼 계속 쓰는 데이터는 그대로 둔다. */
    @Test
    void dropsLegacyAnalysisTablesWithRowsAndPreservesOtherData() {
        String schema = "drop_legacy_" + UUID.randomUUID().toString().replace("-", "");
        var dataSource = flyway.getConfiguration().getDataSource();
        Flyway previous = Flyway.configure().dataSource(dataSource).schemas(schema).target("11").load();
        Flyway current = Flyway.configure().dataSource(dataSource).schemas(schema).target("12").load();
        try {
            previous.migrate();
            jdbcTemplate.update("""
                    INSERT INTO %s.app_user (user_id, provider, provider_subject, created_at, updated_at)
                    VALUES ('prior-user', 'google', 'prior-subject', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """.formatted(schema));
            jdbcTemplate.update("""
                    INSERT INTO %s.analysis_input_snapshot (
                        snapshot_id, user_id, resume_text, jd_input_type, jd_text, created_at
                    ) VALUES ('prior-snapshot', 'prior-user', '가짜 이력서', 'TEXT', '가짜 공고', CURRENT_TIMESTAMP)
                    """.formatted(schema));
            jdbcTemplate.update("""
                    INSERT INTO %s.analysis_history (history_id, user_id, snapshot_id, status, created_at, updated_at)
                    VALUES ('prior-history', 'prior-user', 'prior-snapshot', 'SUCCEEDED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """.formatted(schema));
            jdbcTemplate.update("""
                    INSERT INTO %s.analysis_feedback (feedback_id, history_id, user_id, rating, created_at, updated_at)
                    VALUES ('prior-feedback', 'prior-history', 'prior-user', 'HELPFUL', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """.formatted(schema));
            jdbcTemplate.update("""
                    INSERT INTO %s.ai_usage_ledger (
                        usage_id, user_id, usage_date, history_id, endpoint, daily_limit, used_count, status,
                        created_at, updated_at
                    ) VALUES ('prior-usage', 'prior-user', CURRENT_DATE, 'prior-history', '/api/analysis', 5, 1,
                        'SUCCEEDED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """.formatted(schema));
            List<String> tablesBefore = tableNames(schema);

            assertThat(current.migrate().migrationsExecuted).isEqualTo(1);

            List<String> expectedTables = new ArrayList<>(tablesBefore);
            assertThat(expectedTables.removeAll(
                    List.of("analysis_feedback", "analysis_history", "analysis_input_snapshot"))).isTrue();
            assertThat(tableNames(schema)).containsExactlyElementsOf(expectedTables);
            assertThat(tablesBefore).hasSize(expectedTables.size() + 3);
            assertThat(count("SELECT COUNT(*) FROM " + schema + ".app_user")).isEqualTo(1);
            assertThat(count("SELECT COUNT(*) FROM " + schema + ".ai_usage_ledger")).isEqualTo(1);
            assertThat(current.migrate().migrationsExecuted).isZero();
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    /** 배포를 되돌리면 이전 버전이 모르는 migration 이력이 DB에 남는다. 그래도 기동 시 migrate가 실패하지 않아야 한다. */
    @Test
    void startsOnSchemaMigratedByNewerRelease() {
        String schema = "newer_release_" + UUID.randomUUID().toString().replace("-", "");
        Flyway release = Flyway.configure()
                .configuration(flyway.getConfiguration()).schemas(schema).defaultSchema(schema).load();
        try {
            release.migrate();
            jdbcTemplate.update("""
                    INSERT INTO %s.flyway_schema_history (
                        installed_rank, version, description, type, script, checksum, installed_by, execution_time, success
                    ) VALUES (9999, '9999', 'newer release', 'SQL', 'V9999__newer_release.sql', 1, 'test', 1, TRUE)
                    """.formatted(schema));

            assertThat(release.migrate().migrationsExecuted).isZero();
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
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

    /**
     * 인박스 키·추천 공고 저장은 TIMESTAMP 컬럼에 시각을 바인딩한다. H2만 쓰던 때는
     * {@code java.time.Instant}를 그대로 넘겨도 통과했지만 PgJDBC는 그 값의 SQL 타입을
     * 추론하지 못해 프로덕션에서 500을 냈다. 이 테스트는 실제 PostgreSQL 바인딩 경로를 지난다.
     */
    @Test
    @Transactional
    void agentInboxRepositoriesBindTimestampsOnPostgres() {
        String userId = UUID.randomUUID().toString();
        jdbcTemplate.update("""
                INSERT INTO app_user (user_id, provider, provider_subject, created_at, updated_at)
                VALUES (?, 'google', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, userId, userId);

        Instant before = Instant.now().minusSeconds(5);
        String keyHash = "hash-" + userId;

        AgentInboxKey issued = agentInboxKeyRepository.insert(userId, keyHash, "jdsnack-abcd");
        assertThat(issued.createdAt()).isAfter(before);
        assertThat(issued.lastUsedAt()).isNull();

        agentInboxKeyRepository.touchLastUsed(issued.id());
        assertThat(agentInboxKeyRepository.findActiveByHash(keyHash).orElseThrow().lastUsedAt())
                .isNotNull();

        assertThat(agentInboxKeyRepository.revokeAllByUserId(userId)).isEqualTo(1);
        assertThat(agentInboxKeyRepository.findActiveByUserId(userId)).isEmpty();

        String sourceUrl = "https://example.com/jobs/" + userId;
        AgentJobPosting created = agentJobPostingRepository.insert(userId, draft(
                "테스트 에이전트", "백엔드 신입 채용", "JDSnack", sourceUrl, "2026-12-31", "설명"
        ));
        assertThat(created.status()).isEqualTo(AgentJobPostingStatus.NEW);
        assertThat(created.createdAt()).isAfter(before);
        assertThat(created.importedAt()).isNull();

        AgentJobPosting refreshed = agentJobPostingRepository.update(created, draft(
                "테스트 에이전트", "백엔드 신입 채용(수정)", "JDSnack", sourceUrl, "2026-12-31", "설명"
        ));
        assertThat(refreshed.title()).isEqualTo("백엔드 신입 채용(수정)");
        assertThat(refreshed.agentName()).isEqualTo("테스트 에이전트");

        AgentJobPosting imported = agentJobPostingRepository.markImported(created.id(), userId).orElseThrow();
        assertThat(imported.isImported()).isTrue();
        assertThat(imported.importedAt()).isNotNull();

        assertThat(agentJobPostingRepository.deleteByIdAndUserId(created.id(), userId)).isTrue();
    }

    private void assertMigrationHistory() {
        List<String> versions = jdbcTemplate.queryForList(
                "SELECT version FROM flyway_schema_history WHERE success = TRUE ORDER BY installed_rank",
                String.class
        );

        assertThat(versions).containsExactly("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "10.1", "11", "12");
    }

    /** 저장 계층에 넘기는 값. 상세 항목과 마감일 해석은 서비스가 채우지만, 바인딩 경로만 확인하려고 여기서 만든다. */
    private static AgentJobPostingDraft draft(
            String agentName, String title, String companyName, String sourceUrl, String deadline, String description
    ) {
        return new AgentJobPostingDraft(
                agentName, title, companyName, sourceUrl, deadline,
                deadline == null ? null : LocalDate.parse(deadline),
                null, null, null, List.of(), List.of(), List.of(), List.of(), description
        );
    }

    private List<String> tableNames(String schema) {
        return jdbcTemplate.queryForList(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name",
                String.class, schema);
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
