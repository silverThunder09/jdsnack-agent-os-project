package com.jdsnack.match;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.aicost.AiCallFeature;
import com.jdsnack.aicost.AiCallLogRecorder;
import com.jdsnack.aicost.AiCallTracker;
import com.jdsnack.analysis.AnalysisExecutionVersion;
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

@Component
public class GeminiMatchPreviewProvider {

    private static final String DEFAULT_MODEL = "gemini-2.5-flash";
    private static final String PROMPT_VERSION = "match-v2";
    private static final int MAX_KEYWORDS = 8;
    private static final int MAX_REWRITE_EXAMPLES = 2;
    static final String DEFAULT_IMPROVEMENT_ADVICE =
            "이력서에서 이 요구사항과 관련된 경험을 확인하지 못했습니다. 실제로 수행한 프로젝트나 학습 경험이 있다면 맥락·담당 역할·결과를 확인해 추가하고, 없다면 작은 실습이나 학습으로 근거를 먼저 만들어 보세요.";

    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String apiKey;
    private final String model;
    private final Duration requestTimeout;

    private AiCallLogRecorder callLogRecorder = AiCallLogRecorder.disabled();

    @Autowired
    public GeminiMatchPreviewProvider(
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

    public GeminiMatchPreviewProvider(ObjectMapper objectMapper, String apiKey, String model) {
        this(objectMapper, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build(), apiKey, model, Duration.ofSeconds(30));
    }

    GeminiMatchPreviewProvider(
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

    public MatchPreviewResponse preview(MatchPreviewRequest request) {
        if (apiKey.isBlank()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_KEY_MISSING);
        }

        AiCallTracker call = callLogRecorder.start(AiCallFeature.MATCH, model, PROMPT_VERSION);
        try {
            try {
                HttpRequest httpRequest = HttpRequest.newBuilder()
                        .uri(geminiUri())
                        .timeout(requestTimeout)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(requestBody(request)))
                        .build();

                HttpResponse<String> response = httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofString());
                call.response(response.statusCode(), response.body());
                if (response.statusCode() < 200 || response.statusCode() >= 300) {
                    throw new GeminiApiException(ErrorCode.GEMINI_API_REQUEST_FAILED);
                }

                var result = parseResponse(response.body(), request);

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

    private String requestBody(MatchPreviewRequest request) throws IOException {
        return objectMapper.writeValueAsString(new GeminiRequest(List.of(
                new Content(List.of(new Part(prompt(request))))
        )));
    }

    private String prompt(MatchPreviewRequest request) {
        return """
                You are JDSnack, a Korean job-description matching assistant for software engineers.
                Compare the resume text and JD text, then return JSON only. Do not wrap it in markdown.
                Schema:
                {
                  "matchingScore": number from 0 to 100,
                  "summary": "short Korean summary",
                  "strengths": ["Korean bullet"],
                  "gaps": ["Korean bullet"],
                  "suggestions": ["Korean bullet"],
                  "matchedKeywords": ["JD keyword found directly in resume"],
                  "partialKeywords": ["JD keyword found by synonym or spelling variation"],
                  "missingKeywords": ["JD keyword not found in resume"],
                  "gapDetails": [
                    {
                      "jdEvidence": "phrase copied verbatim from JD Text that shows why this gap matters",
                      "resumeEvidence": "phrase copied verbatim from Resume Text that the rewrite is based on, or empty string",
                      "rewriteExamples": ["Korean resume sentence rewritten only from resumeEvidence"],
                      "improvementAdvice": "Korean guidance when resumeEvidence is empty, otherwise empty string"
                    }
                  ]
                }

                Rules:
                - summary must be one or two Korean sentences
                - strengths, gaps, suggestions must contain 2 or 3 items each
                - keep every bullet concise and practical
                - focus on concrete resume evidence, missing keywords, and next resume improvements
                - keyword arrays must be mutually exclusive and contain at most 8 concise items each
                - if jdUrl exists, treat it as source metadata only
                - gapDetails must have exactly the same length and order as gaps, one object per gap
                - jdEvidence must be copied exactly from JD Text without paraphrasing
                - resumeEvidence must be copied exactly from Resume Text; use an empty string when the resume has no related experience
                - when resumeEvidence is not empty, write 1 or 2 rewriteExamples that rephrase only that experience and set improvementAdvice to ""
                - rewriteExamples must not add roles, technologies, achievements, numbers, or experiences that are not in resumeEvidence
                - when resumeEvidence is empty, rewriteExamples must be [] and improvementAdvice must explain how to verify or build real experience without inventing it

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
                request.jdUrl() == null || request.jdUrl().isBlank() ? "(none)" : request.jdUrl()
        );
    }

    MatchPreviewResponse parseResponse(String responseBody, MatchPreviewRequest request) throws IOException {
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
        int matchingScore = payload.path("matchingScore").asInt(-1);
        String summary = payload.path("summary").asText("");
        List<String> strengths = toStringList(payload.path("strengths"));
        List<String> gaps = toStringList(payload.path("gaps"));
        List<String> suggestions = toStringList(payload.path("suggestions"));
        List<String> matchedKeywords = keywordList(payload.path("matchedKeywords"), List.of());
        List<String> partialKeywords = keywordList(payload.path("partialKeywords"), matchedKeywords);
        List<String> excludedKeywords = new ArrayList<>(matchedKeywords);
        excludedKeywords.addAll(partialKeywords);
        List<String> missingKeywords = keywordList(payload.path("missingKeywords"), excludedKeywords);

        if (matchingScore < 0 || matchingScore > 100
                || summary.isBlank()
                || strengths.isEmpty()
                || gaps.isEmpty()
                || suggestions.isEmpty()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }

        List<MatchGapDetail> gapDetails = gapDetails(payload.path("gapDetails"), gaps.size(), request);

        return new MatchPreviewResponse(
                matchingScore,
                summary,
                strengths,
                gaps,
                suggestions,
                matchedKeywords,
                partialKeywords,
                missingKeywords,
                gapDetails
        );
    }

    private List<MatchGapDetail> gapDetails(JsonNode node, int gapCount, MatchPreviewRequest request) {
        if (!node.isArray() || node.size() != gapCount) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }

        String normalizedJd = normalizeWhitespace(request.jdText());
        String normalizedResume = normalizeWhitespace(request.resumeSource().value());
        List<MatchGapDetail> details = new ArrayList<>();
        for (JsonNode item : node) {
            String jdEvidence = normalizeWhitespace(item.path("jdEvidence").asText(""));
            if (jdEvidence.isBlank() || !normalizedJd.contains(jdEvidence)) {
                throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
            }

            String resumeEvidence = normalizeWhitespace(item.path("resumeEvidence").asText(""));
            boolean resumeEvidenceVerified = !resumeEvidence.isBlank() && normalizedResume.contains(resumeEvidence);
            List<String> rewriteExamples = resumeEvidenceVerified
                    ? toStringList(item.path("rewriteExamples")).stream()
                            .map(String::trim)
                            .distinct()
                            .limit(MAX_REWRITE_EXAMPLES)
                            .toList()
                    : List.of();

            String improvementAdvice = null;
            if (rewriteExamples.isEmpty()) {
                String advice = item.path("improvementAdvice").asText("").trim();
                improvementAdvice = advice.isBlank() ? DEFAULT_IMPROVEMENT_ADVICE : advice;
            }
            details.add(new MatchGapDetail(jdEvidence, rewriteExamples, improvementAdvice));
        }
        return details;
    }

    private static String normalizeWhitespace(String value) {
        return value == null ? "" : value.replaceAll("\\s+", " ").trim();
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

    private List<String> keywordList(JsonNode node, List<String> excluded) {
        return toStringList(node).stream()
                .map(String::trim)
                .filter(keyword -> !excluded.contains(keyword))
                .distinct()
                .limit(MAX_KEYWORDS)
                .toList();
    }

    private record GeminiRequest(List<Content> contents) {
    }

    private record Content(List<Part> parts) {
    }

    private record Part(String text) {
    }
}
