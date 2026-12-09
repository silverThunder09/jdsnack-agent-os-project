package com.jdsnack.match;

import java.util.regex.Pattern;

final class MatchNarrative {
    private static final Pattern PERCENTAGE = Pattern.compile("(?i)\\d\\s*(?:[%％]|퍼센트|percent\\b)");
    private static final String MEASURED_RATE_OUTCOME =
            "(?:을|를|이|가|은|는)?\\s*(?:약\\s*)?\\d+(?:\\.\\d+)?\\s*(?:[%％]p?|퍼센트(?:포인트)?|percent\\b)"
                    + "\\s*(?:로\\s*)?(?:높였|낮췄|올렸|줄였|늘렸|개선했|향상됐|증가했|감소했|기록했|달성했|이었|였)"
                    + "(?:습니다|다|고|으며)";
    private static final Pattern HIRING_FORECAST = Pattern.compile(
            "(?iu)(?:합격|채용|서류\\s*통과)\\s*(?:(?:할|될|하는|되는)\\s*)?"
                    + "(?:가능성|확률|률(?!" + MEASURED_RATE_OUTCOME + "))"
                    + "|(?:hiring|acceptance|screening)[ -](?:chance|probability|odds)"
                    + "|(?:chance|probability|odds)\\s+of\\s+(?:getting hired|acceptance|passing)");

    private MatchNarrative() {}

    static boolean hasHiringForecast(String text) {
        return PERCENTAGE.matcher(text).find() && HIRING_FORECAST.matcher(text).find();
    }
}
