package com.jdsnack.jd;

import com.jdsnack.common.ErrorCode;

import java.time.Instant;

record JdFetchLog(String siteHost, ErrorCode failureCode, String fetchMode, long durationMs, Instant completedAt) {
    boolean success() {
        return failureCode == null;
    }
}
