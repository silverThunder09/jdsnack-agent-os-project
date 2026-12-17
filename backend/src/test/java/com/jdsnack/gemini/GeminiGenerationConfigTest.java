package com.jdsnack.gemini;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class GeminiGenerationConfigTest {

    @Test
    void sendsLowercaseLevelForGemini3And4Models() {
        GeminiGenerationConfig config = GeminiGenerationConfig.forModel("gemini-4-hydrogen", ThinkingLevel.MEDIUM);

        assertThat(config).isNotNull();
        assertThat(config.thinkingConfig().thinkingLevel()).isEqualTo("medium");
        assertThat(GeminiGenerationConfig.forModel("gemini-3.8-flash", ThinkingLevel.LOW).thinkingConfig().thinkingLevel())
                .isEqualTo("low");
    }

    @ParameterizedTest
    @ValueSource(strings = {"gemini-2.5-flash", "gemini-2.5-pro", "gemini-1.5-pro", "gemini-pro"})
    void omitsThinkingLevelForModelsThatRejectIt(String model) {
        assertThat(GeminiGenerationConfig.supportsThinkingLevel(model)).isFalse();
        assertThat(GeminiGenerationConfig.forModel(model, ThinkingLevel.LOW)).isNull();
    }

    @Test
    void disablesThinkingConfigWhenTheLevelIsEmptyOrUnknown() {
        assertThat(ThinkingLevel.from(null)).isNull();
        assertThat(ThinkingLevel.from("")).isNull();
        assertThat(ThinkingLevel.from("turbo")).isNull();
        assertThat(GeminiGenerationConfig.forModel("gemini-4-hydrogen", ThinkingLevel.from(""))).isNull();
    }

    @Test
    void readsConfiguredLevelCaseInsensitively() {
        assertThat(ThinkingLevel.from(" LOW ")).isEqualTo(ThinkingLevel.LOW);
        assertThat(ThinkingLevel.from("Medium")).isEqualTo(ThinkingLevel.MEDIUM);
        assertThat(ThinkingLevel.from("xhigh")).isEqualTo(ThinkingLevel.XHIGH);
        assertThat(ThinkingLevel.MINIMAL.apiValue()).isEqualTo("minimal");
    }

    @Test
    void lowersMinimalToLowForGemini4WhichRejectsIt() {
        assertThat(GeminiGenerationConfig.forModel("gemini-4-hydrogen", ThinkingLevel.MINIMAL).thinkingConfig().thinkingLevel())
                .isEqualTo("low");
        assertThat(GeminiGenerationConfig.forModel("gemini-3.6-flash", ThinkingLevel.MINIMAL).thinkingConfig().thinkingLevel())
                .isEqualTo("minimal");
    }
}
