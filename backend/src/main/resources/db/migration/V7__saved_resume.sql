CREATE TABLE saved_resume (
    resume_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES app_user(user_id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    resume_text TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_saved_resume_user_created ON saved_resume (user_id, created_at);
