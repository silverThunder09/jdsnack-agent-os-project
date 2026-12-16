package com.jdsnack.agentinbox;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 마감일 문자열 해석 규칙. 인입과 기존 행 마이그레이션이 같은 함수를 쓰므로 여기서만 규칙을 확인한다.
 */
class DeadlineParserTest {

    private static final LocalDate RECEIVED_ON = LocalDate.of(2026, 12, 16);

    @Test
    void readsDatesWithAYear() {
        assertThat(DeadlineParser.parse("2026-12-22", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("2026.12.22", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("2026/12/22", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("2026년 12월 22일", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("마감 2026-12-22 (D-6)", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("~2026.01.05 까지", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 1, 5));
    }

    @Test
    void readsMonthAndDayWithTheReceiptYear() {
        assertThat(DeadlineParser.parse("12/22", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("12.22", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("12월 22일", RECEIVED_ON)).isEqualTo(LocalDate.of(2026, 12, 22));
        assertThat(DeadlineParser.parse("채용 마감 1/3", LocalDate.of(2027, 1, 1)))
                .isEqualTo(LocalDate.of(2027, 1, 3));
    }

    @Test
    void leavesValuesWithoutADateEmpty() {
        assertThat(DeadlineParser.parse(null, RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("   ", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("상시", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("상시채용 (연중)", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("채용시까지", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("2026-13-45", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("2/30", RECEIVED_ON)).isNull();
    }

    @Test
    void ignoresNumbersThatAreNotDates() {
        assertThat(DeadlineParser.parse("2026년 하반기 수시", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("3명 채용", RECEIVED_ON)).isNull();
    }
}
