-- 외부 AI 에이전트가 보낸 채용 공고를 사용자별로 모아 두는 추천함(#506).
-- 사용자 한 명에게 활성 키 하나만 두며, 키 원문 대신 SHA-256 해시만 저장한다.
CREATE TABLE agent_inbox_key (
    key_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    key_hash VARCHAR(64) NOT NULL,
    key_prefix VARCHAR(16) NOT NULL,
    created_at TIMESTAMP NOT NULL,
    last_used_at TIMESTAMP,
    revoked_at TIMESTAMP,
    CONSTRAINT uq_agent_inbox_key_hash UNIQUE (key_hash),
    CONSTRAINT fk_agent_inbox_key_user
        FOREIGN KEY (user_id) REFERENCES app_user(user_id) ON DELETE CASCADE
);

CREATE INDEX idx_agent_inbox_key_user
    ON agent_inbox_key (user_id);

CREATE TABLE agent_job_posting (
    posting_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    agent_name VARCHAR(64) NOT NULL,
    title VARCHAR(300) NOT NULL,
    company_name VARCHAR(200),
    source_url VARCHAR(512) NOT NULL,
    deadline VARCHAR(64),
    description TEXT,
    status VARCHAR(16) NOT NULL,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL,
    imported_at TIMESTAMP,
    CONSTRAINT uq_agent_job_posting_user_url UNIQUE (user_id, source_url),
    CONSTRAINT ck_agent_job_posting_status CHECK (status IN ('NEW', 'IMPORTED')),
    CONSTRAINT fk_agent_job_posting_user
        FOREIGN KEY (user_id) REFERENCES app_user(user_id) ON DELETE CASCADE
);

CREATE INDEX idx_agent_job_posting_user_created
    ON agent_job_posting (user_id, created_at);
