package com.jdsnack.analysis;

public record AnalysisRequest(String resumeText, String jdText, String jdUrl, Options options) {

    public record Options(boolean jdMatch, boolean ats, boolean sentence, boolean keyword) {

        boolean hasSelection() {
            return jdMatch || ats || sentence || keyword;
        }
    }
}
