-- Gemini 호출 1건당 1행. 숫자·식별 메타데이터만 저장하고 프롬프트·응답 본문·API 키는 두지 않는다(#263).
-- user_id는 FK를 두지 않아 사용자 삭제 뒤에도 비용 집계가 남는다.
CREATE TABLE ai_call_log (
    call_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36),
    feature VARCHAR(32) NOT NULL,
    model_name VARCHAR(128) NOT NULL,
    prompt_version VARCHAR(64),
    prompt_tokens INTEGER,
    output_tokens INTEGER,
    thinking_tokens INTEGER,
    cached_tokens INTEGER,
    latency_ms INTEGER NOT NULL,
    status VARCHAR(16) NOT NULL,
    failure_code VARCHAR(64),
    http_status INTEGER,
    estimated_cost_usd NUMERIC(12, 6),
    created_at TIMESTAMP NOT NULL,
    CONSTRAINT ck_ai_call_log_feature
        CHECK (feature IN ('DIAGNOSIS', 'MATCH', 'SENTENCE', 'INTERVIEW', 'JD_OCR')),
    CONSTRAINT ck_ai_call_log_status
        CHECK (status IN ('SUCCESS', 'FAILURE'))
);
CREATE INDEX idx_ai_call_log_created_at ON ai_call_log (created_at);
CREATE INDEX idx_ai_call_log_feature_created_at ON ai_call_log (feature, created_at);
