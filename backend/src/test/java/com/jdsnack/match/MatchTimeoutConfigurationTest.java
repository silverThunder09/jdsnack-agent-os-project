package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.diagnose.GeminiDiagnosisProvider;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** AC-08 / TC-11 */
class MatchTimeoutConfigurationTest {
    @ParameterizedTest
    @ValueSource(strings = {"default", "postgres"})
    void bindsDedicatedEnvironmentOverrideWithoutChangingDiagnosis(String profile) {
        var runner = new ApplicationContextRunner()
                .withPropertyValues("spring.profiles.active=" + profile)
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .withBean(ObjectMapper.class, ObjectMapper::new)
                .withUserConfiguration(GeminiMatchPreviewProvider.class, GeminiDiagnosisProvider.class);

        runner.run(context -> {
            assertThat(context.getBean(GeminiMatchPreviewProvider.class).requestTimeout()).isEqualTo(Duration.ofSeconds(90));
            assertThat(ReflectionTestUtils.getField(context.getBean(GeminiDiagnosisProvider.class), "requestTimeout"))
                    .isEqualTo(Duration.ofSeconds(30));
        });

        runner.withInitializer(context -> context.getEnvironment().getPropertySources().addFirst(
                new SystemEnvironmentPropertySource("test-timeouts", Map.of(
                        "JDSNACK_GEMINI_MATCH_REQUEST_TIMEOUT_SECONDS", "72",
                        "JDSNACK_GEMINI_REQUEST_TIMEOUT_SECONDS", "18"))))
                .run(context -> {
                    assertThat(context.getBean(GeminiMatchPreviewProvider.class).requestTimeout()).isEqualTo(Duration.ofSeconds(72));
                    assertThat(ReflectionTestUtils.getField(context.getBean(GeminiDiagnosisProvider.class), "requestTimeout"))
                            .isEqualTo(Duration.ofSeconds(18));
                });
    }
}
