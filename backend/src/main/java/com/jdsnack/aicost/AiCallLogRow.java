package com.jdsnack.aicost;

import java.math.BigDecimal;
import java.time.Instant;

/** 관리자 집계·목록용 조회 행. 본문 컬럼은 애초에 없다. */
record AiCallLogRow(
        String callId,
        String userId,
        String feature,
        String modelName,
        String promptVersion,
        Integer promptTokens,
        Integer outputTokens,
        Integer thinkingTokens,
        Integer cachedTokens,
        int latencyMs,
        String status,
        String failureCode,
        Integer httpStatus,
        BigDecimal estimatedCostUsd,
        Instant createdAt
) {

    long totalTokens() {
        return value(promptTokens) + value(outputTokens) + value(thinkingTokens);
    }

    boolean failed() {
        return AiCallStatus.FAILURE.name().equals(status);
    }

    private static long value(Integer tokens) {
        return tokens == null ? 0 : tokens;
    }
}
