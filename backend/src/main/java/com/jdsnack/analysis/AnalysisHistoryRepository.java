package com.jdsnack.analysis;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public class AnalysisHistoryRepository {

    private final JdbcTemplate jdbcTemplate;

    public AnalysisHistoryRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<AnalysisHistory> findByIdAndUserId(String historyId, String userId) {
        return jdbcTemplate.query(
                        """
                                SELECT history_id,
                                       user_id,
                                       snapshot_id,
                                       idempotency_key,
                                       status,
                                       diagnosis_json,
                                       diagnosis_model_name,
                                       diagnosis_prompt_version,
                                       match_json,
                                       match_model_name,
                                       match_prompt_version,
                                       failure_code,
                                       failure_message,
                                       created_at,
                                       updated_at
                                FROM analysis_history
                                WHERE history_id = ? AND user_id = ?
                                """,
                        rowMapper(),
                        historyId,
                        userId
                )
                .stream()
                .findFirst();
    }

    public List<AnalysisHistory> findAllByUserId(String userId) {
        return jdbcTemplate.query(
                """
                        SELECT history_id,
                               user_id,
                               snapshot_id,
                               idempotency_key,
                               status,
                               diagnosis_json,
                               diagnosis_model_name,
                               diagnosis_prompt_version,
                               match_json,
                               match_model_name,
                               match_prompt_version,
                               failure_code,
                               failure_message,
                               created_at,
                               updated_at
                        FROM analysis_history
                        WHERE user_id = ?
                        ORDER BY created_at DESC, history_id DESC
                        """,
                rowMapper(),
                userId
        );
    }

    public boolean deleteByIdAndUserId(String historyId, String userId) {
        return jdbcTemplate.update(
                "DELETE FROM analysis_history WHERE history_id = ? AND user_id = ?",
                historyId,
                userId
        ) > 0;
    }

    private org.springframework.jdbc.core.RowMapper<AnalysisHistory> rowMapper() {
        return (resultSet, rowNum) -> new AnalysisHistory(
                resultSet.getString("history_id"),
                resultSet.getString("user_id"),
                resultSet.getString("snapshot_id"),
                resultSet.getString("idempotency_key"),
                AnalysisHistoryStatus.valueOf(resultSet.getString("status")),
                resultSet.getString("diagnosis_json"),
                resultSet.getString("diagnosis_model_name"),
                resultSet.getString("diagnosis_prompt_version"),
                resultSet.getString("match_json"),
                resultSet.getString("match_model_name"),
                resultSet.getString("match_prompt_version"),
                resultSet.getString("failure_code"),
                resultSet.getString("failure_message"),
                resultSet.getTimestamp("created_at").toInstant(),
                resultSet.getTimestamp("updated_at").toInstant()
        );
    }
}
