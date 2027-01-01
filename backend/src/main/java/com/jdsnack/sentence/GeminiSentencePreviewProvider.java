package com.jdsnack.sentence;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallFeature;
import com.jdsnack.aicost.AiCallLogRecorder;
import com.jdsnack.aicost.AiCallTracker;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import com.jdsnack.gemini.GeminiGenerationConfig;
import com.jdsnack.gemini.ThinkingLevel;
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

@Component
public class GeminiSentencePreviewProvider implements SentencePreviewProvider {

    private static final String DEFAULT_MODEL = "gemini-2.5-flash";

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String apiKey;
    private final String model;
    private final ThinkingLevel thinkingLevel;

    private AiCallLogRecorder callLogRecorder = AiCallLogRecorder.disabled();

    @Autowired
    public GeminiSentencePreviewProvider(
            ObjectMapper objectMapper,
            @Value("${GEMINI_API_KEY:}") String apiKey,
            @Value("${GEMINI_MODEL:" + DEFAULT_MODEL + "}") String model,
            @Value("${jdsnack.gemini.thinking-level.sentence:}") String thinkingLevel
    ) {
        this(
                objectMapper,
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build(),
                apiKey,
                model,
                ThinkingLevel.from(thinkingLevel)
        );
    }

    GeminiSentencePreviewProvider(
            ObjectMapper objectMapper,
            HttpClient httpClient,
            String apiKey,
            String model
    ) {
        this(objectMapper, httpClient, apiKey, model, null);
    }

    GeminiSentencePreviewProvider(
            ObjectMapper objectMapper,
            HttpClient httpClient,
            String apiKey,
            String model,
            ThinkingLevel thinkingLevel
    ) {
        this.objectMapper = objectMapper;
        this.httpClient = httpClient;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.thinkingLevel = thinkingLevel;
    }

    @Override
    public SentencePreviewResponse preview(SentencePreviewRequest request) {
        if (apiKey.isBlank()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_KEY_MISSING);
        }

        AiCallTracker call = callLogRecorder.start(AiCallFeature.SENTENCE, model, null);
        try {
            try {
                HttpRequest httpRequest = HttpRequest.newBuilder()
                        .uri(geminiUri())
                        .timeout(Duration.ofSeconds(30))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(requestBody(request)))
                        .build();
                HttpResponse<String> response = httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofString());
                call.response(response.statusCode(), response.body());
                if (response.statusCode() < 200 || response.statusCode() >= 300) {
                    throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED);
                }
                var result = parseResponse(response.body());
                call.succeeded();
                return result;
            } catch (GeminiApiException exception) {
                throw exception;
            } catch (IOException exception) {
                throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID, exception);
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED, exception);
            }
        } catch (RuntimeException exception) {
            call.failed(exception);
            throw exception;
        }
    }

    @Autowired(required = false)
    void setCallLogRecorder(AiCallLogRecorder callLogRecorder) {
        this.callLogRecorder = callLogRecorder == null ? AiCallLogRecorder.disabled() : callLogRecorder;
    }

    private URI geminiUri() {
        return URI.create("https://generativelanguage.googleapis.com/v1beta/models/"
                + URLEncoder.encode(model, StandardCharsets.UTF_8)
                + ":generateContent?key="
                + URLEncoder.encode(apiKey, StandardCharsets.UTF_8));
    }

    String requestBody(SentencePreviewRequest request) throws IOException {
        return objectMapper.writeValueAsString(new GeminiRequest(
                List.of(new Content(List.of(new Part(prompt(request))))),
                GeminiGenerationConfig.forModel(model, thinkingLevel)
        ));
    }

    ThinkingLevel thinkingLevel() { return thinkingLevel; }

    String prompt(SentencePreviewRequest request) {
        return """
                You are JDSnack, a Korean resume sentence editor for software engineers.
                Improve resume sentences to align with the JD. Return JSON only without markdown.
                Schema:
                {
                  "edits": [
                    {
                      "original": "original resume sentence",
                      "improved": "improved Korean sentence aligned to the JD",
                      "reason": "short Korean improvement reason"
                    }
                  ]
                }

                Rules:
                - return at most 8 edits
                - every edit must include original, improved, and reason
                - keep the original facts; do not invent experience or metrics
                - use only facts, technologies and numbers written in the Resume Text; the JD Text is never evidence of what the candidate did
                - do not add a role or behavior the resume does not state, such as leading, initiating or collaborating with other teams
                - when a stronger sentence needs a fact the resume does not have, leave a blank for the candidate as {{short Korean hint}} inside improved, for example "배포 후 {{어떤 오류}}가 났을 때 로그로 {{원인}}을 찾아 고쳤습니다."
                - use at most 3 blanks per edit, and none when the resume already has the facts
                - make reasons concise and practical in Korean
                - return JSON only

                Resume Source Type:
                %s

                Resume Text:
                %s

                JD Text:
                %s

                JD URL:
                %s
                """.formatted(
                request.resumeSource().type(),
                request.resumeSource().value(),
                request.jdText(),
                emptyToNone(request.jdUrl())
        );
    }

    SentencePreviewResponse parseResponse(String responseBody) throws IOException {
        JsonNode root = objectMapper.readTree(responseBody);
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

        JsonNode payload = objectMapper.readTree(stripJsonFence(text));
        return new SentencePreviewResponse(toEdits(payload.path("edits")));
    }

    private List<SentenceEdit> toEdits(JsonNode node) {
        List<SentenceEdit> edits = new ArrayList<>();
        if (!node.isArray()) {
            return edits;
        }
        node.forEach(item -> edits.add(new SentenceEdit(
                item.path("original").asText(""),
                item.path("improved").asText(""),
                item.path("reason").asText("")
        )));
        return edits;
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

    private String emptyToNone(String value) {
        return value == null || value.isBlank() ? "(none)" : value;
    }

    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    private record GeminiRequest(List<Content> contents, GeminiGenerationConfig generationConfig) {
    }

    private record Content(List<Part> parts) {
    }

    private record Part(String text) {
    }
}
