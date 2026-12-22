package com.jdsnack.jd;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * Request-scoped image fallback for supported job boards. It owns source-specific
 * candidate discovery, redirect handling, byte limits, and OCR validation so
 * {@link JdFetchService} remains responsible for the primary HTML flow.
 */
final class JdImageOcrFallback {

    private static final int MAX_IMAGE_BODY_LENGTH = 8 * 1024 * 1024;
    private static final int MAX_IMAGE_REDIRECTS = 3;
    static final String IMAGE_OCR_FETCH_MODE = "image-ocr";
    private static final int MAX_OCR_IMAGES = 10;
    private static final long MAX_TOTAL_IMAGE_BYTES = 24L * 1024 * 1024;
    private static final long MIN_CONTENT_IMAGE_AREA = 200L * 200;
    private static final List<String> SARAMIN_IMAGE_CONTAINER_SELECTORS = List.of(
            ".user_content",
            ".wrap_jv_cont",
            ".jv_cont"
    );
    private static final List<String> JOBKOREA_IMAGE_CONTAINER_SELECTORS = List.of(
            "#jobkorea-job-description",
            ".jobkorea-job-description",
            "[data-jobkorea-description]"
    );
    private static final String JOBKOREA_DETAIL_PATH = "/Recruit/GI_Read_Comt_Ifrm";
    private static final List<String> WANTED_IMAGE_CONTAINER_SELECTORS = List.of(
            "main article[class*=JobDescription]",
            "section[class*=descriptionWrapper] article"
    );

    private final HttpClient httpClient;
    private final JdHtmlExtractor htmlExtractor;
    private final JdImageOcr imageOcr;
    private final Runnable reserveQuota;
    private final Runnable onAttempt;
    private boolean quotaReserved;

    JdImageOcrFallback(
            HttpClient httpClient, JdHtmlExtractor htmlExtractor, JdImageOcr imageOcr,
            Runnable reserveQuota, Runnable onAttempt
    ) {
        this.httpClient = httpClient;
        this.htmlExtractor = htmlExtractor;
        this.imageOcr = imageOcr;
        this.reserveQuota = reserveQuota;
        this.onAttempt = onAttempt;
    }

    Optional<JdFetchResponse> tryExtract(List<FetchedHtml> fetchedPages, String jdUrl, String sourceSite) {
        if (!imageOcr.isAvailable()) {
            return Optional.empty();
        }

        List<ImageCandidate> candidates = findImageCandidates(fetchedPages, sourceSite);
        if (candidates.isEmpty()) {
            return Optional.empty();
        }
        onAttempt.run();

        List<String> texts = new ArrayList<>();
        long totalBytes = 0;
        for (ImageCandidate candidate : candidates) {
            Optional<DownloadedImage> image;
            try {
                image = downloadImage(candidate.uri(), sourceSite);
            } catch (IOException | RuntimeException exception) {
                continue;
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                return Optional.empty();
            }
            if (image.isEmpty()) {
                continue;
            }
            DownloadedImage downloaded = image.get();
            totalBytes += downloaded.bytes().length;
            if (totalBytes > MAX_TOTAL_IMAGE_BYTES) {
                break;
            }
            if (!quotaReserved) {
                reserveQuota.run();
                quotaReserved = true;
            }
            try {
                String text = htmlExtractor.normalizeOcrText(
                        imageOcr.extractText(downloaded.bytes(), downloaded.mimeType())
                );
                if (!text.isBlank()) {
                    texts.add(text);
                }
            } catch (RuntimeException exception) {
                // One unreadable image must not discard the text read from the others.
            }
        }

        String jdText = String.join("\n", texts);
        if (!htmlExtractor.isValidOcrText(jdText)) {
            return Optional.empty();
        }
        if ("wanted".equals(sourceSite) && !WantedJdSourceAdapter.hasJobSections(jdText)) {
            return Optional.empty();
        }

        return Optional.of(new JdFetchResponse(
                jdText,
                jdUrl,
                candidates.get(0).title(),
                IMAGE_OCR_FETCH_MODE,
                sourceSite
        ));
    }

    /**
     * Returns the description images of the page holding the best-scored image, in document order.
     * Posting bodies are often split into one image per section, so every such image is read.
     */
    private List<ImageCandidate> findImageCandidates(List<FetchedHtml> fetchedPages, String sourceSite) {
        List<ImageCandidate> candidates = new ArrayList<>();
        for (int pageIndex = 0; pageIndex < fetchedPages.size(); pageIndex++) {
            FetchedHtml page = fetchedPages.get(pageIndex);
            List<String> selectors = page.detailDocument()
                    ? List.of("body")
                    : imageContainerSelectors(sourceSite, page.uri());
            if (selectors.isEmpty()) {
                continue;
            }
            String imageSelector = String.join(", ", selectors.stream().map(selector -> selector + " img[src]").toList());
            Document document = Jsoup.parse(page.html(), page.uri().toString());
            // A body-only detail document has no title of its own; the posting page carries it.
            String title = page.detailDocument() && pageIndex > 0
                    ? extractPageTitle(Jsoup.parse(fetchedPages.get(0).html()))
                    : extractPageTitle(document);
            for (Element image : document.select(imageSelector)) {
                int candidatePageIndex = pageIndex;
                resolveImageUri(page.uri(), image.attr("src")).ifPresent(uri -> candidates.add(
                        new ImageCandidate(uri, title, imageScore(image, candidatePageIndex),
                                candidatePageIndex, isDecorative(image))
                ));
            }
        }
        Optional<ImageCandidate> best = candidates.stream().max(Comparator.comparingLong(ImageCandidate::score));
        if (best.isEmpty()) {
            return List.of();
        }

        List<ImageCandidate> selected = new ArrayList<>();
        Set<URI> seen = new HashSet<>();
        for (ImageCandidate candidate : candidates) {
            if (candidate.pageIndex() != best.get().pageIndex()
                    || (candidate.decorative() && candidate != best.get())
                    || !seen.add(candidate.uri())) {
                continue;
            }
            selected.add(candidate);
            if (selected.size() == MAX_OCR_IMAGES) {
                break;
            }
        }
        if (!selected.contains(best.get())) {
            selected.set(selected.size() - 1, best.get());
        }
        return selected;
    }

    /** Images declared smaller than an icon or banner strip are logos and dividers, not posting text. */
    private boolean isDecorative(Element image) {
        String width = image.attr("width").replaceAll("[^0-9]", "");
        String height = image.attr("height").replaceAll("[^0-9]", "");
        if (width.isBlank() || height.isBlank()) {
            return false;
        }
        return positiveDimension(image, "width") * positiveDimension(image, "height") < MIN_CONTENT_IMAGE_AREA;
    }

    private Optional<URI> resolveImageUri(URI pageUri, String source) {
        String trimmedSource = source == null ? "" : source.trim();
        if (trimmedSource.isBlank() || trimmedSource.toLowerCase(Locale.ROOT).startsWith("data:")) {
            return Optional.empty();
        }
        try {
            URI resolved = pageUri.resolve(trimmedSource);
            String scheme = resolved.getScheme();
            if (scheme == null || resolved.getHost() == null || resolved.getUserInfo() != null
                    || resolved.getPort() != -1) {
                return Optional.empty();
            }
            String normalizedScheme = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(normalizedScheme) && !"https".equals(normalizedScheme)) {
                return Optional.empty();
            }
            return Optional.of(resolved);
        } catch (IllegalArgumentException exception) {
            return Optional.empty();
        }
    }

    private long imageScore(Element image, int pageIndex) {
        long area = positiveDimension(image, "width") * positiveDimension(image, "height");
        return area + (long) pageIndex * MAX_IMAGE_BODY_LENGTH;
    }

    private long positiveDimension(Element image, String attribute) {
        String value = image.attr(attribute).replaceAll("[^0-9]", "");
        if (value.isBlank()) {
            return 1;
        }
        try {
            return Math.min(100_000, Math.max(1, Long.parseLong(value)));
        } catch (NumberFormatException exception) {
            return 1;
        }
    }

    private Optional<DownloadedImage> downloadImage(URI imageUri, String sourceSite) throws IOException, InterruptedException {
        if (!isTrustedImageUri(imageUri, sourceSite)) {
            return Optional.empty();
        }

        URI currentUri = imageUri;
        HttpResponse<InputStream> response = null;
        for (int redirectCount = 0; redirectCount <= MAX_IMAGE_REDIRECTS; redirectCount++) {
            if (!isTrustedImageUri(currentUri, sourceSite)) {
                return Optional.empty();
            }
            response = httpClient.send(buildImageRequest(currentUri), HttpResponse.BodyHandlers.ofInputStream());
            if (!isRedirect(response.statusCode())) {
                break;
            }

            Optional<String> location = response.headers().firstValue("Location");
            closeQuietly(response.body());
            if (redirectCount == MAX_IMAGE_REDIRECTS || location.isEmpty()) {
                return Optional.empty();
            }
            Optional<URI> redirectedUri = resolveImageUri(currentUri, location.get());
            if (redirectedUri.isEmpty() || !isTrustedImageUri(redirectedUri.get(), sourceSite)) {
                return Optional.empty();
            }
            currentUri = redirectedUri.get();
            response = null;
        }

        if (response == null) {
            return Optional.empty();
        }
        URI finalUri = response.uri() == null ? currentUri : response.uri();
        if (response.statusCode() < 200 || response.statusCode() >= 300 || !isTrustedImageUri(finalUri, sourceSite)) {
            closeQuietly(response.body());
            return Optional.empty();
        }

        String mimeType = response.headers().firstValue("Content-Type")
                .map(value -> value.split(";", 2)[0].trim().toLowerCase(Locale.ROOT))
                .orElse("");
        if (!mimeType.startsWith("image/")) {
            closeQuietly(response.body());
            return Optional.empty();
        }

        Optional<String> contentLength = response.headers().firstValue("Content-Length");
        if (contentLength.isPresent() && exceedsImageLimit(contentLength.get())) {
            closeQuietly(response.body());
            return Optional.empty();
        }

        try (InputStream body = response.body()) {
            if (body == null) {
                return Optional.empty();
            }
            byte[] bytes = body.readNBytes(MAX_IMAGE_BODY_LENGTH + 1);
            if (bytes.length == 0 || bytes.length > MAX_IMAGE_BODY_LENGTH) {
                return Optional.empty();
            }
            return Optional.of(new DownloadedImage(bytes, mimeType));
        }
    }

    private HttpRequest buildImageRequest(URI imageUri) {
        return HttpRequest.newBuilder()
                .uri(imageUri)
                .timeout(Duration.ofSeconds(15))
                .header("User-Agent", "Mozilla/5.0 (compatible; JDSnack/1.0)")
                .header("Accept", "image/*")
                .GET()
                .build();
    }

    private boolean isRedirect(int statusCode) {
        return statusCode >= 300 && statusCode < 400;
    }

    private boolean exceedsImageLimit(String contentLength) {
        try {
            return Long.parseLong(contentLength) > MAX_IMAGE_BODY_LENGTH;
        } catch (NumberFormatException exception) {
            return true;
        }
    }

    private void closeQuietly(InputStream inputStream) {
        if (inputStream == null) {
            return;
        }
        try {
            inputStream.close();
        } catch (IOException ignored) {
            // A rejected response is already being discarded.
        }
    }

    private boolean isTrustedImageUri(URI uri, String sourceSite) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null || uri.getUserInfo() != null || uri.getPort() != -1) {
            return false;
        }
        String normalizedScheme = scheme.toLowerCase(Locale.ROOT);
        return ("http".equals(normalizedScheme) || "https".equals(normalizedScheme))
                && !isUnsafeHost(host)
                && isTrustedImageHost(uri, sourceSite);
    }

    private boolean isTrustedImageHost(URI uri, String sourceSite) {
        String host = uri.getHost();
        String normalizedHost = host.toLowerCase(Locale.ROOT);
        if ("saramin".equals(sourceSite)) {
            return normalizedHost.equals("saramin.co.kr")
                    || normalizedHost.endsWith(".saramin.co.kr")
                    || normalizedHost.equals("saraminimage.co.kr")
                    || normalizedHost.endsWith(".saraminimage.co.kr");
        }
        if ("jobkorea".equals(sourceSite)) {
            return normalizedHost.equals("jobkorea.co.kr")
                    || normalizedHost.endsWith(".jobkorea.co.kr");
        }
        if ("wanted".equals(sourceSite)) {
            if (normalizedHost.equals("static.wanted.co.kr")) {
                return uri.getPath() != null && uri.getPath().startsWith("/images/");
            }
            if (normalizedHost.equals("image.wanted.co.kr") && "/optimize".equals(uri.getPath())) {
                String source = queryParameter(uri, "src");
                if (source.isBlank()) {
                    return false;
                }
                try {
                    URI original = URI.create(source);
                    return "https".equalsIgnoreCase(original.getScheme())
                            && "static.wanted.co.kr".equalsIgnoreCase(original.getHost())
                            && original.getUserInfo() == null
                            && original.getPort() == -1
                            && original.getPath() != null && original.getPath().startsWith("/images/");
                } catch (IllegalArgumentException exception) {
                    return false;
                }
            }
            return false;
        }
        return false;
    }

    private List<String> imageContainerSelectors(String sourceSite, URI pageUri) {
        if ("jobkorea".equals(sourceSite) && pageUri != null
                && JOBKOREA_DETAIL_PATH.equalsIgnoreCase(pageUri.getPath())) {
            // The GI_Read_Comt_Ifrm document contains only the posting body.
            return List.of("body");
        }
        return imageContainerSelectors(sourceSite);
    }

    private List<String> imageContainerSelectors(String sourceSite) {
        if ("saramin".equals(sourceSite)) {
            return SARAMIN_IMAGE_CONTAINER_SELECTORS;
        }
        if ("jobkorea".equals(sourceSite)) {
            return JOBKOREA_IMAGE_CONTAINER_SELECTORS;
        }
        if ("wanted".equals(sourceSite)) {
            return WANTED_IMAGE_CONTAINER_SELECTORS;
        }
        return List.of();
    }

    private String queryParameter(URI uri, String name) {
        if (uri.getRawQuery() == null) {
            return "";
        }
        for (String pair : uri.getRawQuery().split("&")) {
            int separator = pair.indexOf('=');
            if (separator > 0 && pair.substring(0, separator).equals(name)) {
                try {
                    return java.net.URLDecoder.decode(pair.substring(separator + 1), java.nio.charset.StandardCharsets.UTF_8);
                } catch (IllegalArgumentException exception) {
                    return "";
                }
            }
        }
        return "";
    }

    private boolean isUnsafeHost(String host) {
        String normalizedHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(normalizedHost) || normalizedHost.endsWith(".localhost")) {
            return true;
        }
        if (normalizedHost.matches("\\d+\\.\\d+\\.\\d+\\.\\d+")) {
            String[] parts = normalizedHost.split("\\.");
            if (parts.length != 4) {
                return true;
            }
            int[] octets = new int[4];
            for (int index = 0; index < 4; index++) {
                int value = Integer.parseInt(parts[index]);
                if (value < 0 || value > 255) {
                    return true;
                }
                octets[index] = value;
            }
            return octets[0] == 127 || octets[0] == 10
                    || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31)
                    || (octets[0] == 192 && octets[1] == 168)
                    || (octets[0] == 169 && octets[1] == 254) || octets[0] == 0;
        }
        if (normalizedHost.startsWith("[") && normalizedHost.endsWith("]")) {
            String ipv6 = normalizedHost.substring(1, normalizedHost.length() - 1);
            return ipv6.equals("::1") || ipv6.startsWith("fc") || ipv6.startsWith("fd") || ipv6.startsWith("fe80");
        }
        return false;
    }

    private String extractPageTitle(Document document) {
        String title = normalize(document.title());
        if (!title.isBlank()) {
            return title;
        }
        Element heading = document.selectFirst("h1");
        return heading == null || normalize(heading.text()).isBlank() ? "채용공고" : normalize(heading.text());
    }

    private String normalize(String value) {
        return value == null ? "" : value.replaceAll("\\s+", " ").trim();
    }

    private record ImageCandidate(URI uri, String title, long score, int pageIndex, boolean decorative) {
    }

    private record DownloadedImage(byte[] bytes, String mimeType) {
    }
}
