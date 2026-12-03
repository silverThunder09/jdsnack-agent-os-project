package com.jdsnack.aicost;

import com.fasterxml.jackson.databind.JsonNode;

/** Gemini 응답 {@code usageMetadata}의 토큰 수. 값이 없으면 null이다. */
public record AiCallUsage(Integer promptTokens, Integer outputTokens, Integer thinkingTokens, Integer cachedTokens) {

    public static final AiCallUsage EMPTY = new AiCallUsage(null, null, null, null);

    static AiCallUsage from(JsonNode root) {
        JsonNode usage = root == null ? null : root.path("usageMetadata");
        if (usage == null || !usage.isObject()) {
            return EMPTY;
        }
        return new AiCallUsage(
                count(usage, "promptTokenCount"),
                count(usage, "candidatesTokenCount"),
                count(usage, "thoughtsTokenCount"),
                count(usage, "cachedContentTokenCount")
        );
    }

    private static Integer count(JsonNode usage, String field) {
        JsonNode value = usage.path(field);
        return value.canConvertToInt() ? value.asInt() : null;
    }
}
