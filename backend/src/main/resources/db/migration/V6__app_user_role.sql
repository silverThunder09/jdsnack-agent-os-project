-- 관리자 권한(#263). 기본 USER이며 관리자 부여는 운영 DB에서 직접 수행한다:
--   UPDATE app_user SET role = 'ADMIN' WHERE user_id = '<id>';
-- H2 호환을 위해 PostgreSQL 네이티브 enum 대신 VARCHAR + CHECK를 쓴다.
ALTER TABLE app_user ADD COLUMN role VARCHAR(16) DEFAULT 'USER' NOT NULL;
ALTER TABLE app_user ADD CONSTRAINT ck_app_user_role CHECK (role IN ('USER', 'ADMIN'));
