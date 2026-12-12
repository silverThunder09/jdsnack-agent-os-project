ALTER TABLE ai_usage_quota ADD COLUMN quota_type VARCHAR(32) NOT NULL DEFAULT 'ANALYSIS';
ALTER TABLE ai_usage_quota DROP CONSTRAINT pk_ai_usage_quota;
ALTER TABLE ai_usage_quota ADD CONSTRAINT pk_ai_usage_quota PRIMARY KEY (user_id, usage_date, quota_type);
