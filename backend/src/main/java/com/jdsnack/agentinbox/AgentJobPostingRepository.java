package com.jdsnack.agentinbox;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class AgentJobPostingRepository {

    private static final String COLUMNS = """
            posting_id,
            user_id,
            agent_name,
            title,
            company_name,
            source_url,
            deadline,
            deadline_date,
            location,
            career,
            employment_type,
            duties_json,
            requirements_json,
            preferred_json,
            tech_stack_json,
            description,
            status,
            created_at,
            updated_at,
            imported_at
            """;

    private static final String LIKE_ESCAPE = "\\";

    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public AgentJobPostingRepository(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
    }

    /**
     * 사용자의 공고를 최신 수신 순서로 {@code limit}건 읽는다. 서비스가 다음 페이지 여부를 알 수 있게
     * 한 건 더 요청한다.
     */
    public List<AgentJobPosting> findPage(String userId, AgentPostingListQuery query, int limit) {
        StringBuilder sql = new StringBuilder("SELECT ").append(COLUMNS)
                .append(" FROM agent_job_posting WHERE user_id = ?");
        List<Object> params = new ArrayList<>();
        params.add(userId);

        if (query.status() != null) {
            sql.append(" AND status = ?");
            params.add(query.status().name());
        }
        if (query.q() != null) {
            sql.append(" AND (LOWER(title) LIKE ? ESCAPE '").append(LIKE_ESCAPE).append("'")
                    .append(" OR LOWER(COALESCE(company_name, '')) LIKE ? ESCAPE '").append(LIKE_ESCAPE).append("')");
            String pattern = "%" + escapeLike(query.q().toLowerCase()) + "%";
            params.add(pattern);
            params.add(pattern);
        }
        if (query.cursor() != null) {
            sql.append(" AND (created_at < ? OR (created_at = ? AND posting_id < ?))");
            Timestamp cursorTime = toTimestamp(query.cursor().createdAt());
            params.add(cursorTime);
            params.add(cursorTime);
            params.add(query.cursor().postingId());
        }
        sql.append(" ORDER BY created_at DESC, posting_id DESC LIMIT ?");
        params.add(limit);

        return jdbcTemplate.query(sql.toString(), rowMapper(), params.toArray());
    }

    /** 필터와 관계없이 사용자 전체 공고를 세어 탭 개수와 정리 대상 수를 만든다. */
    public AgentPostingSummary summarize(String userId, LocalDate today) {
        return jdbcTemplate.queryForObject(
                """
                        SELECT COUNT(*) AS total,
                               COALESCE(SUM(CASE WHEN status = 'NEW' THEN 1 ELSE 0 END), 0) AS new_count,
                               COALESCE(SUM(CASE WHEN status = 'IMPORTED' THEN 1 ELSE 0 END), 0) AS imported_count,
                               COALESCE(SUM(CASE WHEN deadline_date IS NOT NULL AND deadline_date < ? THEN 1 ELSE 0 END), 0)
                                   AS expired_count
                        FROM agent_job_posting
                        WHERE user_id = ?
                        """,
                (resultSet, rowNum) -> new AgentPostingSummary(
                        resultSet.getInt("total"),
                        resultSet.getInt("new_count"),
                        resultSet.getInt("imported_count"),
                        resultSet.getInt("expired_count")
                ),
                Date.valueOf(today),
                userId
        );
    }

    public Optional<AgentJobPosting> findByIdAndUserId(String postingId, String userId) {
        return jdbcTemplate.query(
                "SELECT " + COLUMNS + " FROM agent_job_posting WHERE posting_id = ? AND user_id = ?",
                rowMapper(),
                postingId,
                userId
        ).stream().findFirst();
    }

    public Optional<AgentJobPosting> findByUserIdAndSourceUrl(String userId, String sourceUrl) {
        return jdbcTemplate.query(
                "SELECT " + COLUMNS + " FROM agent_job_posting WHERE user_id = ? AND source_url = ?",
                rowMapper(),
                userId,
                sourceUrl
        ).stream().findFirst();
    }

    /**
     * 고른 공고 중 이 사용자의 것이 몇 건인지 센다. 여러 건 처리 전에 소유 범위를 확인하는 데 쓴다.
     */
    public int countOwned(List<String> postingIds, String userId) {
        if (postingIds.isEmpty()) {
            return 0;
        }
        List<Object> params = new ArrayList<>();
        params.add(userId);
        params.addAll(postingIds);
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_job_posting WHERE user_id = ? AND posting_id IN ("
                        + placeholders(postingIds.size()) + ")",
                Integer.class,
                params.toArray()
        );
        return count == null ? 0 : count;
    }

    public AgentJobPosting insert(String userId, AgentJobPostingDraft draft) {
        String postingId = UUID.randomUUID().toString();
        Timestamp now = toTimestamp(Instant.now());

        jdbcTemplate.update(
                """
                        INSERT INTO agent_job_posting (
                            posting_id, user_id, agent_name, title, company_name, source_url,
                            deadline, deadline_date, location, career, employment_type,
                            duties_json, requirements_json, preferred_json, tech_stack_json,
                            description, status, created_at, updated_at, imported_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
                        """,
                postingId,
                userId,
                draft.agentName() == null ? AgentJobPostingDraft.DEFAULT_AGENT_NAME : draft.agentName(),
                draft.title(),
                draft.companyName(),
                draft.sourceUrl(),
                draft.deadline(),
                toDate(draft.deadlineDate()),
                draft.location(),
                draft.career(),
                draft.employmentType(),
                AgentPostingItems.toJson(objectMapper, draft.duties()),
                AgentPostingItems.toJson(objectMapper, draft.requirements()),
                AgentPostingItems.toJson(objectMapper, draft.preferred()),
                AgentPostingItems.toJson(objectMapper, draft.techStack()),
                draft.description(),
                AgentJobPostingStatus.NEW.name(),
                now,
                now
        );

        return findByIdAndUserId(postingId, userId).orElseThrow();
    }

    /**
     * 같은 공고를 다시 받았을 때 병합을 마친 값으로 갱신한다. 상태와 최초 수신 시각, 가져간 시각은
     * 바꾸지 않아 이미 가져간 공고가 다시 {@code NEW}로 돌아가지 않는다.
     */
    public AgentJobPosting update(AgentJobPosting current, AgentJobPostingDraft merged) {
        jdbcTemplate.update(
                """
                        UPDATE agent_job_posting
                        SET agent_name = ?,
                            title = ?,
                            company_name = ?,
                            deadline = ?,
                            deadline_date = ?,
                            location = ?,
                            career = ?,
                            employment_type = ?,
                            duties_json = ?,
                            requirements_json = ?,
                            preferred_json = ?,
                            tech_stack_json = ?,
                            description = ?,
                            updated_at = ?
                        WHERE posting_id = ? AND user_id = ?
                        """,
                merged.agentName(),
                merged.title(),
                merged.companyName(),
                merged.deadline(),
                toDate(merged.deadlineDate()),
                merged.location(),
                merged.career(),
                merged.employmentType(),
                AgentPostingItems.toJson(objectMapper, merged.duties()),
                AgentPostingItems.toJson(objectMapper, merged.requirements()),
                AgentPostingItems.toJson(objectMapper, merged.preferred()),
                AgentPostingItems.toJson(objectMapper, merged.techStack()),
                merged.description(),
                toTimestamp(Instant.now()),
                current.id(),
                current.userId()
        );

        return findByIdAndUserId(current.id(), current.userId()).orElseThrow();
    }

    public Optional<AgentJobPosting> markImported(String postingId, String userId) {
        Timestamp now = toTimestamp(Instant.now());
        jdbcTemplate.update(
                """
                        UPDATE agent_job_posting
                        SET status = ?,
                            imported_at = COALESCE(imported_at, ?),
                            updated_at = ?
                        WHERE posting_id = ? AND user_id = ? AND status = ?
                        """,
                AgentJobPostingStatus.IMPORTED.name(),
                now,
                now,
                postingId,
                userId,
                AgentJobPostingStatus.NEW.name()
        );

        return findByIdAndUserId(postingId, userId);
    }

    /** 고른 공고를 한 번에 `분석함(IMPORTED)`으로 옮긴다. 이미 옮긴 공고의 가져간 시각은 유지한다. */
    public int markImportedAll(List<String> postingIds, String userId) {
        if (postingIds.isEmpty()) {
            return 0;
        }
        Timestamp now = toTimestamp(Instant.now());
        List<Object> params = new ArrayList<>();
        params.add(AgentJobPostingStatus.IMPORTED.name());
        params.add(now);
        params.add(now);
        params.add(userId);
        params.addAll(postingIds);
        return jdbcTemplate.update(
                """
                        UPDATE agent_job_posting
                        SET status = ?,
                            imported_at = COALESCE(imported_at, ?),
                            updated_at = ?
                        WHERE user_id = ? AND status = 'NEW' AND posting_id IN (%s)
                        """.formatted(placeholders(postingIds.size())),
                params.toArray()
        );
    }

    public boolean deleteByIdAndUserId(String postingId, String userId) {
        return jdbcTemplate.update(
                "DELETE FROM agent_job_posting WHERE posting_id = ? AND user_id = ?",
                postingId,
                userId
        ) > 0;
    }

    public int deleteAllByIds(List<String> postingIds, String userId) {
        if (postingIds.isEmpty()) {
            return 0;
        }
        List<Object> params = new ArrayList<>();
        params.add(userId);
        params.addAll(postingIds);
        return jdbcTemplate.update(
                "DELETE FROM agent_job_posting WHERE user_id = ? AND posting_id IN ("
                        + placeholders(postingIds.size()) + ")",
                params.toArray()
        );
    }

    /** 마감일이 오늘보다 앞선 공고를 한 번에 지운다. 마감일이 없는 공고는 건드리지 않는다. */
    public int deleteExpired(String userId, LocalDate today) {
        return jdbcTemplate.update(
                "DELETE FROM agent_job_posting WHERE user_id = ? AND deadline_date IS NOT NULL AND deadline_date < ?",
                userId,
                Date.valueOf(today)
        );
    }

    private static String placeholders(int count) {
        return String.join(", ", java.util.Collections.nCopies(count, "?"));
    }

    /** 검색어에 든 LIKE 와일드카드를 글자 그대로 찾도록 이스케이프한다. */
    private static String escapeLike(String value) {
        return value
                .replace(LIKE_ESCAPE, LIKE_ESCAPE + LIKE_ESCAPE)
                .replace("%", LIKE_ESCAPE + "%")
                .replace("_", LIKE_ESCAPE + "_");
    }

    /**
     * PgJDBC는 {@link Instant}를 파라미터로 받으면 SQL 타입을 추론하지 못해 예외를 던진다.
     * TIMESTAMP 컬럼에는 {@link Timestamp}로 바꿔 바인딩하고, 읽을 때는
     * {@code getTimestamp(...).toInstant()}로 되돌려 같은 시각이 유지된다.
     */
    private static Timestamp toTimestamp(Instant instant) {
        return Timestamp.from(instant);
    }

    private static Date toDate(LocalDate date) {
        return date == null ? null : Date.valueOf(date);
    }

    private RowMapper<AgentJobPosting> rowMapper() {
        return (resultSet, rowNum) -> new AgentJobPosting(
                resultSet.getString("posting_id"),
                resultSet.getString("user_id"),
                resultSet.getString("agent_name"),
                resultSet.getString("title"),
                resultSet.getString("company_name"),
                resultSet.getString("source_url"),
                resultSet.getString("deadline"),
                resultSet.getDate("deadline_date") == null
                        ? null
                        : resultSet.getDate("deadline_date").toLocalDate(),
                resultSet.getString("location"),
                resultSet.getString("career"),
                resultSet.getString("employment_type"),
                AgentPostingItems.fromJson(objectMapper, resultSet.getString("duties_json")),
                AgentPostingItems.fromJson(objectMapper, resultSet.getString("requirements_json")),
                AgentPostingItems.fromJson(objectMapper, resultSet.getString("preferred_json")),
                AgentPostingItems.fromJson(objectMapper, resultSet.getString("tech_stack_json")),
                resultSet.getString("description"),
                AgentJobPostingStatus.valueOf(resultSet.getString("status")),
                resultSet.getTimestamp("created_at").toInstant(),
                resultSet.getTimestamp("updated_at").toInstant(),
                resultSet.getTimestamp("imported_at") == null
                        ? null
                        : resultSet.getTimestamp("imported_at").toInstant()
        );
    }
}
