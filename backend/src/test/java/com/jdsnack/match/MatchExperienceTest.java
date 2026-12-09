package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Clock;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** AC-06 / TC-09 */
class MatchExperienceTest {
    private static final Clock CLOCK = Clock.fixed(
            Instant.parse("2025-11-30T15:00:00Z"), MatchExperience.SEOUL_CLOCK.getZone());
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void mergesOverlappingPeriodsAndUsesTheCurrentSeoulMonth() {
        String first = "A사 2023.01 ~ 2023.12";
        String second = "B사 2023년 10월 – 2024년 3월";
        String ongoing = "C사 2025-09-05 ~ 재직 중";
        String resume = String.join("\n", first, second, ongoing);

        var result = compare(new JdSections.Experience("1~2년", 1, 2),
                resume, ongoing, first, second, first, "존재하지 않는 기간 2010.01 ~ 2025.11");

        assertThat(result).isEqualTo(new MatchExperience(19, 1, 2, MatchExperience.Status.WITHIN, null));
    }

    @ParameterizedTest
    @CsvSource({
            "3, 5, BELOW", "1, 2, WITHIN", "2, 2, WITHIN", "0, 1, ABOVE", "0, 0, ABOVE",
            "2, , WITHIN", ", 2, WITHIN", ", , UNKNOWN", "4, 2, UNKNOWN"
    })
    void comparesMonthsAtBothBoundaries(Integer min, Integer max, MatchExperience.Status expected) {
        String period = "2022/01 - 2023/12";
        var result = compare(new JdSections.Experience("조건 원문", min, max), period, period);

        assertThat(result.resumeMonths()).isEqualTo(24);
        assertThat(result.status()).isEqualTo(expected);
        if (expected == MatchExperience.Status.BELOW) {
            assertThat(result.warning()).contains("3년", "미달");
        } else if (expected == MatchExperience.Status.ABOVE) {
            if (max == 0) {
                assertThat(result.warning()).isEqualTo("신입 대상 공고이며, 이력서에서 경력이 확인됩니다.");
            } else {
                assertThat(result.warning()).contains(max + "년", "초과");
            }
        } else {
            assertThat(result.warning()).isNull();
        }
    }

    @Test
    void usesUnknownWhenConditionOrVerifiableDatesAreMissing() {
        String valid = "2021.01 ~ 2021.01";
        String reversed = "2024.05 ~ 2024.01";
        String future = "2025.08 ~ 2026.04";
        String yearOnly = "2020 ~ 2023";
        String resume = String.join("\n", reversed, future, yearOnly);

        assertThat(compare(null, valid, valid))
                .isEqualTo(new MatchExperience(1, null, null, MatchExperience.Status.UNKNOWN, null));
        assertThat(compare(new JdSections.Experience("신입", 0, 0), resume, reversed, future, yearOnly, valid))
                .isEqualTo(new MatchExperience(null, 0, 0, MatchExperience.Status.UNKNOWN, null));
        assertThat(compare(new JdSections.Experience("경력무관", null, null), valid, valid))
                .isEqualTo(new MatchExperience(1, null, null, MatchExperience.Status.UNKNOWN, null));
    }

    private MatchExperience compare(JdSections.Experience condition, String resume, String... excerpts) {
        var periods = mapper.createArrayNode();
        List.of(excerpts).forEach(excerpt -> periods.addObject().put("evidence", excerpt));
        return MatchExperience.fromAi(condition, periods, resume, CLOCK);
    }
}
