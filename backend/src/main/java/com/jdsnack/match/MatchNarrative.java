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
    private static final Pattern EXPLICIT_FORECAST = Pattern.compile(
            "(?iu)" + CHANCE + VALUE_SEPARATOR + PERCENTAGE
                    + "|" + PERCENTAGE + "\\s*(?:(?:의\\s*)?" + CHANCE + "|" + ENGLISH_CHANCE + ")"
                    + "|" + ENGLISH_CHANCE
                    + "\\s*(?:(?:is|are|of|at|about|around)\\s+|[:=]\\s*)*" + PERCENTAGE);
    // A decimal point inside a percentage does not end the sentence.
    private static final Pattern SENTENCE_BOUNDARY = Pattern.compile("(?<!\\d)\\.|\\.(?!\\d)|[!?。！？]|\\R");
    private static final Pattern RATE_VALUE = Pattern.compile("(?iu)" + RATE + VALUE_SEPARATOR + PERCENTAGE);
    private static final Pattern FORECAST_RATE_PREFIX = Pattern.compile(
            "(?:예상(?:되는)?|추정(?:되는)?|향후|앞으로)\\s*(?:서류\\s*)?$");
    // Link the rate to the forecast verb directly or through its reported predicate.
    private static final Pattern RATE_EXPECTATION = Pattern.compile(
            "\\s*(?:정도\\s*)?(?:(?:으?로|이?라고)|(?:더\\s+)?[가-힣]+"
                    + "(?:다고|라고|\\s+(?:것|거|듯)\\s*(?:으로|이?라고)?))?\\s*"
                    + "(?:예상|전망|예측|추정)(?=되|됩|될|됐|하|합|할|했|이[다라]|입|으|[^가-힣]|$)");
    private static final String RATE_PARTICLE = "\\s*(?:로|가|까지|를)?\\s*";
    private static final Pattern FORECAST_RATE_SUFFIX = Pattern.compile(
            RATE_PARTICLE + "[가-힣]*(?:겠|\\s*(?:가능성|확률))");
    private static final Pattern FUTURE_RATE_MODIFIER = Pattern.compile(
            RATE_PARTICLE + "[가-힣]*(?<modifierEnd>[가-힣])\\s*"
                    + "(?:수\\s*있(?:습|어|을|겠|다)|것|듯|거(?:라고|라|예요|고)?(?=[^가-힣]|$))");
    private static final Pattern RATE_ASSERTION = Pattern.compile(
            "\\s*(?:정도\\s*)?(?:(?:입니다|이다|이에요|예요)(?=\\s|\\p{Punct}|$)|(?=[,;]|$))");
    private static final Pattern MEASURED_RATE_CONTEXT = Pattern.compile(
            "(?<![가-힣])(?:지난|작년|재작년|전년|직전|이전|과거|당시|실적|집계|측정)");
    private static final Pattern CURRENT_APPLICATION = Pattern.compile("이번\\s*지원(?:에서)?의?\\s*(?:서류\\s*)?$");
    private static final Pattern APPLICANT_RATE_PREFIX = Pattern.compile("(?:귀하|지원자)의\\s*(?:서류\\s*)?$");

    private MatchNarrative() {}

    static boolean hasHiringForecast(String text) {
        if (EXPLICIT_FORECAST.matcher(text).find()) {
            return true;
        }
        for (String sentence : SENTENCE_BOUNDARY.split(text)) {
            if (hasRateForecast(sentence)) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasRateForecast(String sentence) {
        Matcher rate = RATE_VALUE.matcher(sentence);
        int previousRateEnd = 0;
        boolean measuredContext = false;
        while (rate.find()) {
            String prefix = sentence.substring(previousRateEnd, rate.start());
            String suffix = sentence.substring(rate.end());
            if (FORECAST_RATE_PREFIX.matcher(prefix).find() || RATE_EXPECTATION.matcher(suffix).lookingAt()
                    || FORECAST_RATE_SUFFIX.matcher(suffix).lookingAt() || hasFutureRateModifier(suffix)) {
                return true;
            }
            // Keep measured context across rates until the sentence switches to the applicant.
            boolean measuredInPrefix = MEASURED_RATE_CONTEXT.matcher(prefix).find();
            measuredContext = !CURRENT_APPLICATION.matcher(prefix).find()
                    && (measuredInPrefix || (measuredContext && !APPLICANT_RATE_PREFIX.matcher(prefix).find()));
            if (!measuredContext && RATE_ASSERTION.matcher(suffix).lookingAt()) {
                return true;
            }
            previousRateEnd = rate.end();
        }
        return false;
    }

    private static boolean hasFutureRateModifier(String suffix) {
        Matcher modifier = FUTURE_RATE_MODIFIER.matcher(suffix);
        if (!modifier.lookingAt()) {
            return false;
        }
        // Before 수 있다, 것, 거 or 듯, 높일 and 될 have ㄹ (coda index 8), while 개선한 does not.
        return (modifier.group("modifierEnd").charAt(0) - '가') % 28 == 8;
    }
}
