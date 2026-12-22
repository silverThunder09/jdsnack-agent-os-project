package com.jdsnack.jd;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
class JdFetchSummaryService {
    private static final int DEFAULT_DAYS = 7;
    private static final int MAX_FAILURE_REASONS = 3;
    private final JdFetchLogRepository repository;
    private final Clock clock;

    @Autowired
    JdFetchSummaryService(JdFetchLogRepository repository) {
        this(repository, Clock.systemUTC());
    }

    JdFetchSummaryService(JdFetchLogRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    JdFetchSummary summarize(String daysParam) {
        int days = parseDays(daysParam);
        Instant to = clock.instant().truncatedTo(ChronoUnit.MICROS);
        Instant from = to.minus(days, ChronoUnit.DAYS);
        Map<String, List<JdFetchLogRepository.OutcomeCount>> byHost = new LinkedHashMap<>();
        for (var outcome : repository.countOutcomes(from, to)) {
            byHost.computeIfAbsent(outcome.siteHost(), host -> new ArrayList<>()).add(outcome);
        }
        var sites = byHost.entrySet().stream()
                .map(entry -> summarizeSite(entry.getKey(), entry.getValue()))
                .toList();
        return new JdFetchSummary(days, from, to, sites);
    }

    private int parseDays(String value) {
        if (value == null) {
            return DEFAULT_DAYS;
        }
        try {
            int days = Integer.parseInt(value);
            if (days >= 1 && days <= JdFetchLogRetentionJob.RETENTION_DAYS) {
                return days;
            }
        } catch (NumberFormatException exception) {
            throw new ApiException(ErrorCode.INVALID_REQUEST);
        }
        throw new ApiException(ErrorCode.INVALID_REQUEST);
    }

    private JdFetchSummary.Site summarizeSite(String host, List<JdFetchLogRepository.OutcomeCount> outcomes) {
        long attempts = 0;
        long successes = 0;
        List<JdFetchSummary.FailureReason> reasons = new ArrayList<>();
        for (var outcome : outcomes) {
            attempts += outcome.count();
            if (outcome.failureCode() == null) {
                successes = outcome.count();
            } else if (reasons.size() < MAX_FAILURE_REASONS) {
                reasons.add(new JdFetchSummary.FailureReason(outcome.failureCode(), outcome.count()));
            }
        }
        BigDecimal rate = BigDecimal.valueOf(successes).movePointRight(2)
                .divide(BigDecimal.valueOf(attempts), 2, RoundingMode.HALF_UP);
        return new JdFetchSummary.Site(host, attempts, successes, rate, List.copyOf(reasons));
    }
}
