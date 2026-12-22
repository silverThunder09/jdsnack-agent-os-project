package com.jdsnack.jd;

import com.jdsnack.common.ErrorCode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.TimeUnit;

@Service
class JdFetchLogRecorder {
    private static final Logger log = LoggerFactory.getLogger(JdFetchLogRecorder.class);
    private final JdFetchLogRepository repository;

    JdFetchLogRecorder(JdFetchLogRepository repository) {
        this.repository = repository;
    }

    void record(String siteHost, ErrorCode failureCode, String fetchMode, long startedAt) {
        long durationMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt);
        var event = new JdFetchLog(siteHost, failureCode, fetchMode, durationMs,
                Instant.now().truncatedTo(ChronoUnit.MICROS));
        try {
            repository.insert(event);
        } catch (RuntimeException exception) {
            log.warn("JD fetch outcome could not be recorded");
        }
    }
}
