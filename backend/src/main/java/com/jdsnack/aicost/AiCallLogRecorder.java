package com.jdsnack.aicost;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

/**
 * Gemini 호출 로그 기록기. 기록 실패는 경고 로그만 남기고 호출 결과에 영향을 주지 않는다(REQ-03).
 */
@Component
public class AiCallLogRecorder {

    private static final Logger log = LoggerFactory.getLogger(AiCallLogRecorder.class);
    private static final AiCallLogRecorder DISABLED = new AiCallLogRecorder(null, null, Clock.systemUTC());

    private final AiCallLogRepository repository;
    private final AiCostCalculator costCalculator;
    private final Clock clock;

    @Autowired
    public AiCallLogRecorder(AiCallLogRepository repository, AiCostCalculator costCalculator) {
        this(repository, costCalculator, Clock.systemUTC());
    }

    AiCallLogRecorder(AiCallLogRepository repository, AiCostCalculator costCalculator, Clock clock) {
        this.repository = repository;
        this.costCalculator = costCalculator;
        this.clock = clock;
    }

    /** 스프링 밖에서 provider를 만들 때 쓰는 아무것도 기록하지 않는 기록기. */
    public static AiCallLogRecorder disabled() {
        return DISABLED;
    }

    public AiCallTracker start(AiCallFeature feature, String model, String promptVersion) {
        return new AiCallTracker(this, feature, model, promptVersion, AiCallLogUserContext.safeCurrentUserId(), now());
    }

    Instant now() {
        return clock.instant();
    }

    void write(AiCallTracker.AiCallRecord record) {
        if (repository == null) {
            return;
        }
        try {
            repository.insert(new AiCallLog(
                    UUID.randomUUID().toString(),
                    record.userId(),
                    record.feature(),
                    record.model(),
                    record.promptVersion(),
                    record.usage(),
                    record.latencyMs(),
                    record.status(),
                    record.failureCode(),
                    record.httpStatus(),
                    costCalculator == null ? null : costCalculator.estimateUsd(record.model(), record.usage()),
                    record.createdAt()
            ));
        } catch (RuntimeException exception) {
            log.warn("AI 호출 로그 저장 실패: feature={} status={} error={}",
                    record.feature(), record.status(), exception.getClass().getSimpleName());
        }
    }
}
