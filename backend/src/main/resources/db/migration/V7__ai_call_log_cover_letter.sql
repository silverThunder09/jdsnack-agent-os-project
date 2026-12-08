-- 자기소개서 초안(#310) 호출을 별도 기능 유형으로 집계한다. 문항·이력서·초안 본문은 저장하지 않는다.
ALTER TABLE ai_call_log DROP CONSTRAINT ck_ai_call_log_feature;
ALTER TABLE ai_call_log ADD CONSTRAINT ck_ai_call_log_feature
    CHECK (feature IN ('DIAGNOSIS', 'MATCH', 'SENTENCE', 'INTERVIEW', 'JD_OCR', 'COVER_LETTER'));
