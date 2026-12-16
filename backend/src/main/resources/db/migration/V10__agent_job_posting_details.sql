-- 에이전트 추천함 공고를 항목별로 보여 주고 마감일을 정렬·정리할 수 있게 상세 칸과 마감일을 추가한다(#510).
-- 목록 API는 description과 이 상세 칸을 싣지 않고, 상세 API가 저장된 값을 그대로 돌려준다.
-- 목록 항목 배열(duties·requirements·preferred·tech_stack)은 JSON 배열 문자열로 한 칸에 저장한다.
ALTER TABLE agent_job_posting ADD COLUMN location VARCHAR(200);
ALTER TABLE agent_job_posting ADD COLUMN career VARCHAR(200);
ALTER TABLE agent_job_posting ADD COLUMN employment_type VARCHAR(100);
ALTER TABLE agent_job_posting ADD COLUMN duties_json TEXT;
ALTER TABLE agent_job_posting ADD COLUMN requirements_json TEXT;
ALTER TABLE agent_job_posting ADD COLUMN preferred_json TEXT;
ALTER TABLE agent_job_posting ADD COLUMN tech_stack_json TEXT;
ALTER TABLE agent_job_posting ADD COLUMN deadline_date DATE;

-- 마감 지난 공고 정리와 마감순 정렬은 사용자 범위에서 deadline_date로 훑는다.
CREATE INDEX idx_agent_job_posting_user_deadline
    ON agent_job_posting (user_id, deadline_date);
