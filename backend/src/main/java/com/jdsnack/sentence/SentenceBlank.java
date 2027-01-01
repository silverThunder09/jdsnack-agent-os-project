package com.jdsnack.sentence;

/** 사용자가 채울 자리. {@code improved}에서 대괄호를 포함한 {@code [안내 문구]}의 위치다(UTF-16, end 제외). */
public record SentenceBlank(int start, int end, String label) {
}
