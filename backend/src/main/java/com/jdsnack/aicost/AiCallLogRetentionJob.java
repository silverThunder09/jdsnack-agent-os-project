package com.jdsnack.aicost;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/** 보관 기간(기본 90일)이 지난 호출 로그를 매일 지운다(REQ-09). */
@Component
public class AiCallLogRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(AiCallLogRetentionJob.class);

    private final AiCallLogRepository repository;
    private final AiCostProperties properties;
    private final Clock clock;

    @Autowired
    public AiCallLogRetentionJob(AiCallLogRepository repository, AiCostProperties properties) {
        this(repository, properties, Clock.systemUTC());
    }

    AiCallLogRetentionJob(AiCallLogRepository repository, AiCostProperties properties, Clock clock) {
        this.repository = repository;
        this.properties = properties;
        this.clock = clock;
    }

    @Scheduled(cron = "${jdsnack.ai-cost.log-retention-cron:0 30 4 * * *}", zone = "Asia/Seoul")
    public int purgeExpired() {
        Instant cutoff = clock.instant().minus(Duration.ofDays(properties.logRetentionDays()));
        try {
            int deleted = repository.deleteCreatedBefore(cutoff);
            if (deleted > 0) {
                log.info("AI 호출 로그 {}건 정리(보관 {}일)", deleted, properties.logRetentionDays());
            }
            return deleted;
        } catch (RuntimeException exception) {
            log.warn("AI 호출 로그 정리 실패: {}", exception.getClass().getSimpleName());
            return 0;
        }
    }
}
