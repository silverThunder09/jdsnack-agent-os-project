package com.jdsnack.analysis;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.time.ZonedDateTime;

@Service
public class AiUsageQuotaService {
    public static final ZoneId SERVICE_ZONE = ZoneId.of("Asia/Seoul");

    private final AiUsageQuotaRepository repository;
    private final int analysisDailyLimit;
    private final int legacyFeedbackDailyLimit;
    private final Clock clock;

    @Autowired
    public AiUsageQuotaService(AiUsageQuotaRepository repository,
                               @Value("${jdsnack.ai.usage.daily-limit}") int analysisDailyLimit,
                               @Value("${jdsnack.ai.usage.legacy-feedback-daily-limit:20}") int legacyFeedbackDailyLimit) {
        this(repository, analysisDailyLimit, legacyFeedbackDailyLimit, Clock.systemUTC());
    }

    AiUsageQuotaService(AiUsageQuotaRepository repository, int analysisDailyLimit, int legacyFeedbackDailyLimit,
                        Clock clock) {
        this.repository = repository;
        this.analysisDailyLimit = analysisDailyLimit;
        this.legacyFeedbackDailyLimit = legacyFeedbackDailyLimit;
        this.clock = clock;
    }

    public void reserveAnalysis(String userId, String endpoint) {
        reserve(userId, endpoint, AiQuotaType.ANALYSIS, analysisDailyLimit);
    }

    public void reserveLegacyFeedback(String userId, String endpoint) {
        reserve(userId, endpoint, AiQuotaType.LEGACY_INTERVIEW_FEEDBACK, legacyFeedbackDailyLimit);
    }

    private void reserve(String userId, String endpoint, AiQuotaType quotaType, int dailyLimit) {
        ZonedDateTime now = ZonedDateTime.now(clock.withZone(SERVICE_ZONE));
        ZonedDateTime reset = now.toLocalDate().plusDays(1).atStartOfDay(SERVICE_ZONE);
        Duration untilReset = Duration.between(now, reset);
        long retryAfter = untilReset.getSeconds() + (untilReset.getNano() == 0 ? 0 : 1);
        var usage = repository.consume(userId, now.toLocalDate(), quotaType, dailyLimit, endpoint,
                retryAfter, reset.toOffsetDateTime());
        if (!usage.reserved()) {
            throw new AiQuotaExceededException(quotaType, usage);
        }
    }
}
