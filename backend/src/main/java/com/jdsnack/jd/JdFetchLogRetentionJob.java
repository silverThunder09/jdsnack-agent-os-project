package com.jdsnack.jd;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.temporal.ChronoUnit;

@Component
class JdFetchLogRetentionJob {
    static final int RETENTION_DAYS = 90;
    private final JdFetchLogRepository repository;
    private final Clock clock;

    @Autowired
    JdFetchLogRetentionJob(JdFetchLogRepository repository) {
        this(repository, Clock.systemUTC());
    }

    JdFetchLogRetentionJob(JdFetchLogRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    @Scheduled(cron = "0 0 19 * * *", zone = "UTC")
    void purgeExpired() {
        repository.deleteBefore(clock.instant().truncatedTo(ChronoUnit.MICROS).minus(RETENTION_DAYS, ChronoUnit.DAYS));
    }
}
