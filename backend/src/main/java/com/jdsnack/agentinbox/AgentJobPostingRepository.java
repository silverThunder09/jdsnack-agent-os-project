package com.jdsnack.agentinbox;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class AgentJobPostingRepository {

    private final JdbcTemplate jdbcTemplate;

    public AgentJobPostingRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<AgentJobPosting> findAllByUserId(String userId) {
        return jdbcTemplate.query(
                """
                        SELECT posting_id,
                               user_id,
                               agent_name,
                               title,
                               company_name,
                               source_url,
                               deadline,
                               description,
                               status,
                               created_at,
                               updated_at,
                               imported_at
                        FROM agent_job_posting
                        WHERE user_id = ?
                        ORDER BY created_at DESC, posting_id DESC
                        """,
                rowMapper(),
                userId
        );
    }

    public Optional<AgentJobPosting> findByIdAndUserId(String postingId, String userId) {
        return jdbcTemplate.query(
                """
                        SELECT posting_id,
                               user_id,
                               agent_name,
                               title,
                               company_name,
                               source_url,
                               deadline,
                               description,
                               status,
                               created_at,
                               updated_at,
                               imported_at
                        FROM agent_job_posting
                        WHERE posting_id = ? AND user_id = ?
                        """,
                rowMapper(),
                postingId,
                userId
        ).stream().findFirst();
    }

    public Optional<AgentJobPosting> findByUserIdAndSourceUrl(String userId, String sourceUrl) {
        return jdbcTemplate.query(
                """
                        SELECT posting_id,
                               user_id,
                               agent_name,
                               title,
                               company_name,
                               source_url,
                               deadline,
                               description,
                               status,
                               created_at,
                               updated_at,
                               imported_at
                        FROM agent_job_posting
                        WHERE user_id = ? AND source_url = ?
                        """,
                rowMapper(),
                userId,
                sourceUrl
        ).stream().findFirst();
    }

    public AgentJobPosting insert(String userId, AgentJobPostingDraft draft) {
        String postingId = UUID.randomUUID().toString();
        Timestamp now = toTimestamp(Instant.now());

        jdbcTemplate.update(
                """
                        INSERT INTO agent_job_posting (
                            posting_id, user_id, agent_name, title, company_name, source_url,
                            deadline, description, status, created_at, updated_at, imported_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
                        """,
                postingId,
                userId,
                draft.agentName() == null ? AgentJobPostingDraft.DEFAULT_AGENT_NAME : draft.agentName(),
                draft.title(),
                draft.companyName(),
                draft.sourceUrl(),
                draft.deadline(),
                draft.description(),
                AgentJobPostingStatus.NEW.name(),
                now,
                now
        );

        return findByIdAndUserId(postingId, userId).orElseThrow();
    }

    /**
     * 같은 공고를 다시 보낸 경우 요청에 담긴 값으로 갱신한다. 상태·최초 수신 시각은 유지해
     * 사용자가 이미 가져간 공고가 다시 {@code NEW}로 돌아가지 않게 하고, 요청에서 빠진 선택 값은
     * 기존 값을 유지해 이전 에이전트가 채운 정보가 지워지지 않게 한다.
     */
    public AgentJobPosting refresh(AgentJobPosting current, AgentJobPostingDraft draft) {
        jdbcTemplate.update(
                """
                        UPDATE agent_job_posting
                        SET agent_name = COALESCE(?, agent_name),
                            title = ?,
                            company_name = COALESCE(?, company_name),
                            deadline = COALESCE(?, deadline),
                            description = COALESCE(?, description),
                            updated_at = ?
                        WHERE posting_id = ? AND user_id = ?
                        """,
                draft.agentName(),
                draft.title(),
                draft.companyName(),
                draft.deadline(),
                draft.description(),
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

    public boolean deleteByIdAndUserId(String postingId, String userId) {
        return jdbcTemplate.update(
                "DELETE FROM agent_job_posting WHERE posting_id = ? AND user_id = ?",
                postingId,
                userId
        ) > 0;
    }

    /**
     * PgJDBC는 {@link Instant}를 파라미터로 받으면 SQL 타입을 추론하지 못해 예외를 던진다.
     * TIMESTAMP 컬럼에는 {@link Timestamp}로 바꿔 바인딩하고, 읽을 때는
     * {@code getTimestamp(...).toInstant()}로 되돌려 같은 시각이 유지된다.
     */
    private static Timestamp toTimestamp(Instant instant) {
        return Timestamp.from(instant);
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
