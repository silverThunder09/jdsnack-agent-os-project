package com.jdsnack.coverletter;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallFeature;
import com.jdsnack.aicost.AiCallLogRecorder;
import com.jdsnack.aicost.AiCallTracker;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * 문항 묶음 전체를 Gemini 1회 호출로 처리한다. 모델은 이력서 구절 번호만 고르고,
 * 원문 조합과 글자 수 제한은 서버가 맡는다.
 */
@Component
public class GeminiCoverLetterProvider implements CoverLetterProvider {

    static final String PROMPT_VERSION = "cover-letter-v1";
    private static final String DEFAULT_MODEL = "gemini-2.5-flash";

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String apiKey;
    private final String model;
    private final Duration requestTimeout;

    private AiCallLogRecorder callLogRecorder = AiCallLogRecorder.disabled();

    @Autowired
    public GeminiCoverLetterProvider(
            ObjectMapper objectMapper,
            @Value("${GEMINI_API_KEY:}") String apiKey,
            @Value("${GEMINI_MODEL:" + DEFAULT_MODEL + "}") String model,
            @Value("${jdsnack.gemini.connect-timeout-seconds:10}") long connectTimeoutSeconds,
            @Value("${jdsnack.gemini.cover-letter-request-timeout-seconds:60}") long requestTimeoutSeconds
    ) {
        this(
                objectMapper,
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(connectTimeoutSeconds))
                        .build(),
                apiKey,
                model,
                Duration.ofSeconds(requestTimeoutSeconds)
        );
    }

    GeminiCoverLetterProvider(
            ObjectMapper objectMapper,
            HttpClient httpClient,
            String apiKey,
            String model,
            Duration requestTimeout
    ) {
        this.objectMapper = objectMapper;
        this.httpClient = httpClient;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.requestTimeout = requestTimeout;
    }

    @Override
    public List<CoverLetterSelection> select(List<String> passages, List<CoverLetterQuestion> questions) {
        if (apiKey.isBlank()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_KEY_MISSING);
        }

        AiCallTracker call = callLogRecorder.start(AiCallFeature.COVER_LETTER, model, PROMPT_VERSION);
        try {
            try {
                HttpRequest httpRequest = HttpRequest.newBuilder()
                        .uri(geminiUri())
                        .timeout(requestTimeout)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(requestBody(passages, questions)))
                        .build();

                HttpResponse<String> response = httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofString());
                call.response(response.statusCode(), response.body());
                if (response.statusCode() < 200 || response.statusCode() >= 300) {
                    throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED);
                }

                List<CoverLetterSelection> result = parseResponse(response.body(), passages.size(), questions.size());
                call.succeeded();
                return result;
            } catch (GeminiApiException exception) {
                throw exception;
            } catch (JsonProcessingException exception) {
                throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID, exception);
            } catch (IOException exception) {
                throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED, exception);
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED, exception);
            }
        } catch (RuntimeException exception) {
            call.failed(exception);
            throw exception;
        }
    }

    Duration requestTimeout() {
        return requestTimeout;
    }

    @Autowired(required = false)
    void setCallLogRecorder(AiCallLogRecorder callLogRecorder) {
        this.callLogRecorder = callLogRecorder == null ? AiCallLogRecorder.disabled() : callLogRecorder;
    }

    private URI geminiUri() {
        String encodedModel = URLEncoder.encode(model, StandardCharsets.UTF_8);
        String encodedKey = URLEncoder.encode(apiKey, StandardCharsets.UTF_8);
        return URI.create("https://generativelanguage.googleapis.com/v1beta/models/"
                + encodedModel
                + ":generateContent?key="
                + encodedKey);
    }

    private String requestBody(List<String> passages, List<CoverLetterQuestion> questions) throws IOException {
        return objectMapper.writeValueAsString(new GeminiRequest(List.of(
                new Content(List.of(new Part(prompt(passages, questions))))
        )));
    }

    String prompt(List<String> passages, List<CoverLetterQuestion> questions) {
        StringBuilder numberedPassages = new StringBuilder();
        for (int index = 0; index < passages.size(); index++) {
            numberedPassages.append('[').append(index + 1).append("] ").append(passages.get(index)).append('\n');
        }
        StringBuilder numberedQuestions = new StringBuilder();
        for (int index = 0; index < questions.size(); index++) {
            CoverLetterQuestion question = questions.get(index);
            numberedQuestions.append(index + 1).append(". ").append(question.text())
                    .append(" (limit ").append(question.maxLength()).append(" characters)\n");
        }
        return """
                You are JDSnack, a Korean cover letter coach for software engineers.
                For each cover letter question, choose resume passages that can support the answer. Return JSON only. Do not wrap it in markdown.
                Schema:
                {
                  "answers": [
                    {
                      "experiences": [passage numbers that are useful experience candidates],
                      "outline": [passage numbers in answer order, the core claim first]
                    }
                  ]
                }

                Rules:
                - answers must contain exactly %d items in the same order as the questions
                - use only passage numbers listed below; never write new sentences, experiences, or numbers
                - outline starts with the passage that answers the question most directly
                - choose at most 5 experiences per question
                - if no passage supports a question, return empty arrays for that question

                Resume Passages:
                %s
                Cover Letter Questions:
                %s
                """.formatted(questions.size(), numberedPassages, numberedQuestions);
    }

    List<CoverLetterSelection> parseResponse(String responseBody, int passageCount, int questionCount) throws IOException {
        JsonNode root = responseBody == null || responseBody.isBlank() ? null : objectMapper.readTree(responseBody);
        if (root == null) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }
        String text = root.path("candidates")
                .path(0)
                .path("content")
                .path("parts")
                .path(0)
                .path("text")
                .asText();
        if (text.isBlank()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }

        JsonNode parsed = objectMapper.readTree(stripJsonFence(text));
        JsonNode answers = parsed == null ? null : parsed.path("answers");
        if (answers == null || !answers.isArray() || answers.size() != questionCount) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }
        List<CoverLetterSelection> selections = new ArrayList<>();
        for (JsonNode answer : answers) {
            selections.add(new CoverLetterSelection(
                    numbers(answer.path("experiences"), passageCount),
                    numbers(answer.path("outline"), passageCount)
            ));
        }
        return selections;
    }

    private List<Integer> numbers(JsonNode node, int passageCount) {
        if (!node.isArray()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }
        List<Integer> numbers = new ArrayList<>();
        for (JsonNode item : node) {
            if (!item.isIntegralNumber() || !item.canConvertToInt()
                    || item.intValue() < 1 || item.intValue() > passageCount) {
                throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
            }
            numbers.add(item.intValue());
        }
        return numbers;
    }

    private String stripJsonFence(String text) {
        String trimmed = text.trim();
        if (trimmed.startsWith("```json") && trimmed.endsWith("```")) {
            return trimmed.substring(7, trimmed.length() - 3).trim();
        }
        if (trimmed.startsWith("```") && trimmed.endsWith("```")) {
            return trimmed.substring(3, trimmed.length() - 3).trim();
        }
        return trimmed;
    }

    private record GeminiRequest(List<Content> contents) {
    }

    private record Content(List<Part> parts) {
    }

    private record Part(String text) {
    }
}
