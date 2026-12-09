package com.jdsnack.match;

import java.util.regex.Pattern;

final class MatchNarrative {
    private static final Pattern PERCENTAGE = Pattern.compile("(?i)\\d\\s*(?:[%％]|퍼센트|percent\\b)");
    private static final Pattern HIRING_FORECAST = Pattern.compile(
            "(?iu)(?:합격|채용|서류\\s*통과)\\s*(?:(?:할|될|하는|되는)\\s*)?(?:가능성|확률|률)"
                    + "|(?:hiring|acceptance|screening)[ -](?:chance|probability|odds)"
                    + "|(?:chance|probability|odds)\\s+of\\s+(?:getting hired|acceptance|passing)");

    private MatchNarrative() {}

    static boolean hasHiringForecast(String text) {
        return PERCENTAGE.matcher(text).find() && HIRING_FORECAST.matcher(text).find();
    }
}
