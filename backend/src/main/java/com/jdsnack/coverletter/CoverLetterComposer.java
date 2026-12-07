package com.jdsnack.coverletter;

import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 이력서를 번호 붙은 구절로 나누고, provider가 고른 번호를 실제 원문으로 바꿔 답변을 만든다.
 * 초안은 원문 구절만 이어 붙이므로 이력서에 없는 경험이나 수치가 들어가지 않는다.
 */
final class CoverLetterComposer {

    static final int MAX_PASSAGES = 300;
    static final int MAX_EXPERIENCES = 5;
    private static final String DRAFT_SEPARATOR = " ";
    private static final Pattern LINE_BREAK = Pattern.compile("\\R");
    private static final Pattern SENTENCE_END = Pattern.compile("(?<=[.!?。])\\s+");
    private static final Pattern BULLET = Pattern.compile("^[-*•·▪●◦]+\\s*");

    private CoverLetterComposer() {
    }

    /** 줄과 문장 끝을 기준으로 이력서 구절을 나눈다. 글머리 기호는 떼어낸다. */
    static List<String> passages(String resumeText) {
        List<String> passages = new ArrayList<>();
        for (String line : LINE_BREAK.split(resumeText == null ? "" : resumeText)) {
            String cleaned = BULLET.matcher(line.strip()).replaceFirst("").strip();
            if (cleaned.isEmpty()) {
                continue;
            }
            for (String sentence : SENTENCE_END.split(cleaned)) {
                String value = sentence.strip();
                if (length(value) >= 2 && passages.size() < MAX_PASSAGES) {
                    passages.add(value);
                }
            }
        }
        return passages;
    }

    /** 유니코드 코드 포인트 기준 글자 수. 공백과 줄바꿈을 포함한다. */
    static int length(String value) {
        return value.codePointCount(0, value.length());
    }

    static CoverLetterResponse compose(
            List<String> passages,
            List<CoverLetterQuestion> questions,
            List<CoverLetterSelection> selections
    ) {
        if (selections == null || selections.size() != questions.size()) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }
        List<CoverLetterResponse.Answer> answers = new ArrayList<>();
        for (int index = 0; index < questions.size(); index++) {
            answers.add(answer(passages, questions.get(index), selections.get(index)));
        }
        return new CoverLetterResponse(answers);
    }

    private static CoverLetterResponse.Answer answer(
            List<String> passages,
            CoverLetterQuestion question,
            CoverLetterSelection selection
    ) {
        if (selection == null) {
            throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }
        List<String> outline = quotes(passages, selection.outline(), Integer.MAX_VALUE);
        List<String> experiences = quotes(passages, selection.experiences(), MAX_EXPERIENCES);
        if (experiences.isEmpty()) {
            experiences = outline.stream().limit(MAX_EXPERIENCES).toList();
        }
        if (outline.isEmpty()) {
            outline = experiences;
        }
        if (experiences.isEmpty()) {
            return new CoverLetterResponse.Answer(
                    question.text(), question.maxLength(), List.of(), List.of(), "", CoverLetterStatus.INSUFFICIENT_EVIDENCE);
        }

        String draft = draft(outline, question.maxLength());
        return new CoverLetterResponse.Answer(
                question.text(),
                question.maxLength(),
                experiences,
                outline,
                draft,
                draft.isEmpty() ? CoverLetterStatus.LIMIT_TOO_SHORT : CoverLetterStatus.READY
        );
    }

    /** 개요 순서대로 제한 안에 들어가는 구절만 고른다. 넘치는 구절은 건너뛴다. */
    static String draft(List<String> outline, int maxLength) {
        StringBuilder draft = new StringBuilder();
        for (String passage : outline) {
            String candidate = draft.isEmpty() ? passage : draft + DRAFT_SEPARATOR + passage;
            if (length(candidate) <= maxLength) {
                draft.setLength(0);
                draft.append(candidate);
            }
        }
        return draft.toString();
    }

    private static List<String> quotes(List<String> passages, List<Integer> numbers, int limit) {
        Set<Integer> unique = new LinkedHashSet<>();
        for (Integer number : numbers) {
            if (number == null || number < 1 || number > passages.size()) {
                throw new GeminiApiException(ErrorCode.GEMINI_API_RESPONSE_INVALID);
            }
            unique.add(number);
        }
        return unique.stream().limit(limit).map(number -> passages.get(number - 1)).toList();
    }
}
