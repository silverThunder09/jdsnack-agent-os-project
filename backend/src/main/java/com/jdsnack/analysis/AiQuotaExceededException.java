package com.jdsnack.analysis;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;

import java.util.Map;

public class AiQuotaExceededException extends ApiException {

    AiQuotaExceededException(AiQuotaType quotaType, AiUsageReservation reservation) {
        super(ErrorCode.AI_QUOTA_EXCEEDED, metadata(quotaType, reservation));
    }

    private static Map<String, Object> metadata(AiQuotaType quotaType, AiUsageReservation reservation) {
        return Map.of(
                "quotaType", quotaType.name(),
                "retryAfter", reservation.retryAfterSeconds(),
                "limit", reservation.limit(),
                "remaining", reservation.remaining(),
                "resetAt", reservation.resetAt().toString()
        );
    }
}
