package com.jdsnack.jd;

import java.net.URI;

/**
 * A fetched HTML document. {@code detailDocument} marks a document that holds only the posting
 * body (an iframe document or an embedded srcdoc), so its whole body is the image container.
 */
record FetchedHtml(URI uri, String html, boolean detailDocument) {

    FetchedHtml(URI uri, String html) {
        this(uri, html, false);
    }
}
