package com.jdsnack.gemini;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * {@code generateContent} 요청의 {@code generationConfig} 중 추론 설정만 담는다.
 *
 * <p>{@code thinkingLevel}은 Gemini 3 이후 모델에서만 받는다. Gemini 2.5 이전 모델에 이 파라미터를 보내면
 * 요청이 오류가 되므로, 모델 이름으로 지원 여부를 먼저 확인하고 지원하지 않으면 {@code generationConfig} 자체를
 * 보내지 않는다({@link #forModel(String, ThinkingLevel)}이 null을 돌려준다).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record GeminiGenerationConfig(ThinkingConfig thinkingConfig) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ThinkingConfig(String thinkingLevel) {
    }

    private static final String[] THINKING_LEVEL_MODELS = {"gemini-3", "gemini-4"};

    public static GeminiGenerationConfig forModel(String model, ThinkingLevel level) {
        if (level == null || model == null || !supportsThinkingLevel(model)) {
            return null;
        }
        // Gemini 4는 minimal을 400으로 거부한다. 다른 모델용 설정이 그대로 들어와도 요청이 실패하지 않도록
        // 가장 낮은 지원 수준인 low로 내린다.
        ThinkingLevel effective = level == ThinkingLevel.MINIMAL && model.trim().toLowerCase(java.util.Locale.ROOT).startsWith("gemini-4")
                ? ThinkingLevel.LOW
                : level;
        return new GeminiGenerationConfig(new ThinkingConfig(effective.apiValue()));
    }

    /** {@code thinkingLevel}을 받는 모델인지 확인한다. Gemini 3·4 계열만 지원한다. */
    public static boolean supportsThinkingLevel(String model) {
        String normalized = model.trim().toLowerCase(java.util.Locale.ROOT);
        for (String prefix : THINKING_LEVEL_MODELS) {
            if (normalized.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }
}
