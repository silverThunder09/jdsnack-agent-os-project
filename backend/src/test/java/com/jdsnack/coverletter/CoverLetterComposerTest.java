package com.jdsnack.coverletter;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

/** TC-02: 원문 참조 검증, 입력 순서, 길이 경계, 보조 평면 문자와 줄바꿈 계산. */
class CoverLetterComposerTest {

    private static final List<String> PASSAGES = List.of(
            "결제 API 응답 시간을 40% 줄였습니다.",
            "디자이너와 주간 리뷰를 운영했습니다.",
            "테스트 자동화를 도입했습니다."
    );

    @Test
    void splitsResumeIntoLinesAndSentencesWithoutBullets() {
        List<String> passages = CoverLetterComposer.passages("""
                - 결제 API 응답 시간을 40% 줄였습니다. 버전 3.5로 올렸습니다.
                • 협업 리뷰를 운영했습니다!

                Spring Boot 서비스를 설계했습니다
                """);

        assertThat(passages).containsExactly(
                "결제 API 응답 시간을 40% 줄였습니다.",
                "버전 3.5로 올렸습니다.",
                "협업 리뷰를 운영했습니다!",
                "Spring Boot 서비스를 설계했습니다"
        );
    }

    @Test
    void keepsEveryPassageOfALongResume() {
        String resume = java.util.stream.IntStream.rangeClosed(1, 400)
                .mapToObj(index -> "경험 " + index + "번")
                .collect(java.util.stream.Collectors.joining("\n"));

        List<String> passages = CoverLetterComposer.passages(resume);

        assertThat(passages).hasSize(400).endsWith("경험 400번");
    }

    @Test
    void returnsAnswersInQuestionOrderWithOriginalQuotesOnly() {
        var response = CoverLetterComposer.compose(PASSAGES,
                List.of(new CoverLetterQuestion("협업 경험", 200), new CoverLetterQuestion("해외 영업", 200)),
                List.of(new CoverLetterSelection(List.of(2, 3), List.of(3, 2)),
                        new CoverLetterSelection(List.of(), List.of())));

        var first = response.answers().get(0);
        assertThat(first.question()).isEqualTo("협업 경험");
        assertThat(first.status()).isEqualTo(CoverLetterStatus.READY);
        assertThat(first.experiences()).containsExactly(PASSAGES.get(1), PASSAGES.get(2));
        assertThat(first.outline()).containsExactly(PASSAGES.get(2), PASSAGES.get(1));
        assertThat(first.draft()).isEqualTo(PASSAGES.get(2) + " " + PASSAGES.get(1));
        PASSAGES.forEach(passage -> assertThat(first.draft().replace(passage, "")).doesNotContain(passage));

        var second = response.answers().get(1);
        assertThat(second.question()).isEqualTo("해외 영업");
        assertThat(second.status()).isEqualTo(CoverLetterStatus.INSUFFICIENT_EVIDENCE);
        assertThat(second.experiences()).isEmpty();
        assertThat(second.outline()).isEmpty();
        assertThat(second.draft()).isEmpty();
    }

    @Test
    void draftNeverExceedsLimitAndSkipsPassagesThatDoNotFit() {
        int first = CoverLetterComposer.length(PASSAGES.get(0));
        int third = CoverLetterComposer.length(PASSAGES.get(2));
        int exact = third + 1 + first;

        assertThat(CoverLetterComposer.draft(List.of(PASSAGES.get(2), PASSAGES.get(0)), exact))
                .isEqualTo(PASSAGES.get(2) + " " + PASSAGES.get(0));
        assertThat(CoverLetterComposer.draft(List.of(PASSAGES.get(2), PASSAGES.get(0)), exact - 1))
                .isEqualTo(PASSAGES.get(2));
        assertThat(CoverLetterComposer.draft(List.of(PASSAGES.get(0), PASSAGES.get(2)), third))
                .isEqualTo(PASSAGES.get(2));
    }

    @Test
    void limitTooShortKeepsCandidatesAndOutlineButNoDraft() {
        var answer = CoverLetterComposer.compose(PASSAGES,
                List.of(new CoverLetterQuestion("성과", 3)),
                List.of(new CoverLetterSelection(List.of(1), List.of()))).answers().get(0);

        assertThat(answer.status()).isEqualTo(CoverLetterStatus.LIMIT_TOO_SHORT);
        assertThat(answer.experiences()).containsExactly(PASSAGES.get(0));
        assertThat(answer.outline()).containsExactly(PASSAGES.get(0));
        assertThat(answer.draft()).isEmpty();
    }

    @Test
    void countsSupplementaryCharactersAndLineBreaksAsOneCharacter() {
        assertThat(CoverLetterComposer.length("가😀\nA")).isEqualTo(4);
        String emoji = "성과😀😀";
        assertThat(CoverLetterComposer.draft(List.of(emoji), 4)).isEqualTo(emoji);
        assertThat(CoverLetterComposer.draft(List.of(emoji), 3)).isEmpty();
    }

    @Test
    void rejectsOutOfRangePassageNumbersAndMismatchedAnswerCount() {
        for (List<Integer> numbers : List.of(List.of(0), List.of(4), List.of(-1))) {
            var error = catchThrowableOfType(ApiException.class, () -> CoverLetterComposer.compose(PASSAGES,
                    List.of(new CoverLetterQuestion("질문", 100)),
                    List.of(new CoverLetterSelection(numbers, List.of()))));
            assertThat(error.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID);
        }
        var error = catchThrowableOfType(ApiException.class, () -> CoverLetterComposer.compose(PASSAGES,
                List.of(new CoverLetterQuestion("질문", 100), new CoverLetterQuestion("질문2", 100)),
                List.of(new CoverLetterSelection(List.of(1), List.of()))));
        assertThat(error.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID);
    }
}
