package com.jdsnack.jd;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.io.IOException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class NextJsRscPayload {

    private static final Pattern BOOTSTRAP = Pattern.compile(
            "\\s*\\(\\s*self\\.__next_f\\s*=\\s*self\\.__next_f\\s*\\|\\|\\s*\\[\\s*\\]\\s*\\)"
                    + "\\.push\\s*\\(\\s*\\[\\s*0\\s*\\]\\s*\\)\\s*;?");
    private static final Pattern PUSH_START = Pattern.compile("\\s*self\\.__next_f\\.push\\s*\\(\\s*(?=\\[)");
    private static final Pattern PUSH_END = Pattern.compile("\\s*\\)\\s*;?\\s*");
    private static final ObjectMapper JSON = new ObjectMapper();

    private NextJsRscPayload() {
    }

    static String collect(Document document) {
        StringBuilder payload = new StringBuilder();
        for (Element script : document.select("script:not([src])")) {
            payload.append(collectScript(script.data()));
        }
        return payload.toString();
    }

    private static String collectScript(String source) {
        Matcher bootstrap = BOOTSTRAP.matcher(source);
        int firstPush = bootstrap.lookingAt() ? bootstrap.end() : 0;
        Matcher start = PUSH_START.matcher(source);
        Matcher end = PUSH_END.matcher(source);
        if (!start.region(firstPush, source.length()).lookingAt()) {
            return "";
        }

        char[] script = source.toCharArray();
        StringBuilder payload = new StringBuilder();
        while (true) {
            int argumentStart = start.end();
            try (JsonParser parser = JSON.createParser(script, argumentStart, script.length - argumentStart)) {
                // Read one JSON argument so delimiters inside its strings cannot split a push call.
                JsonNode segment = JSON.readTree(parser);
                int argumentEnd = argumentStart + (int) parser.currentLocation().getCharOffset();
                if (!end.region(argumentEnd, script.length).lookingAt()) {
                    return "";
                }
                if (segment.path(0).isIntegralNumber() && segment.path(0).intValue() == 1
                        && segment.path(1).isTextual()) {
                    payload.append(segment.path(1).textValue());
                }
            } catch (IOException ignored) {
                // Next.js emits JSON-encoded chunks. Ignore scripts with other JavaScript arguments.
                return "";
            }

            if (end.end() == script.length) {
                return payload.toString();
            }
            if (!start.region(end.end(), script.length).lookingAt()) {
                return "";
            }
        }
    }
}
