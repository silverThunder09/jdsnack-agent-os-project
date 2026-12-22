package com.jdsnack.jd;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.MissingNode;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Extracts the job description from Wanted's embedded Next.js data or the server-rendered
 * detail article, whichever usable source is more complete. The SSR article is rendered
 * collapsed ("상세 정보 더 보기"), so the embedded data usually carries the full posting.
 * Never reads recommendations or app chrome.
 */
final class WantedJdSourceAdapter {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String ARTICLE_SELECTOR = "main article[class*=JobDescription], "
            + "section[class*=descriptionWrapper] article";
    /** Wanted initialData fields in the order the posting page shows them, with their section titles. */
    private static final String[][] EMBEDDED_SECTIONS = {
            {"intro", "포지션 상세"},
            {"main_tasks", "주요업무"},
            {"requirements", "자격요건"},
            {"preferred_points", "우대사항"},
            {"benefits", "혜택 및 복지"},
            {"hire_rounds", "채용 전형"}
    };
    private static final String SECTION_SELECTOR = "div[class*=JobDescription__paragraph__]:not([class*=wrapper])";

    void verifyAvailable(String html) {
        Document document = Jsoup.parse(html);
        JsonNode data = initialData(document);
        if (data.isMissingNode()
                || !"active".equalsIgnoreCase(data.path("status").asText(""))
                || data.path("hidden").asBoolean(false)
                || data.path("is_private").asBoolean(false)) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
        Element description = document.selectFirst("meta[name=description]");
        if (description != null && description.attr("content").contains("마감되었습니다")) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
    }

    JdFetchResponse extract(String html, String sourceUrl, JdHtmlExtractor qualityValidator) {
        Document document = Jsoup.parse(html, sourceUrl);
        verifyAvailable(html);
        String title = JdHtmlExtractor.normalize(document.title());
        if (title.isBlank()) {
            Element heading = document.selectFirst("h1");
            title = heading == null ? "채용공고" : JdHtmlExtractor.normalize(heading.text());
        }

        String embeddedText = fromEmbeddedData(initialData(document));
        String articleText = fromArticle(document);
        String text = selectMoreComplete(embeddedText, articleText, qualityValidator);
        if (text.isBlank()) {
            throw new ApiException(ErrorCode.JD_FETCH_EMPTY_CONTENT);
        }
        if (!isUsable(text, qualityValidator)) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
        return new JdFetchResponse(text, sourceUrl, title, JdHtmlExtractor.FETCH_MODE, "wanted");
    }

    private String selectMoreComplete(String embeddedText, String articleText, JdHtmlExtractor qualityValidator) {
        boolean embeddedUsable = isUsable(embeddedText, qualityValidator);
        boolean articleUsable = isUsable(articleText, qualityValidator);
        if (embeddedUsable && articleUsable) {
            return embeddedText.length() >= articleText.length() ? embeddedText : articleText;
        }
        if (embeddedUsable) {
            return embeddedText;
        }
        if (articleUsable) {
            return articleText;
        }
        return articleText.isBlank() ? embeddedText : articleText;
    }

    static boolean hasJobSections(String text) {
        String lower = text.toLowerCase(Locale.ROOT);
        return lower.contains("주요업무") || lower.contains("담당업무")
                || lower.contains("자격요건") || lower.contains("우대사항")
                || lower.contains("필수요건")
                || lower.contains("responsibilities") || lower.contains("requirements");
    }

    private boolean isUsable(String text, JdHtmlExtractor qualityValidator) {
        return hasJobSections(text) && qualityValidator.isValidOcrText(text);
    }

    private String fromArticle(Document document) {
        Element article = document.selectFirst(ARTICLE_SELECTOR);
        if (article == null) {
            return "";
        }
        article = article.clone();
        article.select("script, style, nav, aside, footer, button, [class*=recommend], [class*=apply]").remove();
        List<String> sections = new ArrayList<>();
        for (Element paragraph : article.select(SECTION_SELECTOR)) {
            String text = JdHtmlExtractor.normalize(paragraph.text());
            if (!text.isBlank()) {
                sections.add(text);
            }
        }
        if (!sections.isEmpty()) {
            return JdHtmlExtractor.normalize(String.join(" ", sections));
        }
        return JdHtmlExtractor.normalize(article.text());
    }

    private String fromEmbeddedData(JsonNode data) {
        if (data.isMissingNode()) {
            return "";
        }
        List<String> sections = new ArrayList<>();
        for (String[] section : EMBEDDED_SECTIONS) {
            appendSection(sections, section[1], data.path(section[0]).asText(""));
        }
        return String.join("\n\n", sections);
    }

    private void appendSection(List<String> sections, String name, String value) {
        List<String> lines = new ArrayList<>();
        for (String line : value.split("\\R")) {
            String normalized = JdHtmlExtractor.normalize(line);
            if (!normalized.isBlank()) {
                lines.add(normalized);
            }
        }
        if (!lines.isEmpty()) {
            sections.add(name + "\n" + String.join("\n", lines));
        }
    }

    private JsonNode initialData(Document document) {
        Element script = document.selectFirst("script#__NEXT_DATA__");
        if (script == null) {
            return MissingNode.getInstance();
        }
        try {
            return JSON.readTree(script.data()).path("props").path("pageProps").path("initialData");
        } catch (IOException | IllegalArgumentException exception) {
            return MissingNode.getInstance();
        }
    }
}
