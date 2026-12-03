package com.jdsnack.aicost;

import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 예상 비용(USD) = ((prompt - cached) x input + cached x cachedInput + (output + thinking) x output) / 1,000,000.
 * 토큰이 null이면 0으로 보고, 단가표에 없는 모델은 null(미계산)이다.
 */
@Component
public class AiCostCalculator {

    private static final BigDecimal ONE_MILLION = BigDecimal.valueOf(1_000_000);
    private static final int COST_SCALE = 6;

    private final AiCostProperties properties;

    public AiCostCalculator(AiCostProperties properties) {
        this.properties = properties;
    }

    public BigDecimal estimateUsd(String model, AiCallUsage usage) {
        AiCostProperties.ModelPrice price = model == null ? null : properties.prices().get(model);
        if (price == null || !price.isComplete()) {
            return null;
        }
        AiCallUsage tokens = usage == null ? AiCallUsage.EMPTY : usage;
        long prompt = value(tokens.promptTokens());
        long cached = Math.min(value(tokens.cachedTokens()), prompt);
        long output = value(tokens.outputTokens()) + value(tokens.thinkingTokens());

        BigDecimal total = price.inputPerMillionUsd().multiply(BigDecimal.valueOf(prompt - cached))
                .add(price.cachedInputOrInput().multiply(BigDecimal.valueOf(cached)))
                .add(price.outputPerMillionUsd().multiply(BigDecimal.valueOf(output)));
        return total.divide(ONE_MILLION, COST_SCALE, RoundingMode.HALF_UP);
    }

    /** 고정 환율이 설정되지 않았으면 null이다. */
    public BigDecimal toKrw(BigDecimal usd) {
        if (usd == null || properties.krwPerUsd() == null) {
            return null;
        }
        return usd.multiply(properties.krwPerUsd()).setScale(0, RoundingMode.HALF_UP);
    }

    private long value(Integer tokens) {
        return tokens == null || tokens < 0 ? 0 : tokens;
    }
}
