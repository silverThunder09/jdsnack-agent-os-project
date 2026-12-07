package com.jdsnack.analysis;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 저장된 JD 본문에 "회사: ..." / "직무: ..."처럼 명시된 라벨 값만 읽는다. 추론하지 않으며 AI를 호출하지 않는다.
 */
final class JdLabelExtractor {

    private static final int MAX_LENGTH = 100;
    private static final Pattern COMPANY_PATTERN =
            labelPattern("(?:회사명|회사|기업명|기업|company(?:[ \\t]+name)?)");
    private static final Pattern JOB_TITLE_PATTERN = labelPattern(
            "(?:모집[ \\t]*직무|채용[ \\t]*직무|채용[ \\t]*포지션|직무명|직무|포지션|job[ \\t]*title|position|role)"
    );

    private JdLabelExtractor() {
    }

    static String company(String jdText) {
        return find(jdText, COMPANY_PATTERN);
    }

    static String jobTitle(String jdText) {
        return find(jdText, JOB_TITLE_PATTERN);
    }

    // 줄 시작의 목록 기호를 허용하고, 콜론은 반각과 전각을 모두 받는다.
    private static Pattern labelPattern(String label) {
        return Pattern.compile(
                "^[ \\t\\-*\\u2022\\u00b7#\\[]*" + label + "[ \\t\\]]*[:\\uff1a][ \\t]*(.+?)[ \\t]*$",
                Pattern.CASE_INSENSITIVE | Pattern.MULTILINE | Pattern.UNICODE_CASE
        );
    }

    private static String find(String jdText, Pattern pattern) {
        if (jdText == null || jdText.isBlank()) {
            return null;
        }
        Matcher matcher = pattern.matcher(jdText);
        while (matcher.find()) {
            String value = matcher.group(1).strip();
            if (!value.isEmpty()) {
                return value.length() > MAX_LENGTH ? value.substring(0, MAX_LENGTH) : value;
            }
        }
        return null;
    }
}
