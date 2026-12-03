package com.jdsnack.aicost;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.math.BigDecimal;
import java.util.Map;

/**
 * 모델별 단가표와 원화 환율, 로그 보관 기간.
 * 모델명에 점이 있으므로 설정 키는 {@code jdsnack.ai-cost.prices.[gemini-2.5-flash].input-per-million-usd}처럼 대괄호로 쓴다.
 */
@ConfigurationProperties(prefix = "jdsnack.ai-cost")
public record AiCostProperties(
        Map<String, ModelPrice> prices,
        BigDecimal krwPerUsd,
        Integer logRetentionDays
) {

    public AiCostProperties {
        prices = prices == null ? Map.of() : Map.copyOf(prices);
        logRetentionDays = logRetentionDays == null || logRetentionDays < 1 ? 90 : logRetentionDays;
    }

    public record ModelPrice(
            BigDecimal inputPerMillionUsd,
            BigDecimal cachedInputPerMillionUsd,
            BigDecimal outputPerMillionUsd
    ) {

        BigDecimal cachedInputOrInput() {
            return cachedInputPerMillionUsd == null ? inputPerMillionUsd : cachedInputPerMillionUsd;
        }

        boolean isComplete() {
            return inputPerMillionUsd != null && outputPerMillionUsd != null;
        }
    }
}
