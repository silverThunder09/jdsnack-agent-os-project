package com.jdsnack.aicost;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

import java.math.BigDecimal;
import java.util.Map;

/**
 * 모델별 단가표와 원화 환율, 로그 보관 기간.
 * 모델명에 점이 있으므로 설정 키는 {@code jdsnack.ai-cost.prices.[gemini-2.5-flash].input-per-million-usd}처럼 대괄호로 쓴다.
 * 현재 쓰는 모델({@code GEMINI_MODEL})의 단가는 {@code currentModelPrice}(env)로 줄 수 있고, 있으면 단가표보다 우선한다.
 * 모델을 바꿀 때 코드나 단가표를 고치지 않고 env만 바꾸면 된다.
 */
@ConfigurationProperties(prefix = "jdsnack.ai-cost")
public record AiCostProperties(
        Map<String, ModelPrice> prices,
        BigDecimal krwPerUsd,
        Integer logRetentionDays,
        String currentModel,
        ModelPrice currentModelPrice
) {

    public AiCostProperties(Map<String, ModelPrice> prices, BigDecimal krwPerUsd, Integer logRetentionDays) {
        this(prices, krwPerUsd, logRetentionDays, null, null);
    }

    /** env로 준 현재 모델 단가가 완전하면 그것을, 아니면 단가표 값을 쓴다. 둘 다 없으면 null. */
    public ModelPrice priceFor(String model) {
        if (model == null) {
            return null;
        }
        if (model.equals(currentModel) && currentModelPrice != null && currentModelPrice.isComplete()) {
            return currentModelPrice;
        }
        return prices.get(model);
    }

    @ConstructorBinding
    public AiCostProperties {
        currentModel = currentModel == null || currentModel.isBlank() ? null : currentModel.trim();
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
