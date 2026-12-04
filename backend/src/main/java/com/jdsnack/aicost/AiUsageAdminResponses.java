package com.jdsnack.aicost;

import java.math.BigDecimal;
import java.util.List;

/** 관리자 AI 사용량 API 응답. 이메일·이름 등 사용자 식별 정보는 넣지 않는다(REQ-07). */
public final class AiUsageAdminResponses {

    private AiUsageAdminResponses() {
    }

    public record Summary(
            String from,
            String to,
            BigDecimal todayCostUsd,
            BigDecimal periodCostUsd,
            BigDecimal krwPerUsd,
            long callCount,
            long failureCount,
            double failureRate,
            long uncostedCallCount,
            List<FeatureUsage> byFeature,
            List<ModelUsage> byModel
    ) {
    }

    public record FeatureUsage(String feature, long callCount, BigDecimal costUsd, long totalTokens, long avgLatencyMs) {
    }

    public record ModelUsage(String model, long callCount, BigDecimal costUsd) {
    }

    public record DailyUsage(String date, long callCount, long failureCount, BigDecimal costUsd, long totalTokens) {
    }

    public record CallPage(List<CallItem> items, int page, int size, long totalCount) {
    }

    public record CallItem(
            String callId,
            String createdAt,
            String feature,
            String model,
            String promptVersion,
            Integer promptTokens,
            Integer outputTokens,
            Integer thinkingTokens,
            Integer cachedTokens,
            int latencyMs,
            String status,
            String failureCode,
            Integer httpStatus,
            BigDecimal costUsd,
            String userRef
    ) {
    }
}
