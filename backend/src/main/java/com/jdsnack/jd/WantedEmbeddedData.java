package com.jdsnack.jd;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.fasterxml.jackson.databind.node.MissingNode;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

record WantedEmbeddedData(JsonNode initialData, Map<String, String> textRows, boolean appRouter) {

    private static final ObjectReader JSON = new ObjectMapper().reader()
            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final Pattern TEXT_REFERENCE = Pattern.compile("\\$([0-9a-f]+)(:.*)?", Pattern.DOTALL);
    private static final WantedEmbeddedData NO_RSC_POSTING =
            new WantedEmbeddedData(MissingNode.getInstance(), Map.of(), true);

    static WantedEmbeddedData read(Document document, String postingId) {
        Element script = document.selectFirst("script#__NEXT_DATA__");
        if (script != null) {
            JsonNode legacyData = readJson(script.data()).path("props").path("pageProps").path("initialData");
            if (legacyData.isObject()) {
                return new WantedEmbeddedData(legacyData, Map.of(), false);
            }
        }
        return postingId.isEmpty() ? NO_RSC_POSTING : fromRsc(NextJsRscPayload.collect(document), postingId);
    }

    String section(String field) {
        String value = initialData.path(field).asText("");
        if (!appRouter) {
            return value;
        }
        if (value.startsWith("$$")) {
            return value.substring(1);
        }
        Matcher reference = TEXT_REFERENCE.matcher(value);
        if (!reference.matches()) {
            return value;
        }
        return reference.group(2) == null ? textRows.getOrDefault(reference.group(1), "") : "";
    }

    private static WantedEmbeddedData fromRsc(String payload, String postingId) {
        byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
        Map<String, String> textRows = new HashMap<>();
        List<JsonNode> matchingPostings = new ArrayList<>(2);
        int offset = 0;
        while (offset < bytes.length) {
            int idEnd = hexEnd(bytes, offset);
            boolean hasRowHeader = idEnd > offset && idEnd + 1 < bytes.length && bytes[idEnd] == ':';
            int bodyStart = idEnd + 1;
            if (hasRowHeader && bytes[bodyStart] == 'T') {
                int lengthStart = bodyStart + 1;
                int lengthEnd = hexEnd(bytes, lengthStart);
                if (lengthEnd == lengthStart || lengthEnd == bytes.length || bytes[lengthEnd] != ',') {
                    return NO_RSC_POSTING;
                }
                int textLength;
                try {
                    textLength = Integer.parseInt(
                            new String(bytes, lengthStart, lengthEnd - lengthStart, StandardCharsets.US_ASCII), 16);
                } catch (NumberFormatException exception) {
                    return NO_RSC_POSTING;
                }
                int textStart = lengthEnd + 1;
                if (textLength > bytes.length - textStart) {
                    return NO_RSC_POSTING;
                }
                // Flight T rows use a hexadecimal UTF-8 byte length and may contain newlines.
                String rowId = new String(bytes, offset, idEnd - offset, StandardCharsets.US_ASCII);
                textRows.put(rowId, new String(bytes, textStart, textLength, StandardCharsets.UTF_8));
                offset = textStart + textLength;
                continue;
            }

            int lineEnd = offset;
            while (lineEnd < bytes.length && bytes[lineEnd] != '\n') {
                lineEnd++;
            }
            if (hasRowHeader && (bytes[bodyStart] == '[' || bytes[bodyStart] == '{')) {
                JsonNode row = readJson(new String(bytes, bodyStart, lineEnd - bodyStart, StandardCharsets.UTF_8));
                collectMatchingPostings(row, postingId, matchingPostings);
                if (matchingPostings.size() > 1) {
                    return NO_RSC_POSTING;
                }
            }
            offset = lineEnd + 1;
        }
        return matchingPostings.isEmpty()
                ? NO_RSC_POSTING
                : new WantedEmbeddedData(matchingPostings.get(0), textRows, true);
    }

    private static void collectMatchingPostings(JsonNode row, String postingId, List<JsonNode> matches) {
        Deque<JsonNode> pending = new ArrayDeque<>();
        pending.push(row);
        while (!pending.isEmpty() && matches.size() < 2) {
            JsonNode node = pending.pop();
            if ("$".equals(node.path(0).asText())) {
                JsonNode initialData = node.path(3).path("initialData");
                JsonNode id = initialData.path("id");
                if ((id.isIntegralNumber() || id.isTextual()) && postingId.equals(id.asText())) {
                    matches.add(initialData);
                }
            }
            for (JsonNode child : node) {
                if (child.isContainerNode()) {
                    pending.push(child);
                }
            }
        }
    }

    private static int hexEnd(byte[] bytes, int start) {
        int end = start;
        while (end < bytes.length) {
            byte value = bytes[end];
            if (!(value >= '0' && value <= '9') && !(value >= 'a' && value <= 'f')) {
                break;
            }
            end++;
        }
        return end;
    }

    private static JsonNode readJson(String value) {
        try {
            JsonNode node = JSON.readTree(value);
            return node == null ? MissingNode.getInstance() : node;
        } catch (JsonProcessingException exception) {
            return MissingNode.getInstance();
        }
    }
}
