package com.jdsnack.jd;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

@Repository
class JdFetchLogRepository {
    private final JdbcTemplate jdbc;

    JdFetchLogRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    void insert(JdFetchLog event) {
        jdbc.update("""
                INSERT INTO jd_fetch_log (site_host, success, failure_code, fetch_mode, duration_ms, completed_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """, event.siteHost(), event.success(), event.success() ? null : event.failureCode().name(),
                event.fetchMode(), event.durationMs(), event.completedAt().atOffset(ZoneOffset.UTC));
    }

    List<OutcomeCount> countOutcomes(Instant from, Instant to) {
        return jdbc.query("""
                SELECT site_host, failure_code, COUNT(*) AS outcome_count
                FROM jd_fetch_log
                WHERE completed_at >= ? AND completed_at < ?
                GROUP BY site_host, failure_code
                ORDER BY site_host ASC NULLS LAST, outcome_count DESC, failure_code ASC
                """, (row, index) -> new OutcomeCount(
                row.getString("site_host"), row.getString("failure_code"), row.getLong("outcome_count")),
                from.atOffset(ZoneOffset.UTC), to.atOffset(ZoneOffset.UTC));
    }

    int deleteBefore(Instant cutoff) {
        return jdbc.update("DELETE FROM jd_fetch_log WHERE completed_at < ?", cutoff.atOffset(ZoneOffset.UTC));
    }

    record OutcomeCount(String siteHost, String failureCode, long count) {}
}
