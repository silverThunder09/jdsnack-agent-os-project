package com.jdsnack.agentinbox;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 에이전트가 보낸 자유 문자열 마감일에서 날짜를 읽는다.
 *
 * <p>{@code 2026-12-22}, {@code 2026.12.22}, {@code 2026/12/22}, {@code 2026년 12월 22일},
 * {@code 12/22}처럼 날짜로 읽히면 {@link LocalDate}로 돌려주고, {@code 상시}, {@code 채용시},
 * 빈 값처럼 날짜가 없으면 {@code null}을 돌려준다. 연도가 없는 값은 그 공고를 받은 해(한국 시각)로
 * 채운다. 다만 그렇게 채운 날짜가 받은 날보다 {@link #YEAR_ROLLOVER_GRACE_DAYS}일을 넘겨 과거면
 * 다음 해의 마감으로 본다(12월에 받은 {@code 1/2} → 다음 해 1월 2일). 인입과 기존 행 마이그레이션이
 * 같은 규칙을 쓰도록 이 클래스 하나에 둔다.
 */
public final class DeadlineParser {

    /** 서비스의 하루 경계와 "올해" 판단 기준이다. */
    public static final ZoneId SERVICE_ZONE = ZoneId.of("Asia/Seoul");

    /**
     * 연도가 없는 마감일을 받은 해로 채운 값이 받은 날보다 이 일수보다 더 과거면 다음 해로 넘긴다.
     *
     * <p>연말에 들어온 다음 해 초 마감({@code 1/2})을 받은 해로 채우면 이미 지난 공고가 되어
     * 목록의 {@code 마감 지남} 칩·{@code expiredCount}·{@code purge-expired} 삭제 대상에 들어간다. 반대로 며칠 늦게
     * 도착한 공고의 지난 마감을 다음 해로 넘기면 살아 있는 공고를 1년 미룬 것으로 보이므로,
     * 경계는 한 달로 둔다(정확히 이 일수만큼 과거면 받은 해 그대로 둔다). 값은 여기서만 바꾼다.
     */
    public static final int YEAR_ROLLOVER_GRACE_DAYS = 30;

    /** 연도가 있는 날짜. {@code 2026-12-22}, {@code 2026.12.22}, {@code 2026년 12월 22일}을 읽는다. */
    private static final Pattern WITH_YEAR = Pattern.compile(
            "(\\d{4})\\s*[-./년]\\s*(\\d{1,2})\\s*[-./월]\\s*(\\d{1,2})\\s*일?"
    );

    /** 연도가 없는 날짜. {@code 12/22}, {@code 12.22}, {@code 12월 22일}을 읽는다. */
    private static final Pattern WITHOUT_YEAR = Pattern.compile(
            "(?<!\\d)(\\d{1,2})\\s*[-./월]\\s*(\\d{1,2})\\s*일?(?!\\d)"
    );

    private DeadlineParser() {
    }

    /**
     * @param deadline 자유 문자열 마감일
     * @param receivedOn 그 공고를 받은 날. 연도가 없는 마감일의 연도를 이 해로 채우고, 한 달 넘게
     *                   과거면 다음 해로 넘긴다.
     * @return 읽은 날짜, 날짜가 없거나 달력에 없는 값이면 {@code null}
     */
    public static LocalDate parse(String deadline, LocalDate receivedOn) {
        if (deadline == null || deadline.isBlank()) {
            return null;
        }

        Matcher withYear = WITH_YEAR.matcher(deadline);
        if (withYear.find()) {
            return toDate(
                    Integer.parseInt(withYear.group(1)),
                    Integer.parseInt(withYear.group(2)),
                    Integer.parseInt(withYear.group(3))
            );
        }

        Matcher withoutYear = WITHOUT_YEAR.matcher(deadline);
        if (withoutYear.find() && receivedOn != null) {
            return withReceiptYear(
                    Integer.parseInt(withoutYear.group(1)),
                    Integer.parseInt(withoutYear.group(2)),
                    receivedOn
            );
        }

        return null;
    }

    /**
     * 연도가 없는 월·일을 받은 해로 채우고, 그 값이 받은 날보다 한 달 넘게 과거면 다음 해로 넘긴다.
     */
    private static LocalDate withReceiptYear(int month, int day, LocalDate receivedOn) {
        LocalDate inReceiptYear = toDate(receivedOn.getYear(), month, day);
        if (inReceiptYear == null) {
            return null;
        }
        LocalDate rolloverThreshold = receivedOn.minusDays(YEAR_ROLLOVER_GRACE_DAYS);
        if (inReceiptYear.isBefore(rolloverThreshold)) {
            LocalDate inNextYear = toDate(receivedOn.getYear() + 1, month, day);
            return inNextYear != null ? inNextYear : inReceiptYear;
        }
        return inReceiptYear;
    }

    private static LocalDate toDate(int year, int month, int day) {
        try {
            return LocalDate.of(year, month, day);
        } catch (DateTimeException exception) {
            return null;
        }
    }
}
