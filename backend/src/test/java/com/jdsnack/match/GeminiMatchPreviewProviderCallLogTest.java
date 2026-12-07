package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallFeature;
import com.jdsnack.aicost.AiCallLog;
import com.jdsnack.aicost.AiCallStatus;
import com.jdsnack.aicost.GeminiCallLogFixture;
import org.junit.jupiter.api.Test;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** TC-01·TC-02·TC-04: MATCH 호출 1건마다 로그 1행, 기록 실패는 결과를 바꾸지 않는다. */
class GeminiMatchPreviewProviderCallLogTest {

    private static final String SUCCESS_TEXT = "{\"matchingScore\":70,\"summary\":\"요약\",\"strengths\":[\"a\"],\"gaps\":[\"b\"],\"suggestions\":[\"c\"],\"matchedKeywords\":[\"Java\"],\"partialKeywords\":[],\"missingKeywords\":[\"Kafka\"],\"gapDetails\":[{\"jdEvidence\":\"JD 본문 원문\",\"resumeEvidence\":\"\",\"rewriteExamples\":[],\"improvementAdvice\":\"보강 안내\"}]}";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = mock(HttpClient.class);
    private final GeminiCallLogFixture.CapturingRepository repository = new GeminiCallLogFixture.CapturingRepository();

    @Test
    void successWritesOneRowWithTokensAndCost() throws Exception {
        respond(200, GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(SUCCESS_TEXT)));

        Object result = call(provider(repository));

        assertThat(result).isNotNull();
        assertThat(repository.rows).hasSize(1);
        GeminiCallLogFixture.assertSuccessRow(repository.rows.get(0), AiCallFeature.MATCH, "match-v2");
    }

    @Test
    void httpErrorWritesFailureRowWithStatus() throws Exception {
        respond(500, "{\"error\":{\"code\":500}}");

        catchThrowable(() -> call(provider(repository)));

        AiCallLog row = onlyRow();
        assertThat(row.status()).isEqualTo(AiCallStatus.FAILURE);
        assertThat(row.httpStatus()).isEqualTo(500);
        assertThat(row.failureCode()).isEqualTo("GEMINI_API_REQUEST_FAILED");
        assertThat(row.usage().promptTokens()).isNull();
    }

    @Test
    void timeoutWritesFailureRowWithTimeoutCode() throws Exception {
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenThrow(new HttpTimeoutException("timeout"));

        catchThrowable(() -> call(provider(repository)));

        AiCallLog row = onlyRow();
        assertThat(row.status()).isEqualTo(AiCallStatus.FAILURE);
        assertThat(row.failureCode()).isEqualTo("TIMEOUT");
        assertThat(row.httpStatus()).isNull();
    }

    @Test
    void malformedJsonWritesParseErrorRow() throws Exception {
        respond(200, "{not json");

        catchThrowable(() -> call(provider(repository)));

        AiCallLog row = onlyRow();
        assertThat(row.status()).isEqualTo(AiCallStatus.FAILURE);
        assertThat(row.failureCode()).isEqualTo("PARSE_ERROR");
        assertThat(row.httpStatus()).isEqualTo(200);
    }

    @Test
    void logWriteFailureDoesNotChangeTheResult() throws Exception {
        String body = GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(SUCCESS_TEXT));
        respond(200, body);
        Object withoutLog = call(provider(null));
        respond(200, body);
        Object withBrokenLog = call(provider(new GeminiCallLogFixture.FailingRepository()));

        assertThat(withBrokenLog).isEqualTo(withoutLog);
    }

    private GeminiMatchPreviewProvider provider(com.jdsnack.aicost.AiCallLogRepository logRepository) {
        GeminiMatchPreviewProvider provider = new GeminiMatchPreviewProvider(objectMapper, httpClient, "test-key", "test-model", Duration.ofSeconds(30));
        if (logRepository != null) {
            provider.setCallLogRecorder(GeminiCallLogFixture.recorder(logRepository));
        }
        return provider;
    }

    private Object call(GeminiMatchPreviewProvider provider) throws Exception {
        return provider.preview(new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource("TEXT", "이력서 본문 원문"), "JD 본문 원문", null));
    }

    private void respond(int status, String body) throws Exception {
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(GeminiCallLogFixture.response(status, body));
    }

    private AiCallLog onlyRow() {
        assertThat(repository.rows).hasSize(1);
        return repository.rows.get(0);
    }
}
