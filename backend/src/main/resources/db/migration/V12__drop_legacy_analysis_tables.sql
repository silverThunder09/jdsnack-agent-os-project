-- 이력서 본문과 분석 결과를 저장하지 않기로 한 뒤(ADR-023) 쓰지 않는 테이블을 보관 데이터와 함께 지운다.
-- 외래 키가 가리키는 순서대로 지운다. 모르는 참조가 남아 있으면 실패하도록 CASCADE는 쓰지 않는다.
DROP TABLE analysis_feedback;
DROP TABLE analysis_history;
DROP TABLE analysis_input_snapshot;
