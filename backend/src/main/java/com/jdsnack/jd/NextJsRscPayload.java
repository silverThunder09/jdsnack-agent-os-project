package com.jdsnack.jd;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class NextJsRscPayload {

    private static final Pattern PUSH =
            Pattern.compile("(?s)\\s*self\\.__next_f\\.push\\s*\\((\\[.*])\\)\\s*;?\\s*");
    private static final ObjectMapper JSON = new ObjectMapper();

    private NextJsRscPayload() {
    }

    static String collect(Document document) {
        StringBuilder payload = new StringBuilder();
        for (Element script : document.select("script:not([src])")) {
            Matcher push = PUSH.matcher(script.data());
            if (!push.matches()) {
                continue;
            }
            try {
                JsonNode segment = JSON.readTree(push.group(1));
                if (segment.path(0).isIntegralNumber() && segment.path(0).intValue() == 1
                        && segment.path(1).isTextual()) {
                    payload.append(segment.path(1).textValue());
                }
            } catch (JsonProcessingException ignored) {
                // Next.js emits JSON-encoded chunks. Ignore other JavaScript arguments.
            }
        }
        return payload.toString();
    }
}
