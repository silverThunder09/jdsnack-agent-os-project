package com.jdsnack.jd;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.select.NodeVisitor;
import org.jsoup.select.Elements;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Component
public class JdHtmlExtractor {

    private static final int MIN_CONTENT_LENGTH = 50;
    private static final String FETCH_MODE = "static-html";
    static final List<String> CANDIDATE_SELECTORS = List.of(
            "article",
            "main",
            "section",
            "[data-job-description]",
            "[data-testid*=job]",
            "[data-testid*=description]",
            "[class*=job]",
            "[class*=description]",
            "[class*=detail]",
            "[id*=job]",
            "[id*=description]",
            "[id*=detail]",
            "div"
    );
    static final List<String> SARAMIN_CANDIDATE_SELECTORS = List.of(
            ".recruit_detail",
            ".recruit_view",
            ".wrap_jv_cont",
            ".jv_cont",
            ".user_content",
            ".job-description",
            "#content .recruit_detail",
            "#content .job-description"
    );
    static final List<String> JOBKOREA_CANDIDATE_SELECTORS = List.of(
            "#jobkorea-job-description",
            ".jobkorea-job-description",
            "[data-jobkorea-description]"
    );
    static final Set<String> PRIORITY_HINTS = Set.of(
            "job", "description", "detail", "posting", "position", "role", "opening", "hiring",
            "jd", "requirement", "qualification", "responsibility", "about", "overview",
            "채용", "공고", "모집", "포지션", "직무", "업무", "상세", "자격", "요건", "우대"
    );
    static final Set<String> NOISE_HINTS = Set.of(
            "related", "recommend", "similar", "share", "social", "comment", "footer", "header",
            "nav", "menu", "banner", "breadcrumb", "popup", "modal", "login", "signup",
            "추천", "관련", "공유", "메뉴", "배너", "댓글", "푸터", "헤더"
    );
    private static final Set<String> PROMOTIONAL_HINTS = Set.of(
            "join us", "why you should join", "build the future", "grow with us", "our mission",
            "our culture", "our values", "we are hiring", "apply now", "learn more",
            "discount", "offering a", "special offer", "promotion", "promo", "benefit",
            "limited time", "save ", "coupon", "deal",
            "함께 성장", "미래를 만듭", "우리 팀", "우리 문화", "지원하세요", "합류", "채용 중",
            "할인", "혜택", "프로모션", "이벤트", "특가", "쿠폰"
    );
    private static final Set<String> JD_CONTENT_HINTS = Set.of(
            "api", "backend", "spring", "java", "kotlin", "python", "mysql", "postgresql",
            "kafka", "system", "service", "platform", "architecture", "testing", "deployment",
            "experience", "responsibility", "requirement", "qualification", "stack", "operate",
            "개발", "설계", "운영", "경험", "필요", "우대", "자격", "요건", "책임", "역할",
            "서비스", "플랫폼", "백엔드", "테스트", "배포", "장애", "협업", "구현", "분석"
    );
    private static final Set<String> DISQUALIFYING_HINTS = Set.of(
            "개인정보", "개인정보처리방침", "이용약관", "고객센터", "채용 절차", "채용절차", "유의사항",
            "privacy", "privacy policy", "terms of service", "customer support", "help center",
            "copyright", "all rights reserved"
    );
    private static final Set<String> ERROR_PAGE_HINTS = Set.of(
            "http_bad_request", "bad request", "잘못된 요청", "요청하신 페이지를 찾을 수 없습니다",
            "비정상적인 접근", "정상적인 경로로 접근", "서비스 이용에 불편을 드려 죄송합니다",
            "오류가 발생하였습니다", "error", "접속이 제한"
    );
    static final List<String> NOISE_SELECTORS = List.of(
            "[hidden]",
            "[aria-hidden=true]",
            "[role=dialog]",
            "[role=alert]",
            "[role=navigation]",
            "[class*=sticky]",
            "[class*=share]",
            "[class*=social]",
            "[class*=recommend]",
            "[class*=related]",
            "[class*=sidebar]",
            "[class*=toolbar]",
            "[class*=cta]",
            "[class*=apply]",
            "[class*=benefit]",
            "[class*=location]",
            "[class*=job-meta]",
            "[class*=newsletter]",
            "[class*=footer]",
            "[class*=header]",
            "[id*=share]",
            "[id*=social]",
            "[id*=recommend]",
            "[id*=related]",
            "[id*=sidebar]",
            "[id*=cta]",
            "[id*=apply]"
    );
    static final List<String> SARAMIN_NOISE_SELECTORS = List.of(
            "[class*=ai_match]",
            "[class*=aimatch]",
            "[class*=ai-recommend]",
            "[class*=recommend]",
            "[class*=similar_recruit]",
            "[class*=other_recruit]",
            "[class*=advert]",
            "[id*=ai_match]",
            "[id*=aimatch]",
            "[id*=recommend]",
            "[id*=similar]"
    );
    static final List<String> JOBKOREA_NOISE_SELECTORS = List.of(
            ".jobkorea-ad",
            ".jobkorea-recommendation",
            ".jobkorea-similar-jobs",
            ".jobkorea-navigation",
            ".jobkorea-apply"
    );
    static final Set<String> SARAMIN_NOISE_HINTS = Set.of(
            "ai매치", "ai match", "매치율", "추천공고", "유사공고", "다른 공고", "다른채용", "공고를 추천",
            "similar jobs", "recommended jobs", "recommended role", "match score",
            "사람인 인공지능 기술 기반", "맞춤 공고를 추천해드리는", "채용정보제공 서비스입니다"
    );
    private static final Set<String> JOBKOREA_ERROR_PAGE_HINTS = Set.of(
            "채용공고를 찾을 수 없습니다", "채용공고가 없습니다", "공고가 존재하지 않습니다",
            "공고가 종료되었습니다", "접근이 제한되었습니다"
    );

    private static final Set<String> LINE_BREAK_TAGS = Set.of(
            "address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt", "figcaption",
            "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "ol",
            "p", "pre", "section", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul"
    );
    private static final int SECTION_HEADING_MAX_LENGTH = 30;
    private static final Set<String> SECTION_HEADING_HINTS = Set.of(
            "주요업무", "담당업무", "업무", "자격", "요건", "우대", "복리후생", "복지", "혜택", "근무",
            "채용절차", "채용 절차", "전형", "절차", "유의사항", "기술스택", "스택", "인재상", "소개",
            "모집", "접수", "제출서류", "급여", "고용형태", "포지션", "공통질문",
            "responsibilities", "requirements", "qualifications", "preferred", "benefits", "process"
    );
    private static final int JOB_BOARD_LINE_NOISE_MAX_LENGTH = 30;
    private static final Set<String> JOB_BOARD_LINE_NOISE_HINTS = Set.of(
            "추천공고", "추천 공고", "유사공고", "유사 공고", "관련공고", "관련 공고", "인기 공고",
            "공유하기", "스크랩", "지원하기", "저장하기", "광고"
    );

    private final JdCandidateSelector candidateSelector = new JdCandidateSelector();
    private final WantedJdSourceAdapter wantedAdapter = new WantedJdSourceAdapter();

    public JdFetchResponse extract(String html, String sourceUrl) {
        return extract(html, sourceUrl, false);
    }

    /**
     * Extracts a document that holds only the posting body, such as JobKorea's GI_Read_Comt_Ifrm
     * iframe. The whole sanitized body is the candidate because the document has no page chrome.
     */
    JdFetchResponse extractDetailDocument(String html, String sourceUrl) {
        return extract(html, sourceUrl, true);
    }

    private JdFetchResponse extract(String html, String sourceUrl, boolean detailDocument) {
        Document document = Jsoup.parse(html, sourceUrl);
        String sourceSite = detectSourceSite(sourceUrl);
        if ("wanted".equals(sourceSite)) {
            return wantedAdapter.extract(html, sourceUrl, this);
        }
        candidateSelector.sanitize(document, sourceSite);

        Element candidate = detailDocument
                ? document.body()
                : candidateSelector.findCandidate(document, sourceSite);
        if (candidate == null) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }

        String title = extractTitle(document);
        String candidateText = normalize(candidate.text());
        String jdText = trimDuplicatedTitlePrefix(extractCandidateText(candidate, title, sourceSite), title);
        if (looksLikeErrorPage(document, jdText, title, sourceSite)) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
        if ("saramin".equals(sourceSite) && jdText.isBlank() && !candidateText.isBlank()) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
        if (jdText.length() < MIN_CONTENT_LENGTH) {
            if ("saramin".equals(sourceSite) && containsSaraminNoise(candidateText)) {
                throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
            }
            throw new ApiException(ErrorCode.JD_FETCH_EMPTY_CONTENT);
        }
        if (!hasMinimumJdQuality(jdText)) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }

        return new JdFetchResponse(
                jdText,
                sourceUrl,
                title,
                FETCH_MODE,
                sourceSite
        );
    }

    private String extractTitle(Document document) {
        String title = normalize(document.title());
        if (!title.isBlank()) {
            return title;
        }

        Element h1 = document.selectFirst("h1");
        if (h1 != null) {
            String heading = normalize(h1.text());
            if (!heading.isBlank()) {
                return heading;
            }
        }

        return "채용공고";
    }

    static String normalize(String value) {
        return value == null ? "" : value.replace('\u00A0', ' ').replaceAll("\\s+", " ").trim();
    }

    String normalizeOcrText(String value) {
        return normalize(value);
    }

    boolean isValidOcrText(String value) {
        String normalized = normalize(value);
        return normalized.length() >= MIN_CONTENT_LENGTH && hasMinimumJdQuality(normalized);
    }

    private String extractCandidateText(Element candidate, String title, String sourceSite) {
        Element sanitizedCandidate = candidate.clone();
        removeNestedNoise(sanitizedCandidate, sourceSite);
        removeDuplicatedHeadings(sanitizedCandidate, title);

        boolean jobBoard = isJobBoard(sourceSite);
        if (jobBoard) {
            // The posting title is returned separately; keep it out of the description body.
            sanitizedCandidate.select("h1").remove();
        }
        List<String> lines = collectLines(sanitizedCandidate);
        List<String> parts = new ArrayList<>();
        for (String line : lines) {
            if (isLikelyNoiseText(line, jobBoard)) {
                continue;
            }
            parts.add(line);
        }

        if (!parts.isEmpty()) {
            return joinLines(jobBoard ? parts : trimPromotionalLead(parts));
        }

        if (!lines.isEmpty() && hasMeaningfulJdSignals(lines)) {
            return joinLines(jobBoard ? lines : trimPromotionalLead(lines));
        }

        if ("saramin".equals(sourceSite)) {
            return "";
        }

        return joinLines(lines);
    }

    /**
     * Collects visible text in document order, one entry per block or line break, so that
     * headings and text outside p/li (div, td, br-separated) are kept without duplication.
     */
    static List<String> collectLines(Element root) {
        StringBuilder buffer = new StringBuilder();
        root.traverse(new NodeVisitor() {
            @Override
            public void head(Node node, int depth) {
                if (node instanceof TextNode textNode) {
                    buffer.append(textNode.getWholeText().replace('\n', ' ').replace('\r', ' '));
                } else if (node instanceof Element element && LINE_BREAK_TAGS.contains(element.normalName())) {
                    buffer.append('\n');
                }
            }

            @Override
            public void tail(Node node, int depth) {
                if (node instanceof Element element && LINE_BREAK_TAGS.contains(element.normalName())) {
                    buffer.append('\n');
                }
            }
        });

        List<String> lines = new ArrayList<>();
        for (String rawLine : buffer.toString().split("\n")) {
            String line = normalize(rawLine);
            if (!line.isBlank()) {
                lines.add(line);
            }
        }
        return lines;
    }

    static String joinLines(List<String> lines) {
        return String.join("\n", lines).trim();
    }

    private boolean isJobBoard(String sourceSite) {
        return "saramin".equals(sourceSite) || "jobkorea".equals(sourceSite);
    }

    private void removeNestedNoise(Element candidate, String sourceSite) {
        candidateSelector.removeNestedNoise(candidate, sourceSite);
    }

    private void removeDuplicatedHeadings(Element candidate, String title) {
        if (title.isBlank()) {
            return;
        }

        candidate.select("h1, h2").removeIf(element -> normalize(element.text()).equalsIgnoreCase(title));
    }

    private boolean isLikelyNoiseText(String text, boolean jobBoard) {
        String normalized = text.toLowerCase(Locale.ROOT);
        if (isSectionHeading(normalized)) {
            return false;
        }
        if (normalized.length() <= (jobBoard ? 1 : 4)) {
            return true;
        }

        for (String hint : SARAMIN_NOISE_HINTS) {
            if (normalized.contains(hint) && normalized.length() < 160) {
                return true;
            }
        }

        if (jobBoard) {
            return isJobBoardLineNoise(normalized);
        }

        int separatorCount = normalized.split("[|·/]").length - 1;
        if (separatorCount >= 3 && normalized.length() < 80) {
            return true;
        }

        for (String hint : NOISE_HINTS) {
            if (normalized.contains(hint) && normalized.length() < 120) {
                return true;
            }
        }

        int promotionalMatches = 0;
        for (String hint : PROMOTIONAL_HINTS) {
            if (containsHint(normalized, hint)) {
                promotionalMatches++;
            }
        }
        if (promotionalMatches >= 1 && normalized.length() < 160) {
            return true;
        }

        return false;
    }

    private boolean isSectionHeading(String normalized) {
        if (normalized.length() > SECTION_HEADING_MAX_LENGTH) {
            return false;
        }
        for (String hint : SECTION_HEADING_HINTS) {
            if (containsHint(normalized, hint)) {
                return true;
            }
        }
        return false;
    }

    private boolean isJobBoardLineNoise(String normalized) {
        if (normalized.length() > JOB_BOARD_LINE_NOISE_MAX_LENGTH || hasJdContentHint(normalized)) {
            return false;
        }
        for (String hint : JOB_BOARD_LINE_NOISE_HINTS) {
            if (normalized.contains(hint)) {
                return true;
            }
        }
        return false;
    }

    private List<String> trimPromotionalLead(List<String> parts) {
        if (parts.size() < 2) {
            return parts;
        }

        int firstContentIndex = findFirstContentIndex(parts);
        if (firstContentIndex <= 0) {
            return parts;
        }

        List<String> trimmed = new ArrayList<>();
        for (int i = 0; i < parts.size(); i++) {
            String text = parts.get(i);
            if (i < firstContentIndex && looksPromotionalLead(text)) {
                continue;
            }
            trimmed.add(text);
        }
        return trimmed.isEmpty() ? parts : trimmed;
    }

    private int findFirstContentIndex(List<String> parts) {
        for (int i = 0; i < parts.size(); i++) {
            if (hasJdContentHint(parts.get(i))) {
                return i;
            }
        }
        return -1;
    }

    private boolean looksPromotionalLead(String text) {
        String normalized = text.toLowerCase(Locale.ROOT);
        if (hasJdContentHint(normalized)) {
            return false;
        }

        int promotionalMatches = 0;
        for (String hint : PROMOTIONAL_HINTS) {
            if (containsHint(normalized, hint)) {
                promotionalMatches++;
            }
        }

        if (promotionalMatches > 0) {
            return true;
        }

        int englishLetters = countEnglishLetters(normalized);
        int koreanLetters = countKoreanLetters(normalized);

        return englishLetters > koreanLetters
                && normalized.length() < 180
                && !normalized.contains("experience")
                && !normalized.contains("requirement");
    }

    private boolean hasJdContentHint(String text) {
        String normalized = text.toLowerCase(Locale.ROOT);
        for (String hint : JD_CONTENT_HINTS) {
            if (containsHint(normalized, hint)) {
                return true;
            }
        }
        return false;
    }

    static boolean containsHint(String source, String hint) {
        if (hint.chars().allMatch(ch -> ch < 128 && Character.isLetterOrDigit(ch))) {
            String[] tokens = source.split("[^a-z0-9]+");
            for (String token : tokens) {
                if (token.equals(hint)) {
                    return true;
                }
            }
            return false;
        }

        return source.contains(hint);
    }

    private int countEnglishLetters(String text) {
        int count = 0;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
                count++;
            }
        }
        return count;
    }

    private int countKoreanLetters(String text) {
        int count = 0;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch >= 0xAC00 && ch <= 0xD7A3) {
                count++;
            }
        }
        return count;
    }

    private String trimDuplicatedTitlePrefix(String text, String title) {
        if (title.isBlank() || text.isBlank()) {
            return text;
        }

        if (text.length() > title.length() && text.startsWith(title)
                && Character.isWhitespace(text.charAt(title.length()))) {
            String trimmed = text.substring(title.length()).trim();
            if (trimmed.length() >= MIN_CONTENT_LENGTH) {
                return trimmed;
            }
        }
        return text;
    }

    private String detectSourceSite(String sourceUrl) {
        if (sourceUrl == null || sourceUrl.isBlank()) {
            return "unknown";
        }

        try {
            URI uri = new URI(sourceUrl);
            String host = uri.getHost();
            if (host == null) {
                return "unknown";
            }

            return switch (host.toLowerCase(Locale.ROOT)) {
                case "www.saramin.co.kr", "saramin.co.kr" -> "saramin";
                case "www.jobkorea.co.kr", "jobkorea.co.kr" -> "jobkorea";
                case "www.wanted.co.kr", "wanted.co.kr" -> "wanted";
                default -> "unknown";
            };
        } catch (URISyntaxException exception) {
            return "unknown";
        }
    }

    private boolean hasMinimumJdQuality(String text) {
        String normalized = text.toLowerCase(Locale.ROOT);
        int jdSignalCount = countJdSignals(normalized);

        if (jdSignalCount == 0) {
            return false;
        }

        int disqualifyingCount = 0;
        for (String hint : DISQUALIFYING_HINTS) {
            if (containsHint(normalized, hint)) {
                disqualifyingCount++;
            }
        }

        return disqualifyingCount < jdSignalCount;
    }

    private boolean hasMeaningfulJdSignals(List<String> parts) {
        int signalCount = 0;
        for (String part : parts) {
            signalCount += countJdSignals(part.toLowerCase(Locale.ROOT));
            if (signalCount >= 2) {
                return true;
            }
        }
        return false;
    }

    private int countJdSignals(String normalized) {
        int jdSignalCount = 0;
        for (String hint : JD_CONTENT_HINTS) {
            if (containsHint(normalized, hint)) {
                jdSignalCount++;
            }
        }
        return jdSignalCount;
    }

    private boolean looksLikeErrorPage(Document document, String jdText, String title, String sourceSite) {
        String combined = normalize(title + " " + jdText + " " + document.title()).toLowerCase(Locale.ROOT);
        for (String hint : ERROR_PAGE_HINTS) {
            if (combined.contains(hint)) {
                return true;
            }
        }
        if ("jobkorea".equals(sourceSite)) {
            for (String hint : JOBKOREA_ERROR_PAGE_HINTS) {
                if (combined.contains(hint)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean containsSaraminNoise(String text) {
        String normalized = text.toLowerCase(Locale.ROOT);
        for (String hint : SARAMIN_NOISE_HINTS) {
            if (normalized.contains(hint)) {
                return true;
            }
        }
        return false;
    }
}
