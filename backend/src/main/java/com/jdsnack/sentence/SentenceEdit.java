package com.jdsnack.sentence;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * 고칠 문장 하나. 빈칸이 없고 이력서에서 확인되지 않은 말이 없으면 뒤의 두 필드는 응답에서 빠진다.
 *
 * @param unverifiedWords 이력서에서 찾지 못한 우리말 표현. 막지 않고 사용자에게 알리기만 한다.
 */
public record SentenceEdit(
        String original,
        String improved,
        String reason,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<SentenceBlank> blanks,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) List<String> unverifiedWords
) {
    public SentenceEdit(String original, String improved, String reason) {
        this(original, improved, reason, List.of(), List.of());
    }
}
