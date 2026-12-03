package com.jdsnack.analysis;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public class AnalysisFeedbackRepository {

    private final JdbcTemplate jdbcTemplate;

    public AnalysisFeedbackRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<AnalysisFeedback> findByHistoryIdAndUserId(String historyId, String userId) {
        return jdbcTemplate.query(
                        """
                                SELECT feedback_id,
                                       history_id,
                                       user_id,
                                       rating,
                                       comment,
                                       created_at,
                                       updated_at
                                FROM analysis_feedback
                                WHERE history_id = ? AND user_id = ?
                                """,
                        rowMapper(),
                        historyId,
                        userId
                )
                .stream()
                .findFirst();
    }

    public boolean deleteByHistoryIdAndUserId(String historyId, String userId) {
        return jdbcTemplate.update(
                "DELETE FROM analysis_feedback WHERE history_id = ? AND user_id = ?",
                historyId,
                userId
        ) > 0;
    }

    private org.springframework.jdbc.core.RowMapper<AnalysisFeedback> rowMapper() {
        return (resultSet, rowNum) -> new AnalysisFeedback(
                resultSet.getString("feedback_id"),
                resultSet.getString("history_id"),
                resultSet.getString("user_id"),
                AnalysisFeedbackRating.valueOf(resultSet.getString("rating")),
                resultSet.getString("comment"),
                resultSet.getTimestamp("created_at").toInstant(),
                resultSet.getTimestamp("updated_at").toInstant()
        );
    }
}
