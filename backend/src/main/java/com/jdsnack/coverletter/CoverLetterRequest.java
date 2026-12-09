package com.jdsnack.coverletter;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.List;

/** 자기소개서 초안 요청. maxLength는 정수 여부를 직접 검사하려고 JSON 값 그대로 받는다. */
public record CoverLetterRequest(
        String resumeText,
        List<Question> questions
) {

    public record Question(
            String text,
            JsonNode maxLength
    ) {
    }
}
