package com.jdsnack.match;

import com.fasterxml.jackson.databind.JsonNode;

import java.time.Clock;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

public record MatchExperience(
        Integer resumeMonths,
        Integer requiredMinYears,
        Integer requiredMaxYears,
        Status status,
        String warning
) {
    static final Clock SEOUL_CLOCK = Clock.system(ZoneId.of("Asia/Seoul"));
    private static final int MAX_PERIODS = 10;
    private static final String YEAR_MONTH = "((?:19|20)\\d{2})\\s*(?:[./-]|년)\\s*(0?[1-9]|1[0-2])(?!\\d)"
            + "(?:\\s*(?:월(?:\\s*\\d{1,2}일)?|[./-]\\s*\\d{1,2}(?!\\d)))?\\.?";
    private static final Pattern PERIOD = Pattern.compile(
            "(?<!\\d)" + YEAR_MONTH + "\\s*[~～∼–—-]\\s*(?:" + YEAR_MONTH + "|재직\\s*중|현재)");

    public enum Status { WITHIN, BELOW, ABOVE, UNKNOWN }

    static MatchExperience fromAi(JdSections.Experience condition, JsonNode candidates, String resumeText, Clock clock) {
        YearMonth current = YearMonth.now(clock);
        List<Period> periods = new ArrayList<>();
        if (candidates.isArray()) {
            for (int index = 0; index < Math.min(MAX_PERIODS, candidates.size()); index++) {
                String candidate = MatchAssessments.normalizedText(candidates.path(index).path("evidence"));
                String excerpt = MatchAssessments.verifiedQuote(candidate, resumeText);
                if (excerpt == null) continue;

                var dates = PERIOD.matcher(excerpt);
                if (!dates.find()) continue;

                YearMonth start = YearMonth.of(Integer.parseInt(dates.group(1)), Integer.parseInt(dates.group(2)));
                YearMonth end = dates.group(3) == null ? current
                        : YearMonth.of(Integer.parseInt(dates.group(3)), Integer.parseInt(dates.group(4)));
                if (!start.isAfter(end) && !end.isAfter(current)) periods.add(new Period(start, end));
            }
        }
        return compare(condition, totalMonths(periods));
    }

    static MatchExperience compare(JdSections.Experience condition, Integer resumeMonths) {
        Integer min = condition == null ? null : condition.minYears();
        Integer max = condition == null ? null : condition.maxYears();
        if (resumeMonths == null || (min == null && max == null) || (min != null && max != null && min > max)) {
            return new MatchExperience(resumeMonths, min, max, Status.UNKNOWN, null);
        }
        if (min != null && resumeMonths < min * 12) {
            return new MatchExperience(resumeMonths, min, max, Status.BELOW,
                    "이력서에서 확인한 경력이 공고의 최소 경력 " + min + "년에 미달합니다.");
        }
        if (max != null && resumeMonths > max * 12) {
            String warning = min != null && min == 0 && max == 0
                    ? "신입 대상 공고이며, 이력서에서 경력이 확인됩니다."
                    : "이력서에서 확인한 경력이 공고의 최대 경력 " + max + "년을 초과합니다.";
            return new MatchExperience(resumeMonths, min, max, Status.ABOVE, warning);
        }
        return new MatchExperience(resumeMonths, min, max, Status.WITHIN, null);
    }

    private static Integer totalMonths(List<Period> periods) {
        if (periods.isEmpty()) return null;
        periods.sort(Comparator.comparing(Period::start));

        int months = 0;
        YearMonth countedThrough = periods.get(0).start().minusMonths(1);
        for (Period period : periods) {
            if (!period.end().isAfter(countedThrough)) continue;
            YearMonth firstUncounted = countedThrough.isBefore(period.start())
                    ? period.start() : countedThrough.plusMonths(1);
            months += (int) ChronoUnit.MONTHS.between(firstUncounted, period.end()) + 1;
            countedThrough = period.end();
        }
        return months;
    }

    private record Period(YearMonth start, YearMonth end) {}
}
