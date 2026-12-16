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

    /**
     * 연말에 받은 다음 해 초 마감은 다음 해로 읽는다. 받은 해로 채우면 이미 지난 공고가 되어
     * 마감 지남 칩·expiredCount·purge-expired 대상이 된다.
     */
    @Test
    void readsEarlyNextYearDeadlineAsNextYearAtTheYearEnd() {
        assertThat(DeadlineParser.parse("1/2", LocalDate.of(2026, 12, 31))).isEqualTo(LocalDate.of(2027, 1, 2));
        assertThat(DeadlineParser.parse("01.02", LocalDate.of(2026, 12, 31))).isEqualTo(LocalDate.of(2027, 1, 2));
        assertThat(DeadlineParser.parse("1월 2일 마감", LocalDate.of(2026, 12, 20)))
                .isEqualTo(LocalDate.of(2027, 1, 2));
    }

    /** 경계: 받은 해로 채운 값이 정확히 허용 일수(30일)만큼 과거면 그대로 두고, 하루만 넘어도 다음 해로 넘긴다. */
    @Test
    void keepsTheReceiptYearUpToTheGracePeriod() {
        // 2026-02-10은 2026-03-12보다 정확히 30일 전이다.
        assertThat(DeadlineParser.parse("2/10", LocalDate.of(2026, 3, 12))).isEqualTo(LocalDate.of(2026, 2, 10));
        assertThat(DeadlineParser.parse("2/10", LocalDate.of(2026, 3, 13))).isEqualTo(LocalDate.of(2027, 2, 10));
        assertThat(DeadlineParser.parse("12/2", LocalDate.of(2026, 12, 1))).isEqualTo(LocalDate.of(2026, 12, 2));
        assertThat(DeadlineParser.parse("12/22", LocalDate.of(2026, 12, 31)))
                .isEqualTo(LocalDate.of(2026, 12, 22));
    }

    /**
     * 경계: 받은 해로 채운 값이 미래인 경우는 그대로 둔다(이 규칙은 과거 방향으로만 넘긴다).
     * 다음 해 초에 받은 `12/30`처럼 한 해 앞을 가리키는 문자열은 판단하지 않고 받은 해로 둔다.
     */
    @Test
    void keepsFutureDatesInTheReceiptYear() {
        assertThat(DeadlineParser.parse("12/30", LocalDate.of(2026, 1, 5))).isEqualTo(LocalDate.of(2026, 12, 30));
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
        // 받은 해에도 다음 해에도 없는 날은 비워 둔다.
        assertThat(DeadlineParser.parse("2/30", LocalDate.of(2026, 12, 31))).isNull();
    }

    @Test
    void ignoresNumbersThatAreNotDates() {
        assertThat(DeadlineParser.parse("2026년 하반기 수시", RECEIVED_ON)).isNull();
        assertThat(DeadlineParser.parse("3명 채용", RECEIVED_ON)).isNull();
    }
}
