package com.jdsnack.resume;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
class SavedResumeRepository {
    private final JdbcTemplate jdbc;

    SavedResumeRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    boolean lockOwner(String userId) {
        return !jdbc.queryForList(
                "SELECT user_id FROM app_user WHERE user_id = ? FOR UPDATE", String.class, userId
        ).isEmpty();
    }

    int count(String userId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM saved_resume WHERE user_id = ?", Integer.class, userId);
    }

    void insert(String userId, SavedResumeSummary resume, String text) {
        jdbc.update(
                "INSERT INTO saved_resume (resume_id, user_id, name, resume_text) VALUES (?, ?, ?, ?)",
                resume.id(), userId, resume.name(), text
        );
    }

    List<SavedResumeSummary> list(String userId) {
        return jdbc.query("""
                SELECT resume_id, name FROM saved_resume WHERE user_id = ?
                ORDER BY created_at DESC, resume_id DESC
                """, (row, index) -> new SavedResumeSummary(row.getString("resume_id"), row.getString("name")), userId);
    }

    Optional<String> findText(String userId, String resumeId) {
        return jdbc.queryForList(
                "SELECT resume_text FROM saved_resume WHERE user_id = ? AND resume_id = ?",
                String.class, userId, resumeId
        ).stream().findFirst();
    }

    boolean rename(String userId, SavedResumeSummary resume) {
        return jdbc.update(
                "UPDATE saved_resume SET name = ? WHERE user_id = ? AND resume_id = ?",
                resume.name(), userId, resume.id()
        ) > 0;
    }

    boolean delete(String userId, String resumeId) {
        return jdbc.update("DELETE FROM saved_resume WHERE user_id = ? AND resume_id = ?", userId, resumeId) > 0;
    }
}
