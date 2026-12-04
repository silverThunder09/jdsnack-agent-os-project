package com.jdsnack.aicost;

import com.fasterxml.jackson.core.JsonParseException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import com.jdsnack.auth.GoogleAuthService;

import java.io.IOException;
import java.net.http.HttpTimeoutException;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class AiCallTrackerTest {

    @Test
    void classifiesTimeoutParseAndErrorCodeFailures() {
        assertThat(AiCallTracker.failureCode(new GeminiApiException(
                ErrorCode.GEMINI_API_REQUEST_FAILED, new HttpTimeoutException("slow")))).isEqualTo("TIMEOUT");
        assertThat(AiCallTracker.failureCode(new GeminiApiException(
                ErrorCode.GEMINI_API_REQUEST_FAILED, new JsonParseException(null, "bad")))).isEqualTo("PARSE_ERROR");
        assertThat(AiCallTracker.failureCode(new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID)))
                .isEqualTo("GEMINI_API_RESPONSE_INVALID");
        assertThat(AiCallTracker.failureCode(new IOException("reset"))).isEqualTo("GEMINI_API_REQUEST_FAILED");
    }

    @Test
    void writesExactlyOneRowEvenWhenFinishedTwice() {
        var repository = new GeminiCallLogFixture.CapturingRepository();
        AiCallTracker call = GeminiCallLogFixture.recorder(repository).start(AiCallFeature.MATCH, "test-model", "match-v1");

        call.response(200, "{" + GeminiCallLogFixture.USAGE + "}");
        call.succeeded();
        call.failed("LATE");

        assertThat(repository.rows).hasSize(1);
        assertThat(repository.rows.get(0).status()).isEqualTo(AiCallStatus.SUCCESS);
    }

    @Test
    void unreadableResponseBodyLeavesTokensNull() {
        var repository = new GeminiCallLogFixture.CapturingRepository();
        AiCallTracker call = GeminiCallLogFixture.recorder(repository).start(AiCallFeature.MATCH, "test-model", null);

        call.response(500, "<html>oops</html>");
        call.failed("GEMINI_API_REQUEST_FAILED");

        assertThat(repository.rows.get(0).usage()).isEqualTo(AiCallUsage.EMPTY);
        assertThat(repository.rows.get(0).httpStatus()).isEqualTo(500);
        assertThat(repository.rows.get(0).estimatedCostUsd()).isEqualByComparingTo("0");
    }

    @Test
    void recordsSessionUserAndPropagatesItToExecutorThreads() throws Exception {
        var request = new MockHttpServletRequest();
        request.getSession(true).setAttribute(GoogleAuthService.SESSION_USER_ID, "user-123");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        try {
            assertThat(AiCallLogUserContext.currentUserId()).isEqualTo("user-123");

            AtomicReference<String> seenOnWorker = new AtomicReference<>();
            Runnable decorated = AiCallLogUserContext.propagatingDecorator()
                    .decorate(() -> seenOnWorker.set(AiCallLogUserContext.currentUserId()));
            Thread worker = new Thread(decorated);
            worker.start();
            worker.join();

            assertThat(seenOnWorker.get()).isEqualTo("user-123");
        } finally {
            RequestContextHolder.resetRequestAttributes();
        }
        assertThat(AiCallLogUserContext.currentUserId()).isNull();
    }
}
