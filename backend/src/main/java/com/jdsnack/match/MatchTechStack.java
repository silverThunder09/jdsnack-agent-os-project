package com.jdsnack.match;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

public record MatchTechStack(List<String> matched, List<Similar> similar, List<String> missing) {
    private static final int MAX_ITEMS = 10;
    private static final Map<String, String> ALTERNATIVES = Map.of("jpa", "MyBatis", "mybatis", "JPA");
    private static final String TECH_CHARACTER = "[\\p{IsLatin}\\p{N}_+#]";

    public record Similar(String jd, String resume) {}

    static MatchTechStack compare(List<String> jdStack, JsonNode proposedSimilar, String resumeText) {
        Map<String, String> alternatives = new HashMap<>();
        if (proposedSimilar.isArray()) {
            for (int index = 0; index < Math.min(MAX_ITEMS, proposedSimilar.size()); index++) {
                JsonNode pair = proposedSimilar.path(index);
                String jd = MatchAssessments.normalizedText(pair.path("jd")).toLowerCase(Locale.ROOT);
                String resume = MatchAssessments.normalizedText(pair.path("resume"));
                if (!jd.isEmpty() && !resume.isEmpty() && !jd.equals(resume.toLowerCase(Locale.ROOT))) {
                    String original = technologyInResume(resume, resumeText);
                    if (original != null) alternatives.putIfAbsent(jd, original);
                }
            }
        }

        List<String> matched = new ArrayList<>();
        List<Similar> similar = new ArrayList<>();
        List<String> missing = new ArrayList<>();
        Set<String> classified = new HashSet<>();
        for (String jd : jdStack) {
            String key = jd.toLowerCase(Locale.ROOT);
            if (!classified.add(key)) continue;

            if (technologyInResume(jd, resumeText) != null) {
                matched.add(jd);
                continue;
            }
            String alternative = alternatives.get(key);
            if (alternative == null && ALTERNATIVES.containsKey(key)) {
                alternative = technologyInResume(ALTERNATIVES.get(key), resumeText);
            }
            if (alternative == null) {
                missing.add(jd);
            } else {
                similar.add(new Similar(jd, alternative));
            }
        }
        return new MatchTechStack(matched, similar, missing);
    }

    private static String technologyInResume(String technology, String resumeText) {
        var matcher = Pattern.compile("(?<!" + TECH_CHARACTER + ")" + Pattern.quote(technology)
                + "(?!" + TECH_CHARACTER + ")", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE).matcher(resumeText);
        return matcher.find() ? matcher.group() : null;
    }
}
