package com.jdsnack.jd;

public record JdFetchResponse(
        String jdText,
        String sourceUrl,
        String title,
        String fetchMode,
        String sourceSite,
        SectionCounts sectionCounts
) {
    public JdFetchResponse(String jdText, String sourceUrl, String title, String fetchMode, String sourceSite) {
        this(jdText, sourceUrl, title, fetchMode, sourceSite, null);
    }

    public record SectionCounts(int responsibilities, int requirements, int preferred, int techStack) {
    }
}
