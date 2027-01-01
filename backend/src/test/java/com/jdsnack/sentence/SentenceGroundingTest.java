package com.jdsnack.sentence;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** #702 AC-01~AC-03 / TC-01~TC-04: 첨삭 문장을 이력서와 대조해 없는 내용을 완성된 문장으로 내보내지 않는다. */
class SentenceGroundingTest {

    private static final String RESUME = """
            Spring Boot API 개발. Java 17, MySQL 인덱스로 조회를 1,200ms에서 200ms로 줄였습니다.
            3개월 동안 장애 30건을 처리했고 성능을 25퍼센트 개선했습니다. EC2 배포, C++ 사용.
            social 서비스의 결함을 수정하고 코드 리뷰에 참여했습니다.
            """;

    @ParameterizedTest
    @ValueSource(strings = {
            "Java 17 기반 SpringBoot API를 EC2에 배포했습니다.",
            "조회를 1200ms에서 200 ms로 줄였습니다.",
            "장애 30건을 처리하고 성능을 25% 개선했습니다.",
            "C++ 코드 리뷰에 참여했습니다."
    })
    void keepsSentencesWhoseNumbersAndTechnologiesAreInTheResume(String improved) {
        SentenceEdit edit = check(improved);
        assertThat(edit.improved()).isEqualTo(improved);
        assertThat(edit.blanks()).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            성능을 40% 개선했습니다.          | 성능을 [실제 숫자]% 개선했습니다.
            성능을 3배 개선했습니다.          | 성능을 [실제 숫자]배 개선했습니다.
            조회를 50 ms로 줄였습니다.        | 조회를 [실제 숫자] ms로 줄였습니다.
            장애 30%를 처리했습니다.          | 장애 [실제 숫자]%를 처리했습니다.
            Apache Kafka로 처리했습니다.      | [실제로 쓴 기술]로 처리했습니다.
            CI/CD로 배포했습니다.             | [실제로 쓴 기술]로 배포했습니다.
            SQL을 개선했습니다.               | [실제로 쓴 기술]을 개선했습니다.
            """)
    void replacesNumbersAndTechnologiesMissingFromTheResume(String improved, String expected) {
        SentenceEdit edit = check(improved);
        assertThat(edit.improved()).isEqualTo(expected);
        assertThat(edit.blanks()).singleElement().satisfies(blank ->
                assertThat(expected.substring(blank.start(), blank.end())).isEqualTo("[" + blank.label() + "]"));
    }

    @Test
    @DisplayName("모델이 비운 자리는 위치와 안내 문구가 있는 빈칸이 되고, 깨진 표시는 보이지 않는다")
    void readsBlanksLeftByTheModel() {
        SentenceEdit edit = check("배포 후 {{ 어떤 오류 }}가 났을 때 {{}}을 고치고 {{ 정리했습니다. {{수치}} {{기간}}");
        assertThat(edit.improved()).isEqualTo("배포 후 [어떤 오류]가 났을 때 [직접 채울 내용]을 고치고  정리했습니다. [수치] [기간]");
        assertThat(edit.blanks()).extracting(SentenceBlank::label)
                .containsExactly("어떤 오류", "직접 채울 내용", "수치", "기간");
        assertThat(edit.blanks()).allSatisfy(blank ->
                assertThat(edit.improved().substring(blank.start(), blank.end())).isEqualTo("[" + blank.label() + "]"));
        assertThat(check("{{" + "가".repeat(40) + "}}").blanks().get(0).label()).hasSize(30);
    }

    @Test
    @DisplayName("비교 테스트에서 나온 지어낸 역할을 이력서에 없는 말로 알린다")
    void reportsKoreanWordsMissingFromTheResume() {
        SentenceEdit edit = check("유관 부서와 소통하며 결함 수정을 이끌고 코드 리뷰를 주도했습니다.");
        assertThat(edit.unverifiedWords()).containsExactly("유관", "부서와", "소통하며", "이끌고", "주도했습니다");
        assertThat(check("조회를 200ms로 줄이고 결함 수정을 통해 성능을 개선했습니다.").unverifiedWords()).isEmpty();
    }

    @Test
    void omitsNewFieldsWhenNothingNeedsAttention() throws Exception {
        String json = new ObjectMapper().writeValueAsString(check("코드 리뷰에 참여했습니다."));
        assertThat(json).isEqualTo(
                "{\"original\":\"원문\",\"improved\":\"코드 리뷰에 참여했습니다.\",\"reason\":\"이유\"}");
    }

    private static SentenceEdit check(String improved) {
        return new SentenceGrounding(RESUME).check(new SentenceEdit("원문", improved, "이유"));
    }
}
