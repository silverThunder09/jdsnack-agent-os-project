package com.jdsnack.gemini;

import java.util.Locale;

/**
 * generateContent 요청에 쓰는 추론 수준. Gemini 3 이후 모델은 {@code generationConfig.thinkingConfig.thinkingLevel}로
 * 추론 깊이를 정하고, 모델마다 최저 지원 수준이 다르다(Gemini 4는 {@code minimal}을 400으로 거부한다).
 * 값은 설정에서 소문자·대문자 모두 받아들이고, 모르는 값이나 빈 값은 "설정하지 않음"으로 본다.
 */
public enum ThinkingLevel {
    MINIMAL,
    LOW,
    MEDIUM,
    HIGH,
    XHIGH;

    /** 설정 문자열을 해석한다. 빈 값이나 지원하지 않는 값이면 null(thinkingConfig를 보내지 않음)이다. */
    public static ThinkingLevel from(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.trim().toUpperCase(Locale.ROOT);
        for (ThinkingLevel level : values()) {
            if (level.name().equals(normalized)) {
                return level;
            }
        }
        return null;
    }

    /** 요청 본문에 싣는 값. Gemini REST 예제와 같이 소문자를 쓴다. */
    public String apiValue() {
        return name().toLowerCase(Locale.ROOT);
    }
}
