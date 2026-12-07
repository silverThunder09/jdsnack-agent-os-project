package com.jdsnack.coverletter;

/** 검증을 마친 자기소개서 문항과 글자 수 제한. */
public record CoverLetterQuestion(
        String text,
        int maxLength
) {
}
