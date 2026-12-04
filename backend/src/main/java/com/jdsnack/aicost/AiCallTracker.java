package com.jdsnack.aicost;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.common.ApiException;

import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.time.Instant;

/**
 * Gemini 호출 1건의 진행을 추적해 끝날 때 로그 1행을 남긴다.
 * 응답 본문은 토큰 수를 읽는 데만 쓰고 저장하지 않는다.
 */
public final class AiCallTracker {

    static final String TIMEOUT = "TIMEOUT";
    static final String PARSE_ERROR = "PARSE_ERROR";
    static final String REQUEST_FAILED = "GEMINI_API_REQUEST_FAILED";

    private static final ObjectMapper USAGE_READER = new ObjectMapper();

    private final AiCallLogRecorder recorder;
    private final AiCallFeature feature;
    private final String model;
    private final String promptVersion;
    private final String userId;
    private final Instant startedAt;
    private Integer httpStatus;
    private AiCallUsage usage = AiCallUsage.EMPTY;
    private boolean finished;

    AiCallTracker(
            AiCallLogRecorder recorder,
            AiCallFeature feature,
            String model,
            String promptVersion,
            String userId,
            Instant startedAt
    ) {
        this.recorder = recorder;
        this.feature = feature;
        this.model = model;
        this.promptVersion = promptVersion;
        this.userId = userId;
        this.startedAt = startedAt;
    }

    /** HTTP 응답을 받으면 상태와 usageMetadata 토큰 수를 기억한다. */
    public void response(int statusCode, String body) {
        this.httpStatus = statusCode;
        try {
            this.usage = body == null || body.isBlank() ? AiCallUsage.EMPTY : AiCallUsage.from(USAGE_READER.readTree(body));
        } catch (JsonProcessingException | RuntimeException exception) {
            this.usage = AiCallUsage.EMPTY;
        }
    }

    public void succeeded() {
        finish(AiCallStatus.SUCCESS, null);
    }

    public void failed(String failureCode) {
        finish(AiCallStatus.FAILURE, failureCode);
    }

    public void failed(Throwable failure) {
        failed(failureCode(failure));
    }

    private void finish(AiCallStatus status, String failureCode) {
        if (finished) {
            return;
        }
        finished = true;
        Instant endedAt = recorder.now();
        long elapsed = Math.max(0, Duration.between(startedAt, endedAt).toMillis());
        recorder.write(new AiCallRecord(
                feature,
                model,
                promptVersion,
                userId,
                usage,
                (int) Math.min(Integer.MAX_VALUE, elapsed),
                status,
                failureCode,
                httpStatus,
                endedAt
        ));
    }

    /** 원인 사슬에서 timeout·파싱 실패를 먼저 찾고, 없으면 ErrorCode 이름을 쓴다. */
    static String failureCode(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof HttpTimeoutException) {
                return TIMEOUT;
            }
            if (cause instanceof JsonProcessingException) {
                return PARSE_ERROR;
            }
            if (cause.getCause() == cause) {
                break;
            }
        }
        if (failure instanceof ApiException apiException) {
            return apiException.errorCode().name();
        }
        return REQUEST_FAILED;
    }

    record AiCallRecord(
            AiCallFeature feature,
            String model,
            String promptVersion,
            String userId,
            AiCallUsage usage,
            int latencyMs,
            AiCallStatus status,
            String failureCode,
            Integer httpStatus,
            Instant createdAt
    ) {
    }
}
