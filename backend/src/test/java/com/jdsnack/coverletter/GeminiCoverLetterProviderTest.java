package com.jdsnack.coverletter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallFeature;
import com.jdsnack.aicost.AiCallLog;
import com.jdsnack.aicost.AiCallStatus;
import com.jdsnack.aicost.GeminiCallLogFixture;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.Test;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** TC-02·TC-04: 구절 번호만 받아 검증하고, 실제 모델 호출 1건을 COVER_LETTER로 기록한다. */
class GeminiCoverLetterProviderTest {

    private static final List<String> PASSAGES = List.of("주문 API를 설계했습니다.", "협업 리뷰를 운영했습니다.");
    private static final List<CoverLetterQuestion> QUESTIONS = List.of(
            new CoverLetterQuestion("협업 경험", 300), new CoverLetterQuestion("해외 영업", 300));

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = mock(HttpClient.class);
    private final GeminiCallLogFixture.CapturingRepository repository = new GeminiCallLogFixture.CapturingRepository();

    @Test
    void successParsesSelectionsAndWritesOneCoverLetterRow() throws Exception {
        respond(200, body("{\"answers\":[{\"experiences\":[2,1],\"outline\":[2]},{\"experiences\":[],\"outline\":[]}]}"));

        List<CoverLetterSelection> result = provider().select(PASSAGES, QUESTIONS);

        assertThat(result).containsExactly(
                new CoverLetterSelection(List.of(2, 1), List.of(2)),
                new CoverLetterSelection(List.of(), List.of()));
        assertThat(repository.rows).hasSize(1);
        GeminiCallLogFixture.assertSuccessRow(repository.rows.get(0), AiCallFeature.COVER_LETTER, "cover-letter-v1");
        verify(httpClient).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test
    void outOfRangeOrWrongCountIsAnInvalidResponseAndLoggedAsFailure() throws Exception {
        for (String text : List.of(
                "{\"answers\":[{\"experiences\":[3],\"outline\":[]},{\"experiences\":[],\"outline\":[]}]}",
                "{\"answers\":[{\"experiences\":[\"1\"],\"outline\":[]},{\"experiences\":[],\"outline\":[]}]}",
                "{\"answers\":[{\"experiences\":[1],\"outline\":[1]}]}",
                "{\"answers\":[{\"experiences\":1,\"outline\":[]},{\"experiences\":[],\"outline\":[]}]}")) {
            repository.rows.clear();
            respond(200, body(text));

            var error = catchThrowableOfType(ApiException.class, () -> provider().select(PASSAGES, QUESTIONS));

            assertThat(error.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID);
            assertThat(repository.rows).singleElement()
                    .extracting(AiCallLog::status).isEqualTo(AiCallStatus.FAILURE);
        }
    }

    @Test
    void emptyResponseBodyIsAnInvalidResponseAndLoggedAsFailure() throws Exception {
        for (String body : List.of("", "   ")) {
            repository.rows.clear();
            respond(200, body);

            var error = catchThrowableOfType(ApiException.class, () -> provider().select(PASSAGES, QUESTIONS));

            assertThat(error.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID);
            assertThat(repository.rows).singleElement()
                    .extracting(AiCallLog::status).isEqualTo(AiCallStatus.FAILURE);
        }
    }

    @Test
    void promptListsNumberedPassagesQuestionsAndLimits() {
        String prompt = provider().prompt(PASSAGES, QUESTIONS);

        assertThat(prompt).contains("[1] 주문 API를 설계했습니다.", "[2] 협업 리뷰를 운영했습니다.",
                "1. 협업 경험 (limit 300 characters)", "exactly 2 items", "never write new sentences");
    }

    @Test
    void missingApiKeyFailsWithoutCallingTheModel() throws Exception {
        var provider = new GeminiCoverLetterProvider(objectMapper, httpClient, " ", "test-model", Duration.ofSeconds(60));

        var error = catchThrowableOfType(ApiException.class, () -> provider.select(PASSAGES, QUESTIONS));

        assertThat(error.errorCode()).isEqualTo(ErrorCode.GEMINI_API_KEY_MISSING);
        verify(httpClient, never()).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    private GeminiCoverLetterProvider provider() {
        var provider = new GeminiCoverLetterProvider(objectMapper, httpClient, "test-key", "test-model", Duration.ofSeconds(60));
        provider.setCallLogRecorder(GeminiCallLogFixture.recorder(repository));
        return provider;
    }

    private String body(String modelText) throws Exception {
        return GeminiCallLogFixture.geminiBody(objectMapper.writeValueAsString(modelText));
    }

    private void respond(int status, String body) throws Exception {
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(GeminiCallLogFixture.response(status, body));
    }
}
