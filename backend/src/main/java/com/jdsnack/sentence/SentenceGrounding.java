package com.jdsnack.sentence;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * AI가 고친 문장을 이력서와 대조한다. 프롬프트만으로는 없는 내용이 들어가는 것을 막지 못해 서버가 한 번 더 확인한다.
 *
 * <ul>
 *   <li>모델이 비워 둔 <code>{{안내 문구}}</code>는 사용자가 채울 빈칸으로 바꾼다.</li>
 *   <li>이력서에 없는 숫자와 영문 기술 이름은 빈칸으로 바꿔 완성된 문장으로 내보내지 않는다.</li>
 *   <li>우리말 경험은 바꿔 쓴 말과 지어낸 말을 확실히 가를 수 없어, 이력서에 없는 말을 따로 알린다.</li>
 * </ul>
 */
final class SentenceGrounding {

    static final String NUMBER_LABEL = "실제 숫자";
    static final String TERM_LABEL = "실제로 쓴 기술";
    private static final String DEFAULT_LABEL = "직접 채울 내용";
    private static final int MAX_LABEL_LENGTH = 30;
    private static final int MAX_UNVERIFIED_WORDS = 6;

    private static final String NUMBER = "(?<![A-Za-z0-9.])\\d+(?:[,.]\\d+)*";
    private static final String LATIN_UNIT = "ms|s|tps|rps|qps|kb|mb|gb|tb|k|m";
    private static final Pattern NUMBER_PATTERN = Pattern.compile(NUMBER);
    private static final Pattern CHECKED = Pattern.compile("\\{\\{(?<blank>[^{}]*)}}|(?<number>" + NUMBER
            + ")(?<unit>\\s?(?i:" + LATIN_UNIT + ")(?![A-Za-z]))?|(?<term>(?<![A-Za-z0-9%])[A-Za-z][A-Za-z0-9]*(?:[.-][A-Za-z0-9]+)*[+#]*)");
    private static final Pattern UNIT = Pattern.compile("\\s?(%|퍼센트|개월|시간|배|건|명|개|초|분|일|주|년|월|회|번|만|천|억|원"
            + "|(?:" + LATIN_UNIT + ")(?![a-z]))", Pattern.CASE_INSENSITIVE);
    private static final Pattern KOREAN_WORD = Pattern.compile("[가-힣]{2,}");
    /** 경험을 주장하지 않는 연결 표현. 앞 두 글자로 비교한다. */
    private static final Set<String> CONNECTIVES = Set.of(
            "통해", "통한", "위해", "위한", "대한", "대해", "따라", "따른", "관련", "함께", "이를", "있는", "있도", "있습",
            "했습", "했고", "했던", "하여", "하였", "하고", "하며", "하는", "하도", "되는", "되도", "또한", "그리", "기반", "바탕", "활용", "사용",
            "이용", "수행", "진행", "과정", "경험", "업무"
    );

    private final String resumeText;
    private final String resumeLower;
    private final String resumeCompact;

    SentenceGrounding(String resumeText) {
        this.resumeText = resumeText;
        this.resumeLower = resumeText.toLowerCase(Locale.ROOT);
        this.resumeCompact = compact(resumeLower);
    }

    SentenceEdit check(SentenceEdit edit) {
        String improved = edit.improved();
        StringBuilder text = new StringBuilder();
        List<SentenceBlank> blanks = new ArrayList<>();
        Set<String> unverified = new LinkedHashSet<>();
        Matcher matcher = CHECKED.matcher(improved);
        int offset = 0;
        while (matcher.find()) {
            appendLiteral(improved.substring(offset, matcher.start()), text, unverified);
            offset = matcher.end();
            if (matcher.group("blank") != null) {
                appendBlank(label(matcher.group("blank")), text, blanks);
            } else if (matcher.group("number") != null) {
                if (hasNumber(matcher.group("number"), unitAt(improved, matcher.end("number")))) {
                    text.append(matcher.group("number"));
                } else {
                    appendBlank(NUMBER_LABEL, text, blanks);
                }
                text.append(matcher.group("unit") == null ? "" : matcher.group("unit"));
            } else if (hasTerm(matcher.group())) {
                text.append(matcher.group());
            } else {
                appendBlank(TERM_LABEL, text, blanks);
            }
        }
        appendLiteral(improved.substring(offset), text, unverified);
        return new SentenceEdit(edit.original(), text.toString(), edit.reason(), List.copyOf(blanks),
                unverified.stream().limit(MAX_UNVERIFIED_WORDS).toList());
    }

    private void appendLiteral(String literal, StringBuilder text, Set<String> unverified) {
        Matcher words = KOREAN_WORD.matcher(literal);
        while (words.find()) {
            // 숫자, 기술 이름, 빈칸 바로 뒤에 붙은 단위와 조사는 따로 보지 않는다.
            boolean attached = words.start() == 0 && !text.isEmpty();
            if (!attached && !hasWord(words.group())) {
                unverified.add(words.group());
            }
        }
        // 짝이 맞지 않아 빈칸으로 읽지 못한 중괄호는 사용자에게 보이지 않게 지운다.
        text.append(literal.replace("{{", "").replace("}}", ""));
    }

    /** 조사와 어미가 달라도 같은 말로 보도록 앞 두 글자로 찾는다. `줄이고`와 `줄였다`처럼 활용만 다른 말도 같은 말이다. */
    private boolean hasWord(String word) {
        String stem = word.substring(0, 2);
        if (CONNECTIVES.contains(stem) || resumeText.contains(stem)) {
            return true;
        }
        boolean conjugated = stem.charAt(1) >= '아' && stem.charAt(1) <= '잏';
        return conjugated && Pattern.compile(stem.charAt(0) + "[아-잏]").matcher(resumeText).find();
    }

    /** {@code Apache Kafka}나 {@code CI/CD}처럼 같은 종류의 빈칸이 이어지면 한 칸으로 둔다. */
    private static void appendBlank(String label, StringBuilder text, List<SentenceBlank> blanks) {
        if (!blanks.isEmpty()) {
            SentenceBlank last = blanks.get(blanks.size() - 1);
            if (last.label().equals(label) && text.substring(last.end()).matches("[\\s/]*")) {
                text.setLength(last.end());
                return;
            }
        }
        int start = text.length();
        text.append('[').append(label).append(']');
        blanks.add(new SentenceBlank(start, text.length(), label));
    }

    private static String label(String raw) {
        String label = raw.strip().replaceAll("\\s+", " ");
        if (label.isEmpty()) {
            return DEFAULT_LABEL;
        }
        return label.length() <= MAX_LABEL_LENGTH ? label : label.substring(0, MAX_LABEL_LENGTH);
    }

    /** 단위가 붙은 숫자는 단위까지 같아야 같은 수치로 본다. 이력서의 3개월이 3배의 근거가 되지 않게 한다. */
    private boolean hasNumber(String number, String unit) {
        String value = number.replace(",", "");
        Matcher numbers = NUMBER_PATTERN.matcher(resumeText);
        while (numbers.find()) {
            if (numbers.group().replace(",", "").equals(value)
                    && (unit.isEmpty() || unit.equals(unitAt(resumeText, numbers.end())))) {
                return true;
            }
        }
        return false;
    }

    private static String unitAt(String text, int index) {
        Matcher unit = UNIT.matcher(text).region(index, text.length());
        if (!unit.lookingAt()) {
            return "";
        }
        String value = unit.group(1).toLowerCase(Locale.ROOT);
        return value.equals("퍼센트") ? "%" : value;
    }

    /** 짧은 이름은 다른 단어의 일부와 겹치기 쉬워 단어 단위로, 긴 이름은 띄어쓰기와 기호를 빼고 비교한다. */
    private boolean hasTerm(String term) {
        String lower = term.toLowerCase(Locale.ROOT);
        if (lower.length() <= 3) {
            return Pattern.compile("(?<![a-z0-9])" + Pattern.quote(lower) + "s?(?![a-z0-9+#])").matcher(resumeLower).find();
        }
        return resumeCompact.contains(compact(lower));
    }

    private static String compact(String lower) {
        return lower.replaceAll("[\\s._/-]+", "");
    }
}
