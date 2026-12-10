package com.jdsnack.match;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class MatchNarrativeTest {

    // AC-05 / TC-07: 이미 측정한 성과는 서술 방식과 관계없이 보존한다.
    @ParameterizedTest
    @ValueSource(strings = {
            "합격률을 25% 향상시켰습니다",
            "채용 전환율 30% 개선",
            "서류 합격률을 25% 높였습니다",
            "서류 통과율 25.5%p 개선",
            "지난 분기 합격률은 25%입니다",
            "집계 결과 서류 통과율은 25.5%입니다",
            "합격률을 25% 높였습니다. 다음 프로젝트의 성과를 예상합니다",
            "프로젝트에서 서류 합격률을 25% 높였고 다음 분기 서비스 개선을 예상합니다",
            "지난 분기 서류 통과율은 25.5%였으며 다음 분기 지원자 수 증가를 전망합니다",
            "예상보다 서류 합격률을 25% 향상시켰습니다",
            "서류 합격률을 25% 높였고 다음 프로젝트에도 적용할 수 있습니다",
            "서류 합격률을 25% 개선한 것입니다",
            "합격률을 25%까지 높일 수 있었습니다",
            "합격 가능성을 설명했습니다. 응답 시간은 25% 줄었습니다",
            "합격 가능성을 분석해 서류 합격률을 25% 개선했습니다"
    })
    void preservesMeasuredResults(String text) {
        assertThat(MatchNarrative.hasHiringForecast(text)).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "채용될 확률은 80%입니다",
            "합격 가능성 70%",
            "합격률은 80%입니다",
            "귀하의 서류 통과율은 70%입니다",
            "합격률이 25% 높아진다고 예상합니다",
            "합격률이 25% 더 높아진다고 예상합니다",
            "합격률은 80%라고 예측합니다",
            "합격률이 25% 높은 것으로 예상됩니다",
            "합격률이 25.5% 높은 것으로 예상됩니다",
            "합격률 80% 가능성이 있습니다",
            "지난 분기 합격률은 25%였습니다. 귀하의 서류 통과율은 70%입니다",
            "지난 분기 합격률은 25%였고 이번 지원의 서류 통과율은 70%로 예상됩니다",
            "지난 분기 합격률과 비교하면 이번 지원의 합격률은 80%입니다",
            "서류 통과율은 60%로 예상됩니다",
            "서류 통과율은 60%로 예측했습니다",
            "향후 채용 전환율은 30%입니다",
            "이번 지원의 합격률은 80%입니다",
            "서류 합격률을 25% 높일 수 있습니다",
            "서류 통과율은 60퍼센트가 될 것입니다",
            "합격률을 25.5%p 향상시킬 것으로 전망합니다",
            "예상 채용률은 60%입니다",
            "80%의 채용 가능성",
            "The probability of getting hired is 80%",
            "There is an 80% chance of getting hired",
            "서류 합격률을 25% 향상시켰습니다. 채용될 확률은 80%입니다"
    })
    void detectsHiringForecasts(String text) {
        assertThat(MatchNarrative.hasHiringForecast(text)).isTrue();
    }
}
