package com.jdsnack.match;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;

public record MatchAssessments(List<Responsibility> responsibilities, List<Preferred> preferred, List<Requirement> requirements) {
    private static final Pattern WHITESPACE = Pattern.compile("(?U)\\s+");
    private static final int MAX_QUOTES = 2;
    private static final int MAX_QUOTE_LENGTH = 200;
    private static final String NO_EVIDENCE_ADVICE = "관련 경험이 있다면 맡은 역할과 결과를 이력서에 구체적으로 적어 보세요.";

    public enum ResponsibilityVerdict { DONE, SIMILAR, NO_EVIDENCE }
    public enum PreferredVerdict { MET, PARTIAL, NOT_MET }
    public enum RequirementStatus { MET, NOT_MET, UNKNOWN }

    public record Responsibility(String item, ResponsibilityVerdict verdict, List<String> evidence, String advice) {}
    public record Preferred(String item, PreferredVerdict verdict, List<String> evidence) {}
    public record Requirement(String item, RequirementStatus status, List<String> evidence) {}

    static MatchAssessments fixture(JdSections sections) {
        return new MatchAssessments(
                sections.responsibilities().stream().map(item -> new Responsibility(
                        item, ResponsibilityVerdict.NO_EVIDENCE, List.of(), NO_EVIDENCE_ADVICE)).toList(),
                sections.preferred().stream().map(item -> new Preferred(
                        item, PreferredVerdict.NOT_MET, List.of())).toList(),
                sections.requirements().stream().map(item -> new Requirement(
                        item, RequirementStatus.UNKNOWN, List.of())).toList());
    }

    static MatchAssessments fromAi(JdSections sections, JsonNode payload, String resumeText) {
        Map<String, JsonNode> responsibilitiesByItem = indexItems(payload.path("responsibilities"));
        Map<String, JsonNode> preferredByItem = indexItems(payload.path("preferred"));
        Map<String, JsonNode> requirementsByItem = indexItems(payload.path("requirements"));
        return new MatchAssessments(
                sections.responsibilities().stream()
                        .map(item -> responsibility(item, responsibilitiesByItem.get(item), resumeText)).toList(),
                sections.preferred().stream()
                        .map(item -> preferred(item, preferredByItem.get(item), resumeText)).toList(),
                sections.requirements().stream()
                        .map(item -> requirement(item, requirementsByItem.get(item), resumeText)).toList());
    }

    String headline() {
        if (responsibilities.isEmpty()) {
            return "공고에서 확인할 수 있는 주요업무가 없어요.";
        }
        long done = responsibilities.stream().filter(item -> item.verdict() == ResponsibilityVerdict.DONE).count();
        return String.format(Locale.ROOT, "주요업무 %d개 중 %d개는 해 본 일이에요", responsibilities.size(), done);
    }

    private static Map<String, JsonNode> indexItems(JsonNode items) {
        Map<String, JsonNode> byItem = new HashMap<>();
        if (items.isArray()) {
            for (JsonNode item : items) {
                String name = normalizedText(item.path("item"));
                if (!name.isEmpty()) byItem.putIfAbsent(name, item);
            }
        }
        return byItem;
    }

    private static Responsibility responsibility(String item, JsonNode assessment, String resumeText) {
        if (assessment == null) return new Responsibility(item, ResponsibilityVerdict.NO_EVIDENCE, List.of(), NO_EVIDENCE_ADVICE);

        String proposedVerdict = normalizedText(assessment.path("verdict"));
        ResponsibilityVerdict verdict = switch (proposedVerdict) {
            case "DONE" -> ResponsibilityVerdict.DONE;
            case "SIMILAR" -> ResponsibilityVerdict.SIMILAR;
            default -> ResponsibilityVerdict.NO_EVIDENCE;
        };
        List<String> evidence = verdict.name().equals(proposedVerdict)
                ? verifiedQuotes(assessment.path("evidence"), resumeText) : List.of();
        if (evidence.isEmpty()) verdict = ResponsibilityVerdict.NO_EVIDENCE;

        String advice = normalizedText(assessment.path("advice"));
        if (advice.isEmpty() || !verdict.name().equals(proposedVerdict) || MatchNarrative.hasHiringForecast(advice)) {
            advice = verdict == ResponsibilityVerdict.NO_EVIDENCE
                    ? NO_EVIDENCE_ADVICE : "해당 경험에서 맡은 역할과 성과를 함께 적어 보세요.";
        }
        return new Responsibility(item, verdict, evidence, advice);
    }

    private static Preferred preferred(String item, JsonNode assessment, String resumeText) {
        if (assessment == null) return new Preferred(item, PreferredVerdict.NOT_MET, List.of());

        String proposedVerdict = normalizedText(assessment.path("verdict"));
        PreferredVerdict verdict = switch (proposedVerdict) {
            case "MET" -> PreferredVerdict.MET;
            case "PARTIAL" -> PreferredVerdict.PARTIAL;
            default -> PreferredVerdict.NOT_MET;
        };
        List<String> evidence = verdict.name().equals(proposedVerdict)
                ? verifiedQuotes(assessment.path("evidence"), resumeText) : List.of();
        if (evidence.isEmpty()) verdict = PreferredVerdict.NOT_MET;
        return new Preferred(item, verdict, evidence);
    }

    private static List<String> verifiedQuotes(JsonNode quotes, String resumeText) {
        if (!quotes.isArray()) return List.of();
        return StreamSupport.stream(quotes.spliterator(), false)
                .filter(JsonNode::isTextual)
                .map(JsonNode::textValue)
                .map(String::strip)
                .filter(quote -> quote.length() <= MAX_QUOTE_LENGTH)
                .map(quote -> WHITESPACE.matcher(quote).replaceAll(" ").strip())
                .filter(quote -> !quote.isEmpty())
                .distinct()
                .map(quote -> originalQuote(quote, resumeText))
                .filter(Objects::nonNull)
                .limit(MAX_QUOTES)
                .toList();
    }

    private static Requirement requirement(String item, JsonNode assessment, String resumeText) {
        if (assessment == null) return new Requirement(item, RequirementStatus.UNKNOWN, List.of());

        String proposedStatus = normalizedText(assessment.path("status"));
        RequirementStatus status = switch (proposedStatus) {
            case "MET" -> RequirementStatus.MET;
            case "NOT_MET" -> RequirementStatus.NOT_MET;
            default -> RequirementStatus.UNKNOWN;
        };
        List<String> evidence = status.name().equals(proposedStatus)
                ? verifiedQuotes(assessment.path("evidence"), resumeText) : List.of();
        if (status == RequirementStatus.MET && evidence.isEmpty()) status = RequirementStatus.UNKNOWN;
        return new Requirement(item, status, evidence);
    }

    static String verifiedQuote(String quote, String resumeText) {
        String normalized = WHITESPACE.matcher(quote.strip()).replaceAll(" ").strip();
        if (normalized.isEmpty() || quote.strip().length() > MAX_QUOTE_LENGTH) return null;
        return originalQuote(normalized, resumeText);
    }

    private static String originalQuote(String quote, String resumeText) {
        String pattern = Arrays.stream(quote.split(" ")).map(Pattern::quote).collect(Collectors.joining("\\s+"));
        return Pattern.compile(pattern, Pattern.UNICODE_CHARACTER_CLASS).matcher(resumeText).results()
                .map(MatchResult::group)
                .filter(original -> original.length() <= MAX_QUOTE_LENGTH)
                .findFirst().orElse(null);
    }

    static String normalizedText(JsonNode value) {
        return value.isTextual() ? WHITESPACE.matcher(value.textValue()).replaceAll(" ").strip() : "";
    }
}
