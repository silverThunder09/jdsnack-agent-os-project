package com.jdsnack.interview;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.Test;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;

class GeminiInterviewPreviewProviderTest {

    private final GeminiInterviewPreviewProvider provider = new GeminiInterviewPreviewProvider(
            new ObjectMapper(),
            HttpClient.newHttpClient(),
            "test-api-key",
            "gemini-test",
            Duration.ofSeconds(60)
    );

    private static final String RESUME = "Spring Boot와 PostgreSQL로 주문 API를 설계하고 운영하며 응답 시간을 40% 줄인 백엔드 개발자입니다.";

    @Test
    void usesConfiguredTimeoutsWithLongerInterviewDefault() {
        GeminiInterviewPreviewProvider defaults = new GeminiInterviewPreviewProvider(new ObjectMapper(), "key", "model", 10, 60);
        GeminiInterviewPreviewProvider configured = new GeminiInterviewPreviewProvider(new ObjectMapper(), "key", "model", 3, 90);

        assertThat(defaults.connectTimeout()).isEqualTo(Duration.ofSeconds(10));
        assertThat(defaults.requestTimeout()).isEqualTo(Duration.ofSeconds(60));
        assertThat(configured.connectTimeout()).isEqualTo(Duration.ofSeconds(3));
        assertThat(configured.requestTimeout()).isEqualTo(Duration.ofSeconds(90));
    }

    @Test
    void timeoutReturnsRequestFailureInsteadOfInvalidResponse() throws Exception {
        HttpClient client = mock(HttpClient.class);
        doThrow(new HttpTimeoutException("request timed out"))
                .when(client).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        GeminiInterviewPreviewProvider timingOut = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), client, "test-api-key", "gemini-test", Duration.ofSeconds(60));

        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> timingOut.preview(new InterviewPreviewRequest(
                        new InterviewPreviewRequest.ResumeSource("TEXT", RESUME), "백엔드 개발자", "JD"))
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_REQUEST_FAILED);
    }

    @Test
    @SuppressWarnings("unchecked")
    void nonJsonModelTextReturnsInvalidResponse() throws Exception {
        HttpClient client = mock(HttpClient.class);
        HttpResponse<String> response = mock(HttpResponse.class);
        org.mockito.Mockito.when(response.statusCode()).thenReturn(200);
        org.mockito.Mockito.when(response.body()).thenReturn(geminiResponse("질문을 만들 수 없습니다."));
        org.mockito.Mockito.doReturn(response)
                .when(client).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
        GeminiInterviewPreviewProvider invalid = new GeminiInterviewPreviewProvider(
                new ObjectMapper(), client, "test-api-key", "gemini-test", Duration.ofSeconds(60));

        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> invalid.preview(new InterviewPreviewRequest(
                        new InterviewPreviewRequest.ResumeSource("TEXT", RESUME), null, null))
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID);
    }

    @Test
    void invalidQuestionSchemaReturnsInterviewGenerationFailure() {
        GeminiApiException exception = assertThrows(
                GeminiApiException.class,
                () -> provider.parseResponse(geminiResponse("""
                        {
                          "questions": [],
                          "strategy": "경험과 기술 의사결정을 중심으로 준비하세요.",
                          "summary": "질문 생성 결과입니다."
                        }
                        """))
        );

        assertThat(exception.errorCode()).isEqualTo(ErrorCode.INTERVIEW_QUESTION_GENERATION_FAILED);
    }

    private String geminiResponse(String text) {
        return """
                {
                  "candidates": [
                    {
                      "content": {
                        "parts": [
                          {
                            "text": %s
                          }
                        ]
                      }
                    }
                  ]
                }
                """.formatted(new ObjectMapper().valueToTree(text).toString());
    }
}
