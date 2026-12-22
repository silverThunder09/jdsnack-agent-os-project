package com.jdsnack.jd;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public record JdFetchSummary(int days, Instant from, Instant to, List<Site> sites) {
    public record Site(
            @JsonInclude(JsonInclude.Include.ALWAYS) String siteHost,
            long attemptCount,
            long successCount,
            BigDecimal successRate,
            List<FailureReason> topFailureReasons
    ) {}

    public record FailureReason(String code, long count) {}
}
