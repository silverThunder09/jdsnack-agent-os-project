package com.jdsnack.diagnose;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.UnsupportedFileFormatException;
import org.apache.poi.ooxml.POIXMLException;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;

@Service
public class ResumeExtractionService {

    public static final long MAX_FILE_SIZE_BYTES = 10L * 1024 * 1024;

    /**
     * 파일에서 읽은 본문과 쪽수. DOCX는 파일만으로 실제 쪽수를 정확히 알 수 없어 {@code pageCount}가 {@code null}이다.
     */
    public record ExtractedResume(String text, Integer pageCount) {
    }

    public ExtractedResume extract(MultipartFile resumeFile) {
        if (resumeFile == null || resumeFile.getSize() > MAX_FILE_SIZE_BYTES) {
            throw new ApiException(ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        }
        UploadedResumeType uploadedResumeType = UploadedResumeType.fromMultipartFile(resumeFile);

        try {
            return switch (uploadedResumeType) {
                case PDF -> extractPdf(resumeFile);
                case DOCX -> new ExtractedResume(extractDocxText(resumeFile), null);
                case TEXT -> throw new ApiException(ErrorCode.UNSUPPORTED_FILE_TYPE);
            };
        } catch (IOException | UnsupportedFileFormatException | POIXMLException exception) {
            throw new ApiException(ErrorCode.FILE_TEXT_EXTRACTION_FAILED);
        }
    }

    private ExtractedResume extractPdf(MultipartFile resumeFile) throws IOException {
        try (PDDocument document = Loader.loadPDF(resumeFile.getBytes())) {
            return new ExtractedResume(new PDFTextStripper().getText(document), document.getNumberOfPages());
        }
    }

    private String extractDocxText(MultipartFile resumeFile) throws IOException {
        try (XWPFDocument document = new XWPFDocument(resumeFile.getInputStream())) {
            return document.getParagraphs().stream()
                    .map(paragraph -> paragraph.getText())
                    .filter(text -> text != null && !text.isBlank())
                    .reduce((left, right) -> left + "\n" + right)
                    .orElse("");
        }
    }
}
