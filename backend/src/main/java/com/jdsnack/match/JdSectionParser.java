package com.jdsnack.match;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

final class JdSectionParser {
    private static final int MAX_ITEMS = 10;
    private static final Pattern MARKER = Pattern.compile(
            "^(?:[-*•●○▪■□▶▷◆◇·]|\\d+[.)]|[\\p{So}\\uFE0F])+\\s*");
    private static final Pattern RANGE = Pattern.compile("(?<!\\d)(\\d{1,2})\\s*년?\\s*[~～∼–—-]\\s*(\\d{1,2})\\s*년");
    private static final Pattern BOUND = Pattern.compile("(?<!\\d)(\\d{1,2})\\s*년\\s*(이상|이하|미만|초과)?");
    private static final Pattern EXPERIENCE_LINE = Pattern.compile(
            "^(?:신입(?:$|[\\s(])|경력\\s*무관|경력\\s*\\d|\\d{1,2}\\s*(?:년|[~～∼–—-]))");
    private static final Pattern UNRESTRICTED = Pattern.compile("경력\\s*(?:조건\\s*)?무관|^무관$|신입\\s*[/·및,]\\s*경력(?!\\s*\\d)");
    private static final Pattern WHITESPACE = Pattern.compile("(?U)\\s+");
    private static final Pattern INLINE_BULLET = Pattern.compile("\\s+[•●○▪■□▶▷◆◇]\\s*");

    private enum Field {
        RESPONSIBILITIES("주요\\s*업무|담당\\s*업무|직무\\s*내용", "responsibilities"),
        REQUIREMENTS("자격\\s*요건(?:\\s*\\(필수\\))?|지원\\s*자격|필수\\s*(?:요건|사항)", "requirements"),
        PREFERRED("우대\\s*(?:사항|조건|요건)", "preferred"),
        TECH_STACK("기술\\s*스택|사용\\s*기술|개발\\s*환경", "techStack"),
        BASICS("근무\\s*조건|기본\\s*조건|근무\\s*정보", null),
        EMPLOYMENT("고용\\s*형태|근무\\s*형태", "employmentType"),
        EXPERIENCE("경력\\s*(?:조건|사항)?", "experience"),
        LOCATION("근무\\s*(?:지역|장소|지)", "location"),
        DEADLINE("지원\\s*마감(?:일)?|접수\\s*(?:마감(?:일)?|기간)|마감\\s*(?:일|일시)", "deadline"),
        OTHER("전형\\s*절차|채용\\s*절차|혜택\\s*및\\s*복지|복리\\s*후생|"
                + "접수\\s*방법|제출\\s*서류|유의\\s*사항|회사\\s*소개|원하는\\s*인재상", null);

        private final String heading;
        private final String jsonKey;

        Field(String heading, String jsonKey) {
            this.heading = heading;
            this.jsonKey = jsonKey;
        }

        boolean isList() {
            return this == RESPONSIBILITIES || this == REQUIREMENTS || this == PREFERRED || this == TECH_STACK;
        }

        boolean isBasicValue() {
            return jsonKey != null && !isList();
        }
    }

    private static final Pattern HEADING = Pattern.compile(
            "^(?:[\\[【(]\\s*)?(" + headings(true) + ")(?:\\s*[\\]】)])?(?:\\s*[:：|]\\s*|$)");
    private static final Pattern INLINE_SECTION = Pattern.compile(
            "(?<!\\S)(?:[\\[【]\\s*(" + headings(true) + ")\\s*[\\]】]|"
                    + "(" + headings(false) + ")(?=\\s|[:：]|$)|(" + basicHeadings() + ")(?=\\s*[:：|])|"
                    + "(" + Field.EMPLOYMENT.heading + "|" + Field.LOCATION.heading + "|"
                    + Field.DEADLINE.heading + "|경력\\s*조건)(?=\\s|$))");

    private JdSectionParser() {
    }

    static JdSections fromHeadings(String jdText) {
        return build(parseHeadings(jdText), JdSections.Source.HEADING);
    }

    private static Map<Field, List<String>> parseHeadings(String jdText) {
        Map<Field, List<String>> values = new EnumMap<>(Field.class);
        Field current = Field.OTHER;
        Field pendingBasic = null;
        String inferredExperience = null;
        for (String line : sectionLines(jdText)) {
            String item = clean(line);
            if (item.isEmpty()) continue;

            var heading = HEADING.matcher(item);
            if (heading.find()) {
                Field field = fieldFor(heading.group(1));
                pendingBasic = field.isBasicValue() ? field : null;
                if (pendingBasic == null) current = field;
                item = clean(item.substring(heading.end()));
            }
            if (item.isEmpty()) continue;
            if (pendingBasic != null) {
                add(values, pendingBasic, item);
                pendingBasic = null;
                continue;
            }

            if (inferredExperience == null
                    && (current == Field.BASICS || current == Field.REQUIREMENTS || current == Field.OTHER)
                    && EXPERIENCE_LINE.matcher(item).find()) {
                inferredExperience = item;
            }
            if (current.isList()) {
                String[] items = current == Field.TECH_STACK
                        ? item.split("[,·]") : INLINE_BULLET.split(item);
                for (String entry : items) add(values, current, clean(entry));
            }
        }
        add(values, Field.EXPERIENCE, inferredExperience);
        return values;
    }

    static JdSections withAiFallback(String jdText, JsonNode ai) {
        String original = normalize(jdText);
        JsonNode aiBasics = ai.path("basics");
        Map<Field, List<String>> values = parseHeadings(jdText);

        boolean foundByHeading = !values.isEmpty();
        boolean usedAi = false;
        for (Field field : Field.values()) {
            if (field.jsonKey == null || values.containsKey(field)) continue;
            if (field.isList()) {
                JsonNode items = ai.path(field.jsonKey);
                if (items.isArray()) {
                    items.forEach(item -> add(values, field, fromJd(item, original)));
                }
            } else {
                JsonNode value = aiBasics.path(field.jsonKey);
                add(values, field, fromJd(field == Field.EXPERIENCE ? value.path("text") : value, original));
            }
            usedAi |= values.containsKey(field);
        }
        JdSections.Source source = foundByHeading
                ? (usedAi ? JdSections.Source.MIXED : JdSections.Source.HEADING)
                : JdSections.Source.AI;
        return build(values, source);
    }

    private static List<String> sectionLines(String jdText) {
        List<String> lines = new ArrayList<>();
        for (String line : jdText.split("\\R")) {
            String text = clean(normalize(line));
            var inline = INLINE_SECTION.matcher(text);
            List<Integer> starts = new ArrayList<>();
            boolean explicit = false;
            while (inline.find()) {
                starts.add(inline.start());
                explicit |= inline.group(1) != null || inline.group(3) != null;
            }
            if (starts.isEmpty() || (starts.size() == 1 && starts.get(0) != 0 && !explicit)) {
                lines.add(text);
                continue;
            }
            if (starts.get(0) > 0) lines.add(text.substring(0, starts.get(0)));
            for (int i = 0; i < starts.size(); i++) {
                int end = i + 1 < starts.size() ? starts.get(i + 1) : text.length();
                lines.add(separateHeading(text.substring(starts.get(i), end).strip()));
            }
        }
        return lines;
    }

    private static String separateHeading(String line) {
        if (HEADING.matcher(line.strip()).find()) return line;
        var heading = INLINE_SECTION.matcher(line);
        return heading.lookingAt()
                ? line.substring(0, heading.end()) + ": " + line.substring(heading.end()).strip()
                : line;
    }

    private static String headings(boolean includeBasicFields) {
        return Arrays.stream(Field.values())
                .filter(field -> includeBasicFields || !field.isBasicValue())
                .map(field -> field.heading)
                .collect(Collectors.joining("|"));
    }

    private static String basicHeadings() {
        return Arrays.stream(Field.values()).filter(Field::isBasicValue)
                .map(field -> field.heading).collect(Collectors.joining("|"));
    }

    private static Field fieldFor(String heading) {
        for (Field field : Field.values()) {
            if (heading.matches(field.heading)) return field;
        }
        return Field.OTHER;
    }

    private static void add(Map<Field, List<String>> values, Field field, String value) {
        if (value == null || value.isBlank() || field == Field.OTHER || field == Field.BASICS) return;
        List<String> items = values.computeIfAbsent(field, key -> new ArrayList<>());
        if (items.size() < MAX_ITEMS && !items.contains(value)) items.add(value);
    }

    private static JdSections build(Map<Field, List<String>> values, JdSections.Source source) {
        return new JdSections(
                List.copyOf(values.getOrDefault(Field.RESPONSIBILITIES, List.of())),
                List.copyOf(values.getOrDefault(Field.REQUIREMENTS, List.of())),
                List.copyOf(values.getOrDefault(Field.PREFERRED, List.of())),
                List.copyOf(values.getOrDefault(Field.TECH_STACK, List.of())),
                new JdSections.Basics(first(values, Field.EMPLOYMENT), experience(first(values, Field.EXPERIENCE)),
                        first(values, Field.LOCATION), first(values, Field.DEADLINE)),
                source);
    }

    private static String first(Map<Field, List<String>> values, Field field) {
        List<String> items = values.get(field);
        return items == null ? null : items.get(0);
    }

    private static JdSections.Experience experience(String text) {
        if (text == null) return null;
        Integer min = null;
        Integer max = null;
        if (!UNRESTRICTED.matcher(text).find()) {
            var range = RANGE.matcher(text);
            var bound = BOUND.matcher(text);
            if (range.find()) {
                min = Integer.valueOf(range.group(1));
                max = Integer.valueOf(range.group(2));
            } else if (bound.find()) {
                int years = Integer.parseInt(bound.group(1));
                switch (bound.group(2) == null ? "" : bound.group(2)) {
                    case "이상" -> min = years;
                    case "초과" -> min = years + 1;
                    case "이하" -> max = years;
                    case "미만" -> max = Math.max(0, years - 1);
                    default -> { min = years; max = years; }
                }
            } else if (text.matches("^신입(?:$|[\\s(].*)")) {
                min = 0;
                max = 0;
            }
        }
        return new JdSections.Experience(text, min, max);
    }

    private static String fromJd(JsonNode node, String original) {
        if (!node.isTextual()) return null;
        String value = normalize(node.textValue());
        return !value.isEmpty() && original.contains(value) ? value : null;
    }

    private static String clean(String text) {
        return MARKER.matcher(text.strip()).replaceFirst("").strip();
    }

    private static String normalize(String text) {
        return WHITESPACE.matcher(text).replaceAll(" ").strip();
    }
}
