package com.jdsnack.aicost;

import javax.net.ssl.SSLSession;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** provider 테스트에서 실제 DB나 Gemini 없이 호출 로그를 붙잡기 위한 도구. */
public final class GeminiCallLogFixture {

    public static final String USAGE = """
            "usageMetadata":{"promptTokenCount":1200,"candidatesTokenCount":300,"thoughtsTokenCount":500,"cachedContentTokenCount":200,"totalTokenCount":2000}
            """.strip();

    private GeminiCallLogFixture() {
    }

    /** 저장 대신 메모리에 모으는 저장소. */
    public static final class CapturingRepository extends AiCallLogRepository {
        public final List<AiCallLog> rows = new ArrayList<>();

        public CapturingRepository() {
            super(null);
        }

        @Override
        public void insert(AiCallLog log) {
            rows.add(log);
        }
    }

    /** insert마다 예외를 던지는 저장소(REQ-03 확인용). */
    public static final class FailingRepository extends AiCallLogRepository {
        public FailingRepository() {
            super(null);
        }

        @Override
        public void insert(AiCallLog log) {
            throw new IllegalStateException("db down");
        }
    }

    public static AiCostProperties prices() {
        return new AiCostProperties(
                Map.of("test-model", new AiCostProperties.ModelPrice(
                        new BigDecimal("0.30"), new BigDecimal("0.03"), new BigDecimal("2.50"))),
                new BigDecimal("1400"),
                90
        );
    }

    public static AiCallLogRecorder recorder(AiCallLogRepository repository) {
        return new AiCallLogRecorder(repository, new AiCostCalculator(prices()));
    }

    /** 모델 텍스트를 candidates에 담고 usageMetadata를 붙인 Gemini 응답. */
    public static String geminiBody(String jsonEscapedText) {
        return "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":" + jsonEscapedText + "}]}}]," + USAGE + "}";
    }

    public static HttpResponse<String> response(int statusCode, String body) {
        return new StubResponse(statusCode, body);
    }

    public static void assertSuccessRow(AiCallLog row, AiCallFeature feature, String promptVersion) {
        org.assertj.core.api.Assertions.assertThat(row.feature()).isEqualTo(feature);
        org.assertj.core.api.Assertions.assertThat(row.status()).isEqualTo(AiCallStatus.SUCCESS);
        org.assertj.core.api.Assertions.assertThat(row.modelName()).isEqualTo("test-model");
        org.assertj.core.api.Assertions.assertThat(row.promptVersion()).isEqualTo(promptVersion);
        org.assertj.core.api.Assertions.assertThat(row.usage())
                .isEqualTo(new AiCallUsage(1200, 300, 500, 200));
        org.assertj.core.api.Assertions.assertThat(row.httpStatus()).isEqualTo(200);
        org.assertj.core.api.Assertions.assertThat(row.failureCode()).isNull();
        org.assertj.core.api.Assertions.assertThat(row.latencyMs()).isGreaterThanOrEqualTo(0);
        // (1000 x 0.30 + 200 x 0.03 + 800 x 2.50) / 1M = 0.002306
        org.assertj.core.api.Assertions.assertThat(row.estimatedCostUsd()).isEqualByComparingTo("0.002306");
    }

    private record StubResponse(int statusCode, String body) implements HttpResponse<String> {
        @Override
        public HttpRequest request() {
            return HttpRequest.newBuilder().uri(URI.create("https://generativelanguage.googleapis.com")).build();
        }

        @Override
        public Optional<HttpResponse<String>> previousResponse() {
            return Optional.empty();
        }

        @Override
        public HttpHeaders headers() {
            return HttpHeaders.of(Map.of(), (a, b) -> true);
        }

        @Override
        public Optional<SSLSession> sslSession() {
            return Optional.empty();
        }

        @Override
        public URI uri() {
            return request().uri();
        }

        @Override
        public HttpClient.Version version() {
            return HttpClient.Version.HTTP_1_1;
        }
    }
}
