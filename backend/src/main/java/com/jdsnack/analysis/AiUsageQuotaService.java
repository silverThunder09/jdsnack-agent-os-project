package com.jdsnack.analysis;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;

@Service
public class AiUsageQuotaService {
    public static final ZoneId SERVICE_ZONE = ZoneId.of("Asia/Seoul");

    private final AiUsageQuotaRepository repository;
    private final int analysisDailyLimit;
    private final int interviewDailyLimit;
    private final int jdOcrDailyLimit;
    private final Clock clock;

    @Autowired
    public AiUsageQuotaService(AiUsageQuotaRepository repository,
                               @Value("${jdsnack.ai.usage.daily-limit}") int analysisDailyLimit,
                               @Value("${jdsnack.ai.usage.interview-daily-limit}") int interviewDailyLimit,
                               @Value("${jdsnack.ai.usage.jd-ocr-daily-limit}") int jdOcrDailyLimit) {
        this(repository, analysisDailyLimit, interviewDailyLimit, jdOcrDailyLimit, Clock.systemUTC());
    }

    AiUsageQuotaService(AiUsageQuotaRepository repository, int analysisDailyLimit, int interviewDailyLimit,
                        int jdOcrDailyLimit, Clock clock) {
        this.repository = repository;
        this.analysisDailyLimit = analysisDailyLimit;
        this.interviewDailyLimit = interviewDailyLimit;
        this.jdOcrDailyLimit = jdOcrDailyLimit;
        this.clock = clock;
    }

    public void reserveAnalysis(String userId, String endpoint) {
        reserve(userId, endpoint, AiQuotaType.ANALYSIS, analysisDailyLimit);
    }

    public int analysisDailyLimit() {
        return analysisDailyLimit;
    }

    /** 서울 날짜 기준으로 오늘 남은 분석 횟수. 한도 설정을 줄여 이미 넘었으면 0이다. */
    public int remainingAnalysisCount(String userId) {
        LocalDate today = LocalDate.now(clock.withZone(SERVICE_ZONE));
        return Math.max(0, analysisDailyLimit - repository.usedCount(userId, today, AiQuotaType.ANALYSIS));
    }

    public void reserveInterview(String userId, String endpoint) {
        reserve(userId, endpoint, AiQuotaType.INTERVIEW, interviewDailyLimit);
    }

    public void reserveJdOcr(String userId) {
        reserve(userId, "/api/jd/fetch", AiQuotaType.JD_OCR, jdOcrDailyLimit);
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
