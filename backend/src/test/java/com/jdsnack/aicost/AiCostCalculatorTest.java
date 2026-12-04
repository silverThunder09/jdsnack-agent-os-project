package com.jdsnack.aicost;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** TC-05: 단가표 비용 계산과 미등록 모델, 원화 환산. */
class AiCostCalculatorTest {

    private final AiCostCalculator calculator = new AiCostCalculator(GeminiCallLogFixture.prices());

    @Test
    void chargesUncachedInputCachedInputAndOutputIncludingThinking() {
        BigDecimal cost = calculator.estimateUsd("test-model", new AiCallUsage(1_000_000, 100_000, 50_000, 400_000));

        // 600k x 0.30 + 400k x 0.03 + 150k x 2.50 = 0.18 + 0.012 + 0.375
        assertThat(cost).isEqualByComparingTo("0.567");
    }

    @Test
    void treatsMissingTokensAsZero() {
        assertThat(calculator.estimateUsd("test-model", AiCallUsage.EMPTY)).isEqualByComparingTo("0");
        assertThat(calculator.estimateUsd("test-model", null)).isEqualByComparingTo("0");
    }

    @Test
    void unknownModelIsNotCosted() {
        assertThat(calculator.estimateUsd("unknown-model", new AiCallUsage(10, 10, 10, 0))).isNull();
        assertThat(calculator.estimateUsd(null, new AiCallUsage(10, 10, 10, 0))).isNull();
    }

    @Test
    void cachedPriceFallsBackToInputPrice() {
        var calculatorWithoutCachedPrice = new AiCostCalculator(new AiCostProperties(
                Map.of("m", new AiCostProperties.ModelPrice(new BigDecimal("1.00"), null, new BigDecimal("2.00"))),
                null,
                null
        ));

        assertThat(calculatorWithoutCachedPrice.estimateUsd("m", new AiCallUsage(1_000_000, 0, 0, 500_000)))
                .isEqualByComparingTo("1.0");
    }

    @Test
    void convertsToKrwOnlyWhenRateIsConfigured() {
        assertThat(calculator.toKrw(new BigDecimal("0.5"))).isEqualByComparingTo("700");
        assertThat(new AiCostCalculator(new AiCostProperties(null, null, null)).toKrw(BigDecimal.ONE)).isNull();
    }

    @Test
    void currentModelEnvPriceIsUsedForModelsMissingFromTheTable() {
        var properties = new AiCostProperties(
                Map.of("test-model", new AiCostProperties.ModelPrice(new BigDecimal("0.30"), null, new BigDecimal("2.50"))),
                null,
                null,
                "gemini-new-model",
                new AiCostProperties.ModelPrice(new BigDecimal("2.00"), new BigDecimal("0.20"), new BigDecimal("12.00"))
        );
        var envCalculator = new AiCostCalculator(properties);

        // 800k x 2.00 + 200k x 0.20 + 100k x 12.00 = 1.6 + 0.04 + 1.2
        assertThat(envCalculator.estimateUsd("gemini-new-model", new AiCallUsage(1_000_000, 50_000, 50_000, 200_000)))
                .isEqualByComparingTo("2.84");
        assertThat(envCalculator.estimateUsd("test-model", new AiCallUsage(1_000_000, 0, 0, 0)))
                .isEqualByComparingTo("0.30");
    }

    @Test
    void currentModelEnvPriceOverridesTheTableAndIncompleteEnvIsIgnored() {
        var table = Map.of("m", new AiCostProperties.ModelPrice(new BigDecimal("1.00"), null, new BigDecimal("1.00")));
        var overridden = new AiCostCalculator(new AiCostProperties(table, null, null, "m",
                new AiCostProperties.ModelPrice(new BigDecimal("3.00"), null, new BigDecimal("3.00"))));
        var incomplete = new AiCostCalculator(new AiCostProperties(table, null, null, "m",
                new AiCostProperties.ModelPrice(null, null, new BigDecimal("3.00"))));

        assertThat(overridden.estimateUsd("m", new AiCallUsage(1_000_000, 0, 0, 0))).isEqualByComparingTo("3.0");
        assertThat(incomplete.estimateUsd("m", new AiCallUsage(1_000_000, 0, 0, 0))).isEqualByComparingTo("1.0");
    }

    @Test
    void defaultRetentionIsNinetyDays() {
        assertThat(new AiCostProperties(null, null, null).logRetentionDays()).isEqualTo(90);
    }
}
