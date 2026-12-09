package com.jdsnack.match;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class MatchNarrative {
    private static final String PERCENTAGE = "\\d+(?:\\.\\d+)?\\s*(?:[%％]p?|퍼센트(?:포인트)?|percent\\b)";
    private static final String RATE = "(?:합격|채용(?:\\s*전환)?|서류\\s*통과)\\s*[률율]";
    private static final String CHANCE = "(?:합격|채용|서류\\s*통과)\\s*(?:(?:할|될|하는|되는)\\s*)?(?:가능성|확률)";
    private static final String ENGLISH_CHANCE = "(?:(?:hiring|acceptance|screening)[ -](?:chance|probability|odds)"
            + "|(?:chance|probability|odds)\\s+of\\s+(?:getting hired|acceptance|passing))";
    private static final String VALUE_SEPARATOR = "\\s*(?:을|를|이|가|은|는|[:：=])?\\s*(?:(?:약|최대|최소|대략)\\s*)?";
    private static final String RATE_VALUE = RATE + VALUE_SEPARATOR + PERCENTAGE;
    private static final String EXPECTATION = "(?:예상|전망|예측|추정)";
    private static final Pattern EXPLICIT_FORECAST = Pattern.compile(
            "(?iu)" + CHANCE + VALUE_SEPARATOR + PERCENTAGE
                    + "|" + PERCENTAGE + "\\s*(?:(?:의\\s*)?" + CHANCE + "|" + ENGLISH_CHANCE + ")"
                    + "|" + ENGLISH_CHANCE
                    + "\\s*(?:(?:is|are|of|at|about|around)\\s+|[:=]\\s*)*" + PERCENTAGE);
    private static final Pattern RATE_FORECAST = Pattern.compile(
            "(?iu)(?:예상(?:되는)?|추정(?:되는)?|향후|앞으로)\\s*(?:서류\\s*)?" + RATE_VALUE
                    + "|이번\\s*지원(?:에서)?의?\\s*(?:서류\\s*)?" + RATE_VALUE
                    + "\\s*(?:정도\\s*)?(?:입니다|이다|이에요|예요)?(?=\\s*(?:$|[.!?。！？,;]))"
                    + "|" + RATE_VALUE + "\\s*(?:로|가|까지|를)?\\s*(?:"
                    + EXPECTATION + "(?=되|됩|될|됐|하|합|할|했|이[다라]|입|으|\\s|$|[.!?。！？,;])"
                    + "|[가-힣]*겠"
                    + "|[가-힣]*(?<modifierEnd>[가-힣])\\s*(?:수\\s*있(?:습|어|을|겠|다)|것|듯|가능성|확률|" + EXPECTATION + "))");

    private MatchNarrative() {}

    static boolean hasHiringForecast(String text) {
        if (EXPLICIT_FORECAST.matcher(text).find()) {
            return true;
        }
        Matcher rate = RATE_FORECAST.matcher(text);
        while (rate.find()) {
            String finalSyllable = rate.group("modifierEnd");
            // A future modifier such as 높일 or 될 has ㄹ (index 8) among the 28 Hangul codas.
            if (finalSyllable == null || (finalSyllable.charAt(0) - '가') % 28 == 8) {
                return true;
            }
        }
        return false;
    }
}
