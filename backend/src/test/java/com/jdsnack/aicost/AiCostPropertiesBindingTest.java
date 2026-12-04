package com.jdsnack.aicost;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

/** GEMINI_MODEL과 현재 모델 단가 env가 실제 설정 키로 바인딩되는지 확인한다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "GEMINI_MODEL=gemini-next-test",
        "JDSNACK_AI_COST_INPUT_PER_MILLION_USD=2.00",
        "JDSNACK_AI_COST_OUTPUT_PER_MILLION_USD=12.00"
})
class AiCostPropertiesBindingTest {

    @Autowired
    private AiCostProperties properties;

    @Autowired
    private AiCostCalculator calculator;

    @Test
    void bindsCurrentModelPriceFromEnvironment() {
        assertThat(properties.currentModel()).isEqualTo("gemini-next-test");
        assertThat(properties.currentModelPrice().cachedInputPerMillionUsd()).isNull();
        assertThat(calculator.estimateUsd("gemini-next-test", new AiCallUsage(1_000_000, 1_000_000, 0, 0)))
                .isEqualByComparingTo(new BigDecimal("14.0"));
        assertThat(calculator.estimateUsd("gemini-2.5-flash", new AiCallUsage(1_000_000, 0, 0, 0)))
                .isEqualByComparingTo(new BigDecimal("0.30"));
    }
}
