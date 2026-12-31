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
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

record WantedEmbeddedData(JsonNode initialData, Map<String, String> textRows, boolean appRouter) {

    private static final ObjectReader JSON = new ObjectMapper().reader()
            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final Pattern ROW = Pattern.compile("([0-9a-f]+):(?:(T)|(?=\\[))");
    private static final Pattern TEXT_LENGTH = Pattern.compile("([0-9a-f]+),");
    private static final Pattern TEXT_REFERENCE = Pattern.compile("\\$([0-9a-f]+)");

    static WantedEmbeddedData read(Document document) {
        Element script = document.selectFirst("script#__NEXT_DATA__");
        if (script != null) {
            JsonNode legacyData = readJson(script.data()).path("props").path("pageProps").path("initialData");
            if (legacyData.isObject()) {
                return new WantedEmbeddedData(legacyData, Map.of(), false);
            }
        }
        return fromRsc(NextJsRscPayload.collect(document));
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
        return reference.matches() ? textRows.getOrDefault(reference.group(1), "") : value;
    }

    private static WantedEmbeddedData fromRsc(String payload) {
        byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
        Map<String, String> textRows = new HashMap<>();
        JsonNode initialData = MissingNode.getInstance();
        int offset = 0;
        while (offset < bytes.length) {
            int lineEnd = offset;
            while (lineEnd < bytes.length && bytes[lineEnd] != '\n') {
                lineEnd++;
            }
            String line = new String(bytes, offset, lineEnd - offset, StandardCharsets.UTF_8);
            Matcher row = ROW.matcher(line);
            if (!row.lookingAt()) {
                offset = lineEnd + 1;
                continue;
            }
            if (row.group(2) != null) {
                Matcher length = TEXT_LENGTH.matcher(line).region(row.end(), line.length());
                if (!length.lookingAt()) {
                    break;
                }
                int textStart = offset + length.end();
                long textLength;
                try {
                    textLength = Long.parseLong(length.group(1), 16);
                } catch (NumberFormatException exception) {
                    break;
                }
                if (textLength > bytes.length - textStart) {
                    break;
                }
                // Flight T rows use a hexadecimal UTF-8 byte length and may contain newlines.
                offset = textStart + (int) textLength;
                textRows.put(row.group(1), new String(bytes, textStart, (int) textLength, StandardCharsets.UTF_8));
                continue;
            }
            if (initialData.isMissingNode()) {
                JsonNode element = readJson(line.substring(row.end()));
                JsonNode props = element.path(3).path("initialData");
                if ("$".equals(element.path(0).asText()) && props.isObject()) {
                    initialData = props;
                }
            }
            offset = lineEnd + 1;
        }
        return new WantedEmbeddedData(initialData, textRows, true);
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
