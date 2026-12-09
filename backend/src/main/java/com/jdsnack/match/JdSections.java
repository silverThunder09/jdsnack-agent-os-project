package com.jdsnack.match;

import java.util.List;

public record JdSections(
        List<String> responsibilities,
        List<String> requirements,
        List<String> preferred,
        List<String> techStack,
        Basics basics,
        Source source
) {
    public enum Source { HEADING, AI, MIXED }

    public record Basics(String employmentType, Experience experience, String location, String deadline) {
    }

    public record Experience(String text, Integer minYears, Integer maxYears) {
    }
}
