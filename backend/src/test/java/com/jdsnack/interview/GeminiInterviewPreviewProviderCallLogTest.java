package com.jdsnack.interview;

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

/** TC-01·TC-02·TC-04: INTERVIEW 호출 1건마다 로그 1행, 기록 실패는 결과를 바꾸지 않는다. */
class GeminiInterviewPreviewProviderCallLogTest {

    private static final String SUCCESS_TEXT = "{\"questions\":[{\"question\":\"질문\",\"category\":\"technical\",\"keypoints\":\"요점\"}],\"strategy\":\"전략\",\"summary\":\"요약\"}";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = mock(HttpClient.class);
    private final GeminiCallLogFixture.CapturingRepository repository = new GeminiCallLogFixture.CapturingRepository();

    @Test
    void successWritesOneRowWithTokensAndCost() throws Exception {
        respond(200, GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(SUCCESS_TEXT)));

        Object result = call(provider(repository));

        assertThat(result).isNotNull();
        assertThat(repository.rows).hasSize(1);
        GeminiCallLogFixture.assertSuccessRow(repository.rows.get(0), AiCallFeature.INTERVIEW, "interview-v2");
    }

    @Test
    void tc09FeedbackReturnsThreeSectionsAndRecordsItsOwnPromptVersion() throws Exception {
        respond(200, GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(
                "{\"good\":\"역할을 설명했어요.\",\"add\":\"검증 방법을 덧붙이세요.\",\"caution\":\"성과를 구분하세요.\"}")));

        assertThat(provider(repository).feedback(new InterviewFeedbackRequest("질문", "답변", "이력서", "공고")))
                .isEqualTo(new InterviewFeedbackResponse("역할을 설명했어요.", "검증 방법을 덧붙이세요.", "성과를 구분하세요."));
        GeminiCallLogFixture.assertSuccessRow(onlyRow(), AiCallFeature.INTERVIEW, "interview-feedback-v1");
    }

    @Test
    void tc09FeedbackRejectsIncompleteOrNonTextSections() throws Exception {
        respond(200, GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(
                "{\"good\":\"역할\",\"add\":12,\"caution\":\"성과\"}")));

        assertThat(catchThrowable(() -> provider(repository).feedback(new InterviewFeedbackRequest("질문", "답변", "이력서", null))))
                .isInstanceOf(com.jdsnack.diagnose.GeminiApiException.class);
        assertThat(onlyRow().status()).isEqualTo(AiCallStatus.FAILURE);
        assertThat(onlyRow().promptVersion()).isEqualTo("interview-feedback-v1");
    }

    @Test
    void httpErrorWritesFailureRowWithStatus() throws Exception {
        respond(500, "{\"error\":{\"code\":500}}");

        catchThrowable(() -> call(provider(repository)));

        AiCallLog row = onlyRow();
        assertThat(row.status()).isEqualTo(AiCallStatus.FAILURE);
        assertThat(row.httpStatus()).isEqualTo(500);
        assertThat(row.failureCode()).isEqualTo("GEMINI_API_REQUEST_FAILED");
        assertThat(row.promptVersion()).isEqualTo("interview-v2");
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
        assertThat(row.promptVersion()).isEqualTo("interview-v2");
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

    private GeminiInterviewPreviewProvider provider(com.jdsnack.aicost.AiCallLogRepository logRepository) {
        GeminiInterviewPreviewProvider provider = new GeminiInterviewPreviewProvider(objectMapper, httpClient, "test-key", "test-model", Duration.ofSeconds(60));
        if (logRepository != null) {
            provider.setCallLogRecorder(GeminiCallLogFixture.recorder(logRepository));
        }
        return provider;
    }

    private Object call(GeminiInterviewPreviewProvider provider) throws Exception {
        return provider.preview(new InterviewPreviewRequest(new InterviewPreviewRequest.ResumeSource("TEXT", "이력서 본문 원문"), "백엔드", "JD 본문 원문"));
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
