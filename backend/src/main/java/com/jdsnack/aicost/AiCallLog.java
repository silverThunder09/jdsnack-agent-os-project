package com.jdsnack.aicost;

import java.math.BigDecimal;
import java.time.Instant;

/** ai_call_log 1행. 숫자·식별 메타데이터만 담고 프롬프트·응답 본문은 두지 않는다. */
public record AiCallLog(
        String callId,
        String userId,
        AiCallFeature feature,
        String modelName,
        String promptVersion,
        AiCallUsage usage,
        int latencyMs,
        AiCallStatus status,
        String failureCode,
        Integer httpStatus,
        BigDecimal estimatedCostUsd,
        Instant createdAt
) {
}
