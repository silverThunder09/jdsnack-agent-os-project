package com.jdsnack.jd;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.match.JdSectionParser;
import com.jdsnack.match.JdSections;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class JdFetchService {

    private static final int MAX_RESPONSE_BODY_LENGTH = 1_000_000;
    private static final int MAX_PAGE_REDIRECTS = 3;
    private static final String SARAMIN_MOBILE_POSTING_PATH = "/job-search/view";
    private static final String SARAMIN_RELAY_POSTING_PATH = "/zf_user/jobs/relay/view";
    private static final Pattern SARAMIN_SHARE_PATH = Pattern.compile("/s/[A-Za-z0-9_-]+");
    private static final String JOBKOREA_DETAIL_PATH = "/Recruit/GI_Read_Comt_Ifrm";
    private static final String JOBKOREA_DESCRIPTION_FRAME_SELECTOR =
            "[data-jobview-section=job_description] iframe[srcdoc]";
    private static final String JOBKOREA_APP_SHARE_PATH = "/info/app_down.asp";
    private static final Pattern SHARED_JD_URL = Pattern.compile("(?iU)(?:^|[\\s<>\"])(https?://[^\\s<>\"]*)");
    private static final Pattern MOBILE_JOBKOREA_DETAIL_PATH =
            Pattern.compile("(?i)/Recruit/GI_Read(?:/([^/]+))?/?");
    private static final Pattern RSC_PUSH =
            Pattern.compile("(?s)\\s*self\\.__next_f\\.push\\s*\\((\\[.*])\\)\\s*;?\\s*");
    private static final Pattern RSC_SRC = Pattern.compile("\"src\"\\s*:\\s*(\"(?:[^\"\\\\]++|\\\\.)*+\")");
    private static final ObjectMapper JSON = new ObjectMapper();
    private final HttpClient httpClient;
    private final HttpClient imageHttpClient;
    private final JdHtmlExtractor jdHtmlExtractor;
    private final JdImageOcr jdImageOcr;
    private final AiUsageQuotaService quotaService;
    private final JdFetchLogRecorder fetchLogRecorder;
    private final WantedJdSourceAdapter wantedAdapter = new WantedJdSourceAdapter();

    @Autowired
    public JdFetchService(
            JdHtmlExtractor jdHtmlExtractor,
            JdImageOcr jdImageOcr,
            AiUsageQuotaService quotaService,
            JdFetchLogRecorder fetchLogRecorder
    ) {
        this(
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(10))
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build(),
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(10))
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .build(),
                jdHtmlExtractor,
                jdImageOcr,
                quotaService,
                fetchLogRecorder
        );
    }

    JdFetchService(
            HttpClient httpClient,
            HttpClient imageHttpClient,
            JdHtmlExtractor jdHtmlExtractor,
            JdImageOcr jdImageOcr,
            AiUsageQuotaService quotaService,
            JdFetchLogRecorder fetchLogRecorder
    ) {
        this.httpClient = httpClient;
        this.imageHttpClient = imageHttpClient;
        this.jdHtmlExtractor = jdHtmlExtractor;
        this.jdImageOcr = jdImageOcr;
        this.quotaService = quotaService;
        this.fetchLogRecorder = fetchLogRecorder;
    }

    public JdFetchResponse fetch(String userId, JdFetchRequest request) {
        long startedAt = System.nanoTime();
        FetchAttempt attempt = new FetchAttempt();
        ErrorCode failureCode = ErrorCode.INTERNAL_ERROR;
        try {
            URI uri = validateUrl(request, attempt);
            JdFetchResponse response = fetchValidatedUrl(userId, uri, attempt);
            attempt.mode = response.fetchMode();
            failureCode = null;
            return response;
        } catch (ApiException exception) {
            failureCode = exception.errorCode();
            throw exception;
        } finally {
            fetchLogRecorder.record(attempt.siteHost, failureCode, attempt.mode, startedAt);
        }
    }

    private JdFetchResponse fetchValidatedUrl(String userId, URI uri, FetchAttempt attempt) {
        var imageOcrFallback = new JdImageOcrFallback(
                imageHttpClient, jdHtmlExtractor, jdImageOcr, () -> quotaService.reserveJdOcr(userId),
                () -> attempt.mode = JdImageOcrFallback.IMAGE_OCR_FETCH_MODE);
        JdFetchResponse content = fetchContent(uri, imageOcrFallback, attempt);
        JdSections sections = JdSectionParser.fromHeadings(content.jdText());
        return new JdFetchResponse(
                content.jdText(), content.sourceUrl(), content.title(), content.fetchMode(), content.sourceSite(),
                new JdFetchResponse.SectionCounts(
                        sections.responsibilities().size(), sections.requirements().size(),
                        sections.preferred().size(), sections.techStack().size())
        );
    }

    private JdFetchResponse fetchContent(URI inputUri, JdImageOcrFallback imageOcrFallback, FetchAttempt attempt) {
        try {
            attempt.mode = JdHtmlExtractor.FETCH_MODE;
            URI uri = isSaraminShortHost(inputUri.getHost()) ? resolveSaraminShortLink(inputUri) : inputUri;
            String jdUrl = uri.toString();
            String sourceSite = sourceSiteFor(uri);
            List<FetchedHtml> fetchedPages = new ArrayList<>();
            FetchedHtml page = fetchHtml(buildPageRequest(uri));
            fetchedPages.add(page);
            if ("wanted".equals(sourceSite)) {
                wantedAdapter.verifyAvailable(page.html());
            }
            if ("jobkorea".equals(sourceSite)) {
                Optional<JdFetchResponse> detailResponse =
                        tryJobKoreaDetail(page, uri, jdUrl, fetchedPages, imageOcrFallback);
                if (detailResponse.isPresent()) {
                    return detailResponse.get();
                }
                if (fetchedPages.size() > 1) {
                    // The detail document was found but holds no text body: read its images first,
                    // because the outer page only carries summary and benefit blocks.
                    Optional<JdFetchResponse> ocrResponse = imageOcrFallback.tryExtract(fetchedPages, jdUrl, sourceSite);
                    if (ocrResponse.isPresent()) {
                        return ocrResponse.get();
                    }
                }
            }
            try {
                attempt.mode = JdHtmlExtractor.FETCH_MODE;
                return jdHtmlExtractor.extract(page.html(), jdUrl);
            } catch (ApiException exception) {
                if (!shouldTrySaraminAjaxFallback(exception, uri)) {
                    Optional<JdFetchResponse> ocrResponse = imageOcrFallback.tryExtract(fetchedPages, jdUrl, sourceSite);
                    if (ocrResponse.isPresent()) {
                        return ocrResponse.get();
                    }
                    throw exception;
                }
                try {
                    return fetchSaraminFallback(uri, jdUrl, exception, fetchedPages);
                } catch (ApiException fallbackException) {
                    Optional<JdFetchResponse> ocrResponse = imageOcrFallback.tryExtract(fetchedPages, jdUrl, sourceSite);
                    if (ocrResponse.isPresent()) {
                        return ocrResponse.get();
                    }
                    throw fallbackException;
                }
            }
        } catch (IOException exception) {
            throw new ApiException(ErrorCode.JD_FETCH_FAILED, exception);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new ApiException(ErrorCode.JD_FETCH_FAILED, exception);
        }
    }

    private HttpRequest buildPageRequest(URI uri) {
        return HttpRequest.newBuilder()
                .uri(uri)
                .timeout(Duration.ofSeconds(15))
                .header("User-Agent", "Mozilla/5.0 (compatible; JDSnack/1.0)")
                .header("Accept", "text/html,application/xhtml+xml")
                .header("Accept-Language", "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7")
                .GET()
                .build();
    }

    private JdFetchResponse fetchSaraminFallback(
            URI uri,
            String jdUrl,
            ApiException originalException,
            List<FetchedHtml> fetchedPages
    )
            throws IOException, InterruptedException {
        ApiException lastException = originalException;

        try {
            FetchedHtml ajaxPage = fetchHtml(buildSaraminAjaxRequest(uri));
            fetchedPages.add(ajaxPage);
            String detailUrl = extractSaraminDetailIframeUrl(ajaxPage.html(), uri);
            if (!detailUrl.isBlank()) {
                FetchedHtml detailPage = fetchHtml(buildDetailRequest(URI.create(detailUrl), uri));
                fetchedPages.add(detailPage);
                return jdHtmlExtractor.extract(detailPage.html(), jdUrl);
            }
            return jdHtmlExtractor.extract(ajaxPage.html(), jdUrl);
        } catch (ApiException exception) {
            lastException = exception;
            if (!isSaraminFallbackable(exception)) {
                throw exception;
            }
        }

        try {
            FetchedHtml detailPage = fetchHtml(buildDetailRequest(buildSaraminDirectDetailUri(uri), uri));
            fetchedPages.add(detailPage);
            return jdHtmlExtractor.extract(detailPage.html(), jdUrl);
        } catch (ApiException exception) {
            if (!isSaraminFallbackable(exception)) {
                throw exception;
            }
            throw lastException;
        }
    }

    private Optional<JdFetchResponse> tryJobKoreaDetail(
            FetchedHtml page,
            URI uri,
            String jdUrl,
            List<FetchedHtml> fetchedPages,
            JdImageOcrFallback imageOcrFallback
    ) throws IOException, InterruptedException {
        Document document = Jsoup.parse(page.html(), page.uri().toString());
        String pageTitle = JdHtmlExtractor.normalize(document.title());
        String postingId = jobKoreaPostingId(uri);
        Optional<URI> detailUri = extractJobKoreaDetailIframeUrl(document, page.uri(), postingId);
        boolean fromRsc = detailUri.isEmpty();
        if (fromRsc) {
            Element embeddedFrame = document.selectFirst(JOBKOREA_DESCRIPTION_FRAME_SELECTOR);
            if (embeddedFrame != null && !embeddedFrame.attr("srcdoc").isBlank()) {
                return tryJobKoreaEmbeddedDescription(page, embeddedFrame, jdUrl, pageTitle, fetchedPages);
            }
            detailUri = extractJobKoreaRscDetailUrl(document, page.uri(), postingId);
            if (detailUri.isEmpty()) {
                return Optional.empty();
            }
        }
        FetchedHtml detailPage;
        try {
            FetchedHtml fetchedDetail = fetchHtml(buildDetailRequest(detailUri.get(), uri));
            detailPage = new FetchedHtml(fetchedDetail.uri(), fetchedDetail.html(), true);
        } catch (ApiException | IOException exception) {
            if (fromRsc) {
                throw exception;
            }
            return Optional.empty();
        }

        fetchedPages.add(detailPage);
        try {
            return Optional.of(withPostingTitle(jdHtmlExtractor.extractDetailDocument(detailPage.html(), jdUrl), pageTitle));
        } catch (ApiException exception) {
            if (fromRsc) {
                return Optional.of(imageOcrFallback.tryExtract(List.of(detailPage), jdUrl, "jobkorea")
                        .map(detail -> withPostingTitle(detail, pageTitle))
                        .orElseThrow(() -> exception));
            }
            return Optional.empty();
        }
    }

    /**
     * The current JobKorea posting page embeds the body document as the srcdoc of the
     * job_description section's iframe. Its images are resolved against the posting page,
     * never against the document's own base href.
     */
    private Optional<JdFetchResponse> tryJobKoreaEmbeddedDescription(
            FetchedHtml page,
            Element frame,
            String jdUrl,
            String pageTitle,
            List<FetchedHtml> fetchedPages
    ) {
        FetchedHtml descriptionPage = new FetchedHtml(page.uri(), frame.attr("srcdoc"), true);
        fetchedPages.add(descriptionPage);
        try {
            JdFetchResponse detail = jdHtmlExtractor.extractDetailDocument(descriptionPage.html(), jdUrl);
            return Optional.of(withPostingTitle(detail, pageTitle));
        } catch (ApiException exception) {
            return Optional.empty();
        }
    }

    private JdFetchResponse withPostingTitle(JdFetchResponse detail, String pageTitle) {
        return new JdFetchResponse(
                detail.jdText(),
                detail.sourceUrl(),
                pageTitle.isBlank() ? detail.title() : pageTitle,
                detail.fetchMode(),
                detail.sourceSite()
        );
    }

    private Optional<URI> extractJobKoreaDetailIframeUrl(Document document, URI pageUri, String postingId) {
        if (postingId.isBlank()) {
            return Optional.empty();
        }
        for (Element iframe : document.select("iframe[src]")) {
            Optional<URI> detailUri = resolveJobKoreaDetailUri(iframe.attr("src").trim(), pageUri, postingId);
            if (detailUri.isPresent()) {
                return detailUri;
            }
        }
        return Optional.empty();
    }

    private Optional<URI> extractJobKoreaRscDetailUrl(Document document, URI pageUri, String postingId) {
        if (postingId.isBlank()) {
            return Optional.empty();
        }
        StringBuilder payload = new StringBuilder();
        for (Element script : document.select("script:not([src])")) {
            Matcher push = RSC_PUSH.matcher(script.data());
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
        Matcher source = RSC_SRC.matcher(payload);
        while (source.find()) {
            try {
                String src = Parser.unescapeEntities(JSON.readValue(source.group(1), String.class), true);
                Optional<URI> detailUri = resolveJobKoreaDetailUri(src, pageUri, postingId);
                if (detailUri.isPresent()) {
                    return detailUri;
                }
            } catch (JsonProcessingException ignored) {
                // A malformed prop must not obscure another declared address.
            }
        }
        return Optional.empty();
    }

    private Optional<URI> resolveJobKoreaDetailUri(String src, URI pageUri, String postingId) {
        if (src.isBlank()) {
            return Optional.empty();
        }
        try {
            URI detailUri = pageUri.resolve(src);
            if (isAllowedPageUri(detailUri, pageUri)
                    && "jobkorea".equals(sourceSiteFor(detailUri))
                    && JOBKOREA_DETAIL_PATH.equalsIgnoreCase(detailUri.getPath())
                    && postingId.equals(queryParamOrDefault(detailUri, "Gno", ""))) {
                return Optional.of(detailUri);
            }
        } catch (IllegalArgumentException ignored) {
            // Ignore a malformed address declared by the posting page.
        }
        return Optional.empty();
    }

    private String jobKoreaPostingId(URI uri) {
        String path = uri.getRawPath();
        if (path == null || !path.matches("(?i)/Recruit/GI_Read/[1-9]\\d*/?")) {
            return "";
        }
        String trimmed = path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
        return trimmed.substring(trimmed.lastIndexOf('/') + 1);
    }

    private boolean isSaraminFallbackable(ApiException exception) {
        return exception.errorCode() == ErrorCode.JD_FETCH_EMPTY_CONTENT
                || exception.errorCode() == ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE
                || exception.errorCode() == ErrorCode.JD_FETCH_FAILED;
    }

    private URI buildSaraminDirectDetailUri(URI uri) {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("rec_idx", requireQueryParam(uri, "rec_idx"));
        query.put("rec_seq", "0");
        query.put("t_ref", queryParamOrDefault(uri, "t_ref", "search"));
        query.put("t_ref_content", queryParamOrDefault(uri, "t_ref_content", "generic"));

        String encodedQuery = encodeForm(query);
        return URI.create(uri.getScheme() + "://" + uri.getHost() + "/zf_user/jobs/relay/view-detail?" + encodedQuery);
    }

    private HttpRequest buildSaraminAjaxRequest(URI uri) {
        URI ajaxUri = URI.create(uri.getScheme() + "://" + uri.getHost() + "/zf_user/jobs/relay/view-ajax");
        Map<String, String> form = new LinkedHashMap<>();
        form.put("rec_idx", requireQueryParam(uri, "rec_idx"));
        form.put("rec_seq", "0");
        form.put("view_type", queryParamOrDefault(uri, "view_type", "search"));
        form.put("t_ref", queryParamOrDefault(uri, "t_ref", "search"));
        form.put("t_ref_content", queryParamOrDefault(uri, "t_ref_content", "generic"));
        form.put("search_uuid", queryParamOrDefault(uri, "search_uuid", ""));
        form.put("searchType", queryParamOrDefault(uri, "searchType", ""));
        form.put("searchword", queryParamOrDefault(uri, "searchword", ""));

        return HttpRequest.newBuilder()
                .uri(ajaxUri)
                .timeout(Duration.ofSeconds(15))
                .header("User-Agent", "Mozilla/5.0 (compatible; JDSnack/1.0)")
                .header("Accept", "text/html, */*; q=0.01")
                .header("Accept-Language", "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7")
                .header("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
                .header("X-Requested-With", "XMLHttpRequest")
                .header("Referer", uri.toString())
                .POST(HttpRequest.BodyPublishers.ofString(encodeForm(form)))
                .build();
    }

    private HttpRequest buildDetailRequest(URI uri, URI refererUri) {
        return HttpRequest.newBuilder()
                .uri(uri)
                .timeout(Duration.ofSeconds(15))
                .header("User-Agent", "Mozilla/5.0 (compatible; JDSnack/1.0)")
                .header("Accept", "text/html,application/xhtml+xml")
                .header("Accept-Language", "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7")
                .header("Referer", refererUri.toString())
                .GET()
                .build();
    }

    private FetchedHtml fetchHtml(HttpRequest httpRequest) throws IOException, InterruptedException {
        HttpRequest currentRequest = httpRequest;
        for (int redirects = 0; redirects <= MAX_PAGE_REDIRECTS; redirects++) {
            HttpResponse<InputStream> response = httpClient.send(currentRequest, HttpResponse.BodyHandlers.ofInputStream());
            URI responseUri = response.uri() == null ? currentRequest.uri() : response.uri();
            if (!isAllowedPageUri(responseUri, httpRequest.uri())) {
                closeResponseBody(response);
                throw new ApiException(ErrorCode.JD_FETCH_FAILED);
            }
            if (response.statusCode() >= 300 && response.statusCode() < 400) {
                closeResponseBody(response);
                if (redirects == MAX_PAGE_REDIRECTS) {
                    throw new ApiException(ErrorCode.JD_FETCH_FAILED);
                }
                URI nextUri = resolveRedirectLocation(response, responseUri);
                if (!isAllowedPageUri(nextUri, httpRequest.uri())) {
                    throw new ApiException(ErrorCode.JD_FETCH_FAILED);
                }
                currentRequest = buildRedirectRequest(currentRequest, nextUri, response.statusCode());
                continue;
            }
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                closeResponseBody(response);
                throw new ApiException(ErrorCode.JD_FETCH_FAILED);
            }
            String contentType = response.headers().firstValue("Content-Type")
                    .orElse("").toLowerCase(Locale.ROOT);
            if (!contentType.startsWith("text/html")
                    && !contentType.startsWith("application/xhtml+xml")) {
                closeResponseBody(response);
                throw new ApiException(ErrorCode.JD_FETCH_FAILED);
            }
            if (response.headers().firstValueAsLong("Content-Length")
                    .orElse(0) > MAX_RESPONSE_BODY_LENGTH) {
                closeResponseBody(response);
                throw new ApiException(ErrorCode.JD_FETCH_FAILED);
            }
            try (InputStream body = response.body()) {
                if (body == null) {
                    throw new ApiException(ErrorCode.JD_FETCH_FAILED);
                }
                byte[] bytes = body.readNBytes(MAX_RESPONSE_BODY_LENGTH + 1);
                if (bytes.length > MAX_RESPONSE_BODY_LENGTH) {
                    throw new ApiException(ErrorCode.JD_FETCH_FAILED);
                }
                return new FetchedHtml(responseUri, new String(bytes, StandardCharsets.UTF_8));
            }
        }
        throw new ApiException(ErrorCode.JD_FETCH_FAILED);
    }

    private URI resolveSaraminShortLink(URI shortUri) throws IOException, InterruptedException {
        URI currentUri = shortUri;
        for (int redirects = 0; redirects <= MAX_PAGE_REDIRECTS; redirects++) {
            HttpResponse<InputStream> response =
                    httpClient.send(buildPageRequest(currentUri), HttpResponse.BodyHandlers.ofInputStream());
            closeResponseBody(response);
            switch (response.statusCode()) {
                case 301, 302, 303, 307, 308 -> { }
                default -> throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
            }
            if (redirects == MAX_PAGE_REDIRECTS) {
                break;
            }

            URI nextUri = resolveRedirectLocation(response, currentUri);
            if (!isSafeJdUri(nextUri)) {
                throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
            }
            try {
                if (isSaraminShortHost(nextUri.getHost())) {
                    validateSaraminShortPath(nextUri);
                    currentUri = nextUri;
                    continue;
                }
                if (isSaraminPostingUri(nextUri)) {
                    return saraminRelayUri(requirePostingQueryId(nextUri, "rec_idx", false));
                }
            } catch (ApiException exception) {
                throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE, exception);
            }
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
        throw new ApiException(ErrorCode.JD_FETCH_FAILED);
    }

    private URI resolveRedirectLocation(HttpResponse<?> response, URI currentUri) {
        String location = response.headers().firstValue("Location").filter(value -> !value.isBlank())
                .orElseThrow(() -> new ApiException(ErrorCode.JD_FETCH_FAILED));
        try {
            return currentUri.resolve(location);
        } catch (IllegalArgumentException exception) {
            throw new ApiException(ErrorCode.JD_FETCH_FAILED, exception);
        }
    }

    private HttpRequest buildRedirectRequest(HttpRequest previousRequest, URI nextUri, int statusCode) {
        if (statusCode != 307 && statusCode != 308) {
            return buildPageRequest(nextUri);
        }

        HttpRequest.Builder builder = HttpRequest.newBuilder(nextUri)
                .timeout(Duration.ofSeconds(15));
        previousRequest.headers().map().forEach((name, values) ->
                values.forEach(value -> builder.header(name, value)));
        return builder.method(previousRequest.method(),
                previousRequest.bodyPublisher().orElse(HttpRequest.BodyPublishers.noBody()))
                .build();
    }

    private void closeResponseBody(HttpResponse<InputStream> response) {
        if (response.body() != null) {
            try {
                response.body().close();
            } catch (IOException ignored) {
                // Discard the rejected response while preserving its original error.
            }
        }
    }

    private boolean isAllowedPageUri(URI uri, URI origin) {
        if (!isSafeJdUri(uri) || !isSupportedHost(uri.getHost())
                || !sourceSiteFor(uri).equals(sourceSiteFor(origin))) {
            return false;
        }
        return !"wanted".equals(sourceSiteFor(origin))
                || !wantedPostingId(uri).isBlank()
                && wantedPostingId(uri).equals(wantedPostingId(origin));
    }

    private boolean isSafeJdUri(URI uri) {
        return uri != null
                && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                && uri.getHost() != null
                && uri.getHost().equalsIgnoreCase(uri.getRawAuthority())
                && !isUnsafeHost(uri.getHost());
    }

    private boolean shouldTrySaraminAjaxFallback(ApiException exception, URI uri) {
        return (exception.errorCode() == ErrorCode.JD_FETCH_EMPTY_CONTENT
                || exception.errorCode() == ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE)
                && isSaraminRelayView(uri)
                && !queryParamOrDefault(uri, "rec_idx", "").isBlank();
    }

    private boolean isSaraminRelayView(URI uri) {
        String path = uri.getPath() == null ? "" : uri.getPath();
        return isSaraminHost(uri.getHost()) && path.equals(SARAMIN_RELAY_POSTING_PATH);
    }

    private String requireQueryParam(URI uri, String name) {
        String value = queryParamOrDefault(uri, name, "");
        if (value.isBlank()) {
            throw new ApiException(ErrorCode.INVALID_JD_URL);
        }
        return value;
    }

    private String queryParamOrDefault(URI uri, String name, String defaultValue) {
        String rawQuery = uri.getRawQuery();
        if (rawQuery == null || rawQuery.isBlank()) {
            return defaultValue;
        }

        for (String pair : rawQuery.split("&")) {
            int separatorIndex = pair.indexOf('=');
            String key = separatorIndex >= 0 ? pair.substring(0, separatorIndex) : pair;
            if (!key.equals(name)) {
                continue;
            }
            return separatorIndex >= 0 ? pair.substring(separatorIndex + 1) : "";
        }
        return defaultValue;
    }

    private String encodeForm(Map<String, String> form) {
        StringBuilder builder = new StringBuilder();
        for (Map.Entry<String, String> entry : form.entrySet()) {
            if (builder.length() > 0) {
                builder.append('&');
            }
            builder.append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8));
            builder.append('=');
            builder.append(URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8));
        }
        return builder.toString();
    }

    private String extractSaraminDetailIframeUrl(String html, URI pageUri) {
        Element iframe = Jsoup.parse(html, pageUri.toString()).selectFirst("iframe.iframe_content[src*=/zf_user/jobs/relay/view-detail]");
        if (iframe == null) {
            return "";
        }

        String src = iframe.attr("src").trim();
        if (src.isBlank()) {
            return "";
        }

        URI detailUri = pageUri.resolve(src);
        if (!isSaraminHost(detailUri.getHost()) || !"/zf_user/jobs/relay/view-detail".equals(detailUri.getPath())) {
            return "";
        }

        return detailUri.toString();
    }

    private URI validateUrl(JdFetchRequest request, FetchAttempt attempt) {
        try {
            URI uri = new URI(extractSharedUrl(request));
            String host = uri.getHost();
            attempt.siteHost = representativeHost(uri);
            if (!isSafeJdUri(uri)) {
                throw new ApiException(ErrorCode.INVALID_JD_URL);
            }
            String normalizedHost = host.toLowerCase(Locale.ROOT);
            if (normalizedHost.equals("m.saramin.co.kr")) {
                return normalizeMobileSaramin(uri);
            }
            if (normalizedHost.equals("m.jobkorea.co.kr")) {
                return normalizeMobileJobKorea(uri);
            }
            if (isSaraminShortHost(host)) {
                validateSaraminShortPath(uri);
                return uri;
            }
            if (!isSupportedHost(host)) {
                throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
            }
            if (isWantedHost(host) && !isWantedPostingPath(uri)) {
                throw new ApiException(ErrorCode.INVALID_JD_URL);
            }

            return uri;
        } catch (URISyntaxException exception) {
            throw new ApiException(ErrorCode.INVALID_JD_URL);
        }
    }

    private String representativeHost(URI uri) {
        String host = uri.getHost();
        if ("m.saramin.co.kr".equalsIgnoreCase(host) || isSaraminShortHost(host)) {
            return "saramin.co.kr";
        }
        if ("m.jobkorea.co.kr".equalsIgnoreCase(host)) {
            return "jobkorea.co.kr";
        }
        return switch (sourceSiteFor(uri)) {
            case "saramin" -> "saramin.co.kr";
            case "jobkorea" -> "jobkorea.co.kr";
            case "wanted" -> "wanted.co.kr";
            default -> null;
        };
    }

    private static final class FetchAttempt {
        private String siteHost;
        private String mode;
    }

    private String extractSharedUrl(JdFetchRequest request) {
        String input = request == null || request.jdUrl() == null ? "" : request.jdUrl();
        Matcher links = SHARED_JD_URL.matcher(input);
        if (!links.find()) {
            throw new ApiException(ErrorCode.INVALID_JD_URL);
        }
        String url = links.group(1);
        if (links.find()) {
            throw new ApiException(ErrorCode.INVALID_JD_URL);
        }
        return url;
    }

    private URI normalizeMobileSaramin(URI uri) {
        if (!SARAMIN_MOBILE_POSTING_PATH.equals(uri.getRawPath())) {
            throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
        }
        return saraminRelayUri(requirePostingQueryId(uri, "rec_idx", false));
    }

    private URI saraminRelayUri(String id) {
        return URI.create("https://www.saramin.co.kr" + SARAMIN_RELAY_POSTING_PATH + "?rec_idx=" + id);
    }

    private boolean isSaraminShortHost(String host) {
        return "saram.in".equalsIgnoreCase(host) || "r.saramin.co.kr".equalsIgnoreCase(host);
    }

    private void validateSaraminShortPath(URI uri) {
        String path = uri.getRawPath();
        if ("saram.in".equalsIgnoreCase(uri.getHost()) && SARAMIN_SHARE_PATH.matcher(path).matches()) {
            return;
        }
        if ("r.saramin.co.kr".equalsIgnoreCase(uri.getHost()) && path.matches("/r=[^/]*")) {
            positivePostingId(path.substring("/r=".length()));
            return;
        }
        throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
    }

    private boolean isSaraminPostingUri(URI uri) {
        String path = uri.getRawPath();
        if ("m.saramin.co.kr".equalsIgnoreCase(uri.getHost())) {
            return SARAMIN_MOBILE_POSTING_PATH.equals(path);
        }
        return isSaraminHost(uri.getHost())
                && ("/zf_user/jobs/view".equals(path) || SARAMIN_RELAY_POSTING_PATH.equals(path));
    }

    private String requirePostingQueryId(URI uri, String queryKey, boolean ignoreCase) {
        String id = null;
        String query = uri.getRawQuery();
        if (query != null) {
            for (String pair : query.split("&")) {
                String[] parameter = pair.split("=", 2);
                String key = URLDecoder.decode(parameter[0], StandardCharsets.UTF_8);
                if (!(ignoreCase ? queryKey.equalsIgnoreCase(key) : queryKey.equals(key))) {
                    continue;
                }
                if (id != null || parameter.length != 2) {
                    throw new ApiException(ErrorCode.INVALID_JD_URL);
                }
                id = parameter[1];
            }
        }
        return positivePostingId(id);
    }

    private URI normalizeMobileJobKorea(URI uri) {
        String path = uri.getRawPath();
        String id;
        if (JOBKOREA_APP_SHARE_PATH.equalsIgnoreCase(path)) {
            id = requirePostingQueryId(uri, "Gno", true);
        } else {
            Matcher detail = MOBILE_JOBKOREA_DETAIL_PATH.matcher(path);
            if (!detail.matches()) {
                throw new ApiException(ErrorCode.JD_FETCH_UNSUPPORTED_SOURCE);
            }
            id = positivePostingId(detail.group(1));
        }
        return URI.create("https://www.jobkorea.co.kr/Recruit/GI_Read/" + id);
    }

    private String positivePostingId(String id) {
        if (id == null || !id.matches("0*[1-9][0-9]*")) {
            throw new ApiException(ErrorCode.INVALID_JD_URL);
        }
        return id.replaceFirst("^0+", "");
    }

    private boolean isSupportedHost(String host) {
        if (host == null) {
            return false;
        }

        String normalizedHost = host.toLowerCase(Locale.ROOT);
        return isSaraminHost(normalizedHost)
                || normalizedHost.equals("www.jobkorea.co.kr")
                || normalizedHost.equals("jobkorea.co.kr")
                || isWantedHost(normalizedHost);
    }

    private String sourceSiteFor(URI uri) {
        if (isSaraminHost(uri.getHost())) {
            return "saramin";
        }
        String normalizedHost = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        if (normalizedHost.equals("www.jobkorea.co.kr") || normalizedHost.equals("jobkorea.co.kr")) {
            return "jobkorea";
        }
        if (isWantedHost(normalizedHost)) {
            return "wanted";
        }
        return "";
    }

    private boolean isWantedHost(String host) {
        if (host == null) {
            return false;
        }
        String normalized = host.toLowerCase(Locale.ROOT);
        return normalized.equals("www.wanted.co.kr") || normalized.equals("wanted.co.kr");
    }

    private boolean isWantedPostingPath(URI uri) {
        return !wantedPostingId(uri).isBlank();
    }

    private String wantedPostingId(URI uri) {
        String path = uri.getRawPath();
        if (path == null || !path.matches("/wd/[1-9]\\d*/?")) {
            return "";
        }
        return path.substring(4, path.endsWith("/") ? path.length() - 1 : path.length());
    }

    private boolean isSaraminHost(String host) {
        if (host == null) {
            return false;
        }

        String normalizedHost = host.toLowerCase(Locale.ROOT);
        return normalizedHost.equals("www.saramin.co.kr") || normalizedHost.equals("saramin.co.kr");
    }

    private boolean isUnsafeHost(String host) {
        String normalizedHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(normalizedHost) || normalizedHost.endsWith(".localhost")) {
            return true;
        }

        if (isIpv4Literal(normalizedHost)) {
            return isUnsafeIpv4(normalizedHost);
        }

        if (normalizedHost.startsWith("[") && normalizedHost.endsWith("]")) {
            String ipv6 = normalizedHost.substring(1, normalizedHost.length() - 1);
            return isUnsafeIpv6(ipv6);
        }

        return false;
    }

    private boolean isIpv4Literal(String host) {
        return host.matches("\\d+\\.\\d+\\.\\d+\\.\\d+");
    }

    private boolean isUnsafeIpv4(String host) {
        String[] parts = host.split("\\.");
        if (parts.length != 4) {
            return true;
        }

        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            int value = Integer.parseInt(parts[i]);
            if (value < 0 || value > 255) {
                return true;
            }
            octets[i] = value;
        }

        return octets[0] == 127
                || octets[0] == 10
                || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31)
                || (octets[0] == 192 && octets[1] == 168)
                || (octets[0] == 169 && octets[1] == 254)
                || octets[0] == 0;
    }

    private boolean isUnsafeIpv6(String host) {
        String normalized = host.toLowerCase(Locale.ROOT);
        return normalized.equals("::1")
                || normalized.startsWith("fc")
                || normalized.startsWith("fd")
                || normalized.startsWith("fe80");
    }

}
