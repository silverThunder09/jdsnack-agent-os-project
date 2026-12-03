package com.jdsnack.diagnose;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallFeature;
import com.jdsnack.aicost.AiCallLogRecorder;
import com.jdsnack.aicost.AiCallTracker;
import com.jdsnack.analysis.AnalysisExecutionVersion;
import com.jdsnack.common.ErrorCode;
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
public class GeminiDiagnosisProvider implements DiagnosisProvider {

    private static final String DEFAULT_MODEL = "gemini-2.5-flash";
    private static final String PROMPT_VERSION = "diagnosis-v1";

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String apiKey;
    private final String model;
    private final Duration requestTimeout;

    private AiCallLogRecorder callLogRecorder = AiCallLogRecorder.disabled();

    @Autowired
    public GeminiDiagnosisProvider(
            ObjectMapper objectMapper,
            @Value("${GEMINI_API_KEY:}") String apiKey,
            @Value("${GEMINI_MODEL:" + DEFAULT_MODEL + "}") String model,
            @Value("${jdsnack.gemini.connect-timeout-seconds:10}") long connectTimeoutSeconds,
            @Value("${jdsnack.gemini.request-timeout-seconds:30}") long requestTimeoutSeconds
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

    public GeminiDiagnosisProvider(ObjectMapper objectMapper, String apiKey, String model) {
        this(objectMapper, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build(), apiKey, model, Duration.ofSeconds(30));
    }

    GeminiDiagnosisProvider(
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
    public DiagnosisResultResponse diagnose(UploadedResumeType inputType, String resumeText) {
        if (apiKey.isBlank()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_KEY_MISSING);
        }

        AiCallTracker call = callLogRecorder.start(AiCallFeature.DIAGNOSIS, model, PROMPT_VERSION);
        try {
            try {
                HttpRequest request = HttpRequest.newBuilder()
                        .uri(geminiUri())
                        .timeout(requestTimeout)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(requestBody(resumeText)))
                        .build();

                HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
                call.response(response.statusCode(), response.body());
                if (response.statusCode() < 200 || response.statusCode() >= 300) {
                    throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED);
                }


                var result = parseResponse(response.body(), resumeText);
                call.succeeded();
                return result;
            } catch (GeminiApiException exception) {
                throw exception;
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

    @Override
    public AnalysisExecutionVersion executionVersion() {
        return new AnalysisExecutionVersion(model, PROMPT_VERSION);
    }

    Duration connectTimeout() { return httpClient.connectTimeout().orElseThrow(); }
    Duration requestTimeout() { return requestTimeout; }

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

    private String requestBody(String resumeText) throws IOException {
        return objectMapper.writeValueAsString(new GeminiRequest(List.of(
                new Content(List.of(new Part(prompt(resumeText))))
        )));
    }

    private String prompt(String resumeText) {
        return """
                You are JDSnack, a Korean resume analysis assistant for software engineers.
                Return JSON only. Do not wrap it in markdown.
                Schema:
                {
                  "score": number from 0 to 100,
                  "summary": "short Korean summary",
                  "strengths": ["Korean bullet"],
                  "improvements": ["Korean bullet"]
                }

                Rules:
                - summary must be one or two Korean sentences
                - strengths must contain 2 or 3 items
                - improvements must contain 2 or 3 items
                - keep every bullet concise and practical

                Resume:
                %s
                """.formatted(resumeText);
    }

    DiagnosisResultResponse parseResponse(String responseBody, String resumeText) throws IOException {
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
        int score = payload.path("score").asInt(-1);
        String summary = payload.path("summary").asText("");
        List<String> strengths = toStringList(payload.path("strengths"));
        List<String> improvements = toStringList(payload.path("improvements"));

        if (score < 0 || score > 100 || summary.isBlank() || strengths.isEmpty() || improvements.isEmpty()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }

        return new DiagnosisResultResponse(score, summary, strengths, improvements, resumeText);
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

    private List<String> toStringList(JsonNode node) {
        List<String> values = new ArrayList<>();
        if (!node.isArray()) {
            return values;
        }

        node.forEach(value -> {
            String text = value.asText("");
            if (!text.isBlank()) {
                values.add(text);
            }
        });
        return values;
    }

    private record GeminiRequest(List<Content> contents) {
    }

    private record Content(List<Part> parts) {
    }

    private record Part(String text) {
    }
}
