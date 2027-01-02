package com.jdsnack.agentinbox;

import db.migration.V10_1__backfill_deadline_date;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.configuration.Configuration;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Connection;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * V10·V10.1 마이그레이션 확인. 상세 칸이 생기고, 기존 행의 마감일이 인입과 같은 규칙으로 채워진다.
 */
@SpringBootTest
class AgentInboxMigrationTest {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private Flyway flyway;

    @Test
    void detailColumnsAndDeadlineIndexExist() {
        List<String> columns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'agent_job_posting'",
                String.class
        );

        assertThat(columns).contains(
                "LOCATION", "CAREER", "EMPLOYMENT_TYPE",
                "DUTIES_JSON", "REQUIREMENTS_JSON", "PREFERRED_JSON", "TECH_STACK_JSON",
                "DEADLINE_DATE"
        );
        assertThat(Arrays.stream(flyway.info().applied())
                .map(info -> info.getVersion().getVersion())
                .toList()).endsWith("10", "10.1", "11", "12");
    }

    /** 기존 행은 그 공고를 받은 해를 기준으로 마감일을 읽는다. 연말 아래해 초 마감도 같은 규칙을 따른다. */
    @Test
    void backfillsExistingRowsWithTheSameDeadlineRule() throws Exception {
        String userId = createUser();
        String dotted = insertLegacyPosting(userId, "기존 점 표기", "2026.12.22", "2026-03-05 09:00:00");
        String shortForm = insertLegacyPosting(userId, "기존 짧은 표기", "12/22", "2025-11-30 09:00:00");
        String always = insertLegacyPosting(userId, "기존 상시", "상시", "2026-03-05 09:00:00");
        String yearEnd = insertLegacyPosting(userId, "연말에 받은 다음 해 초 마감", "1/2", "2026-12-31 09:00:00");

        runBackfill();

        assertThat(deadlineDateOf(dotted)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(deadlineDateOf(shortForm)).isEqualTo(LocalDate.of(2025, 12, 22));
        assertThat(deadlineDateOf(always)).isNull();
        assertThat(deadlineDateOf(yearEnd)).isEqualTo(LocalDate.of(2027, 1, 2));
    }

    private void runBackfill() {
        jdbcTemplate.execute((org.springframework.jdbc.core.ConnectionCallback<Void>) connection -> {
            try {
                new V10_1__backfill_deadline_date().migrate(new Context() {
                    @Override
                    public Configuration getConfiguration() {
                        throw new UnsupportedOperationException("configuration is not used by the backfill");
                    }

                    @Override
                    public Connection getConnection() {
                        return connection;
                    }
                });
            } catch (Exception exception) {
                throw new IllegalStateException("백필 마이그레이션 실행 실패", exception);
            }
            return null;
        });
    }

    private LocalDate deadlineDateOf(String postingId) {
        java.sql.Date date = jdbcTemplate.queryForObject(
                "SELECT deadline_date FROM agent_job_posting WHERE posting_id = ?", java.sql.Date.class, postingId
        );
        return date == null ? null : date.toLocalDate();
    }

    private String insertLegacyPosting(String userId, String title, String deadline, String createdAt) {
        String postingId = UUID.randomUUID().toString();
        jdbcTemplate.update(
                """
                        INSERT INTO agent_job_posting (
                            posting_id, user_id, agent_name, title, company_name, source_url, deadline,
                            description, status, created_at, updated_at
                        ) VALUES (?, ?, '피클', ?, 'JDSnack', ?, ?, '설명', 'NEW', ?, ?)
                        """,
                postingId,
                userId,
                title,
                "https://example.com/jobs/" + postingId,
                deadline,
                java.sql.Timestamp.valueOf(createdAt),
                java.sql.Timestamp.valueOf(createdAt)
        );
        return postingId;
    }

    private String createUser() {
        String id = UUID.randomUUID().toString();
        jdbcTemplate.update(
                "INSERT INTO app_user (user_id, provider, provider_subject, created_at, updated_at) "
                        + "VALUES (?, 'google', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                id,
                "subject-" + id
        );
        return id;
    }
}
