package com.jdsnack.match;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.jdsnack.aicost.GeminiCallLogFixture;
import com.jdsnack.analysis.AnalysisExecutionVersion;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.GeminiApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.SoftAssertions.assertSoftly;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class GeminiMatchPreviewProviderTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final GeminiMatchPreviewProvider provider =
            new GeminiMatchPreviewProvider(objectMapper, "test-key", "test-model");

    @Test
    void parsesKeywordBreakdownAndRemovesCrossCategoryDuplicates() throws Exception {
        MatchPreviewResponse response = provider.parseResponse(geminiEnvelope("""
                {
                  "matchingScore": 82,
                  "summary": "매칭 요약입니다.",
                  "strengths": ["강점 1"],
                  "gaps": ["보완점 1"],
                  "suggestions": ["제안 1"],
                  "matchedKeywords": ["Spring Boot", "Spring Boot"],
                  "partialKeywords": ["Spring Boot", "CI/CD"],
                  "missingKeywords": ["CI/CD", "Kubernetes"]
                }
                """), "", "");

        assertThat(response.matchedKeywords()).containsExactly("Spring Boot");
        assertThat(response.partialKeywords()).containsExactly("CI/CD");
        assertThat(response.missingKeywords()).containsExactly("Kubernetes");
    }

    @Test
    void missingOrNonArrayKeywordFieldsBecomeEmptyLists() throws Exception {
        MatchPreviewResponse response = provider.parseResponse(geminiEnvelope("""
                {
                  "matchingScore": 82,
                  "summary": "매칭 요약입니다.",
                  "strengths": ["강점 1"],
                  "gaps": ["보완점 1"],
                  "suggestions": ["제안 1"],
                  "partialKeywords": "not-an-array"
                }
                """), "", "");

        assertThat(response.matchedKeywords()).isEmpty();
        assertThat(response.partialKeywords()).isEmpty();
        assertThat(response.missingKeywords()).isEmpty();
        assertThat(response.responsibilities()).isEmpty();
        assertThat(response.preferred()).isEmpty();
        assertThat(response.headline()).isEqualTo("공고에서 확인할 수 있는 주요업무가 없어요.");
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void validatesQuotesAndCountsOnlyGroundedDoneVerdicts(boolean thirdDoneIsGrounded) throws Exception {
        String longQuote = "가".repeat(201);
        String resume = "API를  개발했습니다.\n배포를\n자동화했습니다.\n로그를 개선했습니다.\n운영도 했습니다.\n" + longQuote;
        String jd = "주요업무\n- API 개발\n- 배포 자동화\n- 로그 개선\n- 장애 대응\n- 운영\n- 모니터링";
        String payload = """
                {"matchingScore":82,"summary":"합격 가능성은 90%%입니다.",
                 "strengths":["응답 시간이 40%% 줄었습니다."],"gaps":["서류 통과 확률 80%%"],"suggestions":["c"],
                 "headline":"합격 가능성 99%%",
                 "responsibilities":[
                   {"item":"배포 자동화","verdict":"DONE","evidence":["배포를 자동화했습니다."]},
                   {"item":"API  개발","verdict":"DONE","evidence":["창작 인용","API를 개발했습니다.",
                     "API를  개발했습니다.","로그를 개선했습니다.","운영도 했습니다."],"advice":"성과를 \\n 적어 보세요."},
                   {"item":"로그 개선","verdict":"DONE","evidence":["%s"]},
                   {"item":"장애 대응","verdict":"SIMILAR","evidence":["%s"],"advice":5},
                   {"item":"운영","verdict":"SIMILAR","evidence":["운영도 했습니다."],"advice":"합격할 확률은 60%%입니다."},
                   {"item":"모니터링","verdict":"GOOD","evidence":{"text":"운영도 했습니다."}},
                   {"item":"공고에 없는 항목","verdict":"DONE","evidence":["운영도 했습니다."]},null],
                 "preferred":5}
                """.formatted(thirdDoneIsGrounded ? "로그를 개선했습니다." : "창작 인용", longQuote);

        var result = provider.parseResponse(geminiEnvelope(payload), jd, resume);

        assertThat(result.headline()).isEqualTo("주요업무 6개 중 " + (thirdDoneIsGrounded ? 3 : 2) + "개는 해 본 일이에요");
        assertThat(result.matchingScore()).isEqualTo(82);
        assertThat(result.summary()).doesNotContain("%");
        assertThat(result.gaps()).singleElement().asString().doesNotContain("%");
        assertThat(result.strengths()).containsExactly("응답 시간이 40% 줄었습니다.");
        assertThat(result.preferred()).isEmpty();
        assertThat(result.responsibilities()).extracting(MatchAssessments.Responsibility::item)
                .containsExactly("API 개발", "배포 자동화", "로그 개선", "장애 대응", "운영", "모니터링");
        assertThat(result.responsibilities()).extracting(item -> item.verdict().name())
                .containsExactly("DONE", "DONE", thirdDoneIsGrounded ? "DONE" : "NO_EVIDENCE", "NO_EVIDENCE", "SIMILAR", "NO_EVIDENCE");
        assertThat(result.responsibilities().get(0).evidence()).containsExactly("API를  개발했습니다.", "로그를 개선했습니다.");
        assertThat(result.responsibilities().get(1).evidence()).containsExactly("배포를\n자동화했습니다.");
        assertThat(result.responsibilities().get(3).evidence()).isEmpty();
        assertThat(result.responsibilities().get(0).advice()).isEqualTo("성과를 적어 보세요.");
        assertThat(result.responsibilities().get(4).advice()).doesNotContain("%");
        assertThat(result.responsibilities()).allSatisfy(item -> assertThat(item.advice()).isNotBlank());
    }

    // TC-07: 채용 예측이 들어간 생성 문구만 제거하고 성과 수치와 점수는 유지한다.
    @ParameterizedTest
    @ValueSource(strings = {
            "채용될 확률은 80%", "채용될 가능성 80％", "채용되는 확률은 80퍼센트", "합격하는 확률은 80%",
            "서류 통과율은 60%로 예상됩니다.",
            "이번 지원의 합격률은 80%입니다.", "이 경험을 강조하면 서류 합격률을 25% 높일 수 있습니다.",
            "프로젝트로 서류 합격률을 25% 높였습니다. 이번 지원의 합격률은 80%입니다.",
            "프로젝트로 서류 합격률을 25% 높였습니다. 채용될 확률은 80%입니다."
    })
    void filtersHiringForecastsFromGeneratedNarrative(String forecast) throws Exception {
        String payload = """
                {"matchingScore":82,"summary":"%1$s",
                 "strengths":["%1$s","채용 절차 처리 시간이 40%% 줄었습니다."],"gaps":["b"],"suggestions":["c"],
                 "matchedKeywords":["%1$s","API"],
                 "responsibilities":[{"item":"API 개발","verdict":"DONE","evidence":["API를 개발했습니다."],"advice":"%1$s"}]}
                """.formatted(forecast);

        var result = provider.parseResponse(geminiEnvelope(payload), "주요업무\n- API 개발", "API를 개발했습니다.");

        assertSoftly(softly -> {
            softly.assertThat(result.summary()).isEqualTo("주요업무와 우대사항의 항목별 판정을 확인해 보세요.");
            softly.assertThat(result.responsibilities()).singleElement().satisfies(item ->
                    softly.assertThat(item.advice()).isEqualTo("해당 경험에서 맡은 역할과 성과를 함께 적어 보세요."));
            softly.assertThat(result.strengths()).containsExactly("채용 절차 처리 시간이 40% 줄었습니다.");
            softly.assertThat(result.matchedKeywords()).containsExactly("API");
            softly.assertThat(result.matchingScore()).isEqualTo(82);
            softly.assertThat(result.headline()).isEqualTo("주요업무 1개 중 1개는 해 본 일이에요");
        });
    }

    // TC-07: 이력서에 적힌 프로젝트의 측정 실적을 생성 문구에서도 보존한다.
    @ParameterizedTest
    @ValueSource(strings = {
            "프로젝트로 서류 합격률을 25% 높였습니다.",
            "서류 합격률을 25% 향상시켰습니다.",
            "채용 전환율 30% 개선",
            "프로젝트로 서류 합격률을 25.5%p 개선했습니다.",
            "프로젝트에서 서류 합격률을 25% 높였고 다음 분기 서비스 개선을 예상합니다.",
            "실험 결과 채용률이 25% 증가했습니다.",
            "지난 분기 서류 합격률은 25%였습니다."
    })
    void preservesMeasuredHiringRatesInGeneratedNarrative(String achievement) throws Exception {
        String payload = """
                {"matchingScore":82,"summary":"%1$s",
                 "strengths":["%1$s"],"gaps":["b"],"suggestions":["c"],
                 "responsibilities":[{"item":"데이터 분석","verdict":"DONE","evidence":["%1$s"],"advice":"%1$s"}]}
                """.formatted(achievement);

        var result = provider.parseResponse(geminiEnvelope(payload), "주요업무\n- 데이터 분석", achievement);

        assertSoftly(softly -> {
            softly.assertThat(result.summary()).isEqualTo(achievement);
            softly.assertThat(result.strengths()).containsExactly(achievement);
            softly.assertThat(result.responsibilities()).singleElement().satisfies(item -> {
                softly.assertThat(item.evidence()).containsExactly(achievement);
                softly.assertThat(item.advice()).isEqualTo(achievement);
            });
        });
    }

    @Test
    void validatesPreferredVerdictsForAiSectionItems() throws Exception {
        String jd = "테스트 자동화, 배포 경험, Kafka 경험, 문서화, 팀 협업 및 클라우드 경험을 우대합니다.";
        String resume = "테스트를 자동화했습니다. 배포 파이프라인을 개선했습니다.";
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "jdSections":{"preferred":["테스트 자동화","배포 경험","Kafka 경험","문서화","팀 협업","클라우드 경험"]},
                 "preferred":[
                   {"item":"테스트 자동화","verdict":"MET","evidence":["테스트를 자동화했습니다."]},
                   {"item":"배포 경험","verdict":"PARTIAL","evidence":["배포 파이프라인을 개선했습니다."]},
                   {"item":"Kafka 경험","verdict":"NOT_MET","evidence":[]},
                   {"item":"문서화","verdict":"MET","evidence":["가짜 문서화 인용"]},
                   {"item":"팀 협업","verdict":"PARTIAL","evidence":[null,12,""]}]}
                """;

        var result = provider.parseResponse(geminiEnvelope(payload), jd, resume);

        assertThat(result.preferred()).extracting(MatchAssessments.Preferred::item).containsExactlyElementsOf(result.jdSections().preferred());
        assertThat(result.preferred()).extracting(item -> item.verdict().name())
                .containsExactly("MET", "PARTIAL", "NOT_MET", "NOT_MET", "NOT_MET", "NOT_MET");
        assertThat(result.preferred().get(0).evidence()).containsExactly("테스트를 자동화했습니다.");
        assertThat(result.preferred().get(1).evidence()).containsExactly("배포 파이프라인을 개선했습니다.");
        assertThat(result.preferred().subList(2, 6)).allSatisfy(item -> assertThat(item.evidence()).isEmpty());
    }

    // TC-05, TC-06: 원문과 일치해도 판정 값이 잘못됐거나 누락되면 인용을 반환하지 않는다.
    @ParameterizedTest
    @ValueSource(strings = {"\"verdict\":\"GOOD\",", "\"verdict\":42,", ""})
    void discardsGroundedQuotesWhenVerdictsAreInvalidOrMissing(String verdictField) throws Exception {
        String jd = "주요업무\n- API 개발\n우대사항\n- 테스트 자동화";
        String resume = "API를 개발했습니다. 테스트를 자동화했습니다.";
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "responsibilities":[{"item":"API 개발",%s"evidence":["API를 개발했습니다."]}],
                 "preferred":[{"item":"테스트 자동화",%s"evidence":["테스트를 자동화했습니다."]}]}
                """.formatted(verdictField, verdictField);

        var result = provider.parseResponse(geminiEnvelope(payload), jd, resume);

        assertSoftly(softly -> {
            softly.assertThat(result.responsibilities()).singleElement().satisfies(item -> {
                softly.assertThat(item.verdict()).isEqualTo(MatchAssessments.ResponsibilityVerdict.NO_EVIDENCE);
                softly.assertThat(item.evidence()).as("주요업무 인용").isEmpty();
                softly.assertThat(item.advice()).isNotBlank();
            });
            softly.assertThat(result.preferred()).singleElement().satisfies(item -> {
                softly.assertThat(item.verdict()).isEqualTo(MatchAssessments.PreferredVerdict.NOT_MET);
                softly.assertThat(item.evidence()).as("우대사항 인용").isEmpty();
            });
        });
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void fillsOnlyMissingSectionsFromOneGeminiResponse(boolean hasHeading) throws Exception {
        String jd = "API 설계 및 서비스 운영. 이 포지션은 테스트 자동화 경험을 우대하고 서울에서 일합니다. 경력은 5년  이상입니다."
                + (hasHeading ? "\n주요업무\n- API 설계" : "");
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "jdSections":{"responsibilities":["API 설계 및 서비스 운영"],
                   "requirements":42,"preferred":["테스트 자동화 경험",false,"공고에 없는 항목"],
                   "basics":{"location":"서울","employmentType":"정규직","deadline":123,
                             "experience":{"text":"5년 이상","minYears":1}}}}
                """;
        HttpClient httpClient = mock(HttpClient.class);
        when(httpClient.send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class)))
                .thenReturn(GeminiCallLogFixture.response(200, geminiEnvelope(payload)));
        var provider = new GeminiMatchPreviewProvider(objectMapper, httpClient, "test-key", "model", Duration.ofSeconds(30));

        JdSections sections = provider.preview(new MatchPreviewRequest(
                new MatchPreviewRequest.ResumeSource("TEXT", "이력서에만 있는 정규직 경험"), jd, null)).jdSections();

        assertThat(sections.source()).isEqualTo(hasHeading ? JdSections.Source.MIXED : JdSections.Source.AI);
        assertThat(sections.responsibilities()).containsExactly(hasHeading ? "API 설계" : "API 설계 및 서비스 운영");
        assertThat(sections.preferred()).containsExactly("테스트 자동화 경험");
        assertThat(sections.requirements()).isEmpty();
        assertThat(sections.techStack()).isEmpty();
        assertThat(sections.basics()).isEqualTo(new JdSections.Basics(
                null, new JdSections.Experience("5년 이상", 5, null), "서울", null));
        verify(httpClient).send(any(HttpRequest.class), any(HttpResponse.BodyHandler.class));
    }

    @Test // AC-08 / TC-11
    void reportsTheResolvedModelAndMatchPromptVersion() {
        assertThat(provider.executionVersion())
                .isEqualTo(new AnalysisExecutionVersion("test-model", "match-v3"));
        assertThat(provider.connectTimeout()).isEqualTo(Duration.ofSeconds(10));
        assertThat(provider.requestTimeout()).isEqualTo(Duration.ofSeconds(90));
        GeminiMatchPreviewProvider configuredProvider = new GeminiMatchPreviewProvider(objectMapper, "test-key", "test-model", 3, 7);
        assertThat(configuredProvider.connectTimeout()).isEqualTo(Duration.ofSeconds(3));
        assertThat(configuredProvider.requestTimeout()).isEqualTo(Duration.ofSeconds(7));
        assertThat(configuredProvider.thinkingLevel()).isNull();
    }

    @Test // 이슈 #566: 기능별 thinkingLevel은 설정에서만 정하고 Gemini 3·4 모델에만 보낸다.
    void sendsTheConfiguredThinkingLevelOnlyWhenTheModelSupportsIt() throws Exception {
        var request = new MatchPreviewRequest(
                new MatchPreviewRequest.ResumeSource("TEXT", "API를 개발했습니다."), "주요업무\n- API 개발", null);

        assertThat(thinkingLevelOf(new GeminiMatchPreviewProvider(objectMapper, "key", "gemini-4-hydrogen"), request))
                .isNull();
        assertThat(thinkingLevelOf(new GeminiMatchPreviewProvider(objectMapper, "key", "gemini-4-hydrogen", 10, 90, "medium"), request))
                .isEqualTo("medium");
        assertThat(thinkingLevelOf(new GeminiMatchPreviewProvider(objectMapper, "key", "gemini-4-hydrogen", 10, 90, "xhigh"), request))
                .isEqualTo("xhigh");
        assertThat(thinkingLevelOf(new GeminiMatchPreviewProvider(objectMapper, "key", "gemini-2.5-flash", 10, 90, "medium"), request))
                .isNull();
        assertThat(thinkingLevelOf(new GeminiMatchPreviewProvider(objectMapper, "key", "gemini-4-hydrogen", 10, 90, ""), request))
                .isNull();
    }

    @Test // 이슈 #566: 제목 규칙이 채운 섹션은 프롬프트의 jdSections 대상에서 뺀다.
    void asksForJdSectionsOnlyWhenHeadingsMissThem() throws Exception {
        String completeJd = """
                백엔드 개발자를 모집합니다.
                주요업무
                - REST API 개발
                자격요건
                - Java 3년 이상
                우대사항
                - Kafka 경험
                기술 스택
                - Java, Spring Boot
                근무 조건
                고용 형태: 정규직
                근무 지역: 서울
                경력 조건: 3년 이상
                지원 마감: 2026-12-31
                """;
        String completePrompt = promptOf(completeJd);

        assertThat(completePrompt).doesNotContain("jdSections");
        assertThat(completePrompt).doesNotContain("\"responsibilities\": [\"JD responsibility\"]");
        assertThat(completePrompt).contains("JD Heading Items:");

        String partialPrompt = promptOf("주요업무\n- REST API 개발\n자격요건\n- Java 3년 이상");

        assertThat(partialPrompt).contains("\"jdSections\"");
        assertThat(partialPrompt).contains("\"preferred\": [\"preferred JD qualification\"]");
        assertThat(partialPrompt).contains("\"techStack\": [\"technology listed in the JD\"]");
        assertThat(partialPrompt).doesNotContain("\"responsibilities\": [\"JD responsibility\"]");
        assertThat(partialPrompt).doesNotContain("\"requirements\": [\"mandatory JD requirement\"]");

        String headinglessPrompt = promptOf("백엔드 개발자를 찾습니다. Java와 Spring Boot로 API를 만들고 Kafka를 다룹니다.");

        assertThat(headinglessPrompt).contains("\"responsibilities\": [\"JD responsibility\"]");
        assertThat(headinglessPrompt).contains("\"basics\": {");
        assertThat(headinglessPrompt).contains("if that heading list is empty");
    }

    private String promptOf(String jd) throws Exception {
        String body = provider.requestBody(new MatchPreviewRequest(
                new MatchPreviewRequest.ResumeSource("TEXT", "API를 개발했습니다."), jd, null));
        return objectMapper.readTree(body).path("contents").path(0).path("parts").path(0).path("text").asText();
    }

    private String thinkingLevelOf(GeminiMatchPreviewProvider target, MatchPreviewRequest request) throws Exception {
        var generationConfig = objectMapper.readTree(target.requestBody(request)).path("generationConfig");
        return generationConfig.isMissingNode() || generationConfig.isNull()
                ? null
                : generationConfig.path("thinkingConfig").path("thinkingLevel").asText();
    }

    @Test // AC-06 / TC-09
    void verifiesMandatoryRequirementsInJdOrder() throws Exception {
        String jd = "자격요건\n- Java\n- 이직 가능\n- 개발 경력\n- 배포 경험\n- 정보처리기사";
        String resume = "Java로\n서비스를 운영했습니다. 현재 이직이 어렵습니다.";
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "requirements":[
                   {"item":"이직 가능","status":"NOT_MET","evidence":["현재 이직이 어렵습니다."]},
                   {"item":"Java","status":"MET","evidence":["Java로 서비스를 운영했습니다.","창작"]},
                   {"item":"개발 경력","status":"MET","evidence":["창작"]},
                   {"item":"배포 경험","status":123,"evidence":["Java로 서비스를 운영했습니다."]},
                   {"item":"정보처리기사","status":"UNKNOWN","evidence":[]},
                   {"item":"공고에 없는 요건","status":"MET","evidence":["Java로 서비스를 운영했습니다."]}]}
                """;

        var result = provider.parseResponse(geminiEnvelope(payload), jd, resume);

        assertThat(result.requirements()).containsExactly(
                new MatchAssessments.Requirement("Java", MatchAssessments.RequirementStatus.MET, List.of("Java로\n서비스를 운영했습니다.")),
                new MatchAssessments.Requirement("이직 가능", MatchAssessments.RequirementStatus.NOT_MET, List.of("현재 이직이 어렵습니다.")),
                new MatchAssessments.Requirement("개발 경력", MatchAssessments.RequirementStatus.UNKNOWN, List.of()),
                new MatchAssessments.Requirement("배포 경험", MatchAssessments.RequirementStatus.UNKNOWN, List.of()),
                new MatchAssessments.Requirement("정보처리기사", MatchAssessments.RequirementStatus.UNKNOWN, List.of()));
    }

    @Test // AC-07 / TC-10
    void classifiesOnlyJdTechnologiesOnceAndRequiresAlternativeNamesInResume() throws Exception {
        String jd = "기술 스택: Java, java, JPA, Kafka, PostgreSQL, Docker, Kubernetes, Go";
        String resume = "Java, MyBatis를 사용했습니다. MariaDB, Docker, JavaScript, Django 경험";
        String payload = """
                {"matchingScore":82,"summary":"요약","strengths":["a"],"gaps":["b"],"suggestions":["c"],
                 "techStack":{"matched":["JPA","Kafka","Java"],"missing":["Java","JPA"],
                   "similar":[{"jd":"Java","resume":"JavaScript"},{"jd":"JPA","resume":"Hibernate"},
                              {"jd":"jpa","resume":"mybatis"},{"jd":"Kafka","resume":"Pulsar"},
                              {"jd":"PostgreSQL","resume":"MariaDB"},{"jd":"PostgreSQL","resume":"MyBatis"},
                              {"jd":"Spring Boot","resume":"Java"}]}}
                """;

        var result = provider.parseResponse(geminiEnvelope(payload), jd, resume);

        assertThat(result.techStack().matched()).containsExactly("Java", "Docker");
        assertThat(result.techStack().similar()).containsExactly(
                new MatchTechStack.Similar("JPA", "MyBatis"), new MatchTechStack.Similar("PostgreSQL", "MariaDB"));
        assertThat(result.techStack().missing()).containsExactly("Kafka", "Kubernetes", "Go");
    }

    @Test
    void mapsInvalidGeminiResponse() throws Exception { assertThatThrownBy(() -> provider.parseResponse(geminiEnvelope(""), "", "")).isInstanceOfSatisfying(GeminiApiException.class, exception -> assertThat(exception.errorCode()).isEqualTo(ErrorCode.GEMINI_API_RESPONSE_INVALID)); }
    @Test void mapsTimeoutToRequestFailure() throws Exception { var client = org.mockito.Mockito.mock(java.net.http.HttpClient.class); org.mockito.Mockito.doThrow(new java.net.http.HttpTimeoutException("timeout")).when(client).send(org.mockito.ArgumentMatchers.any(java.net.http.HttpRequest.class), org.mockito.ArgumentMatchers.any(java.net.http.HttpResponse.BodyHandler.class)); assertThatThrownBy(() -> new GeminiMatchPreviewProvider(objectMapper, client, "test-key", "model", Duration.ofSeconds(30)).preview(new MatchPreviewRequest(new MatchPreviewRequest.ResumeSource("TEXT", "resume"), "jd", null))).isInstanceOfSatisfying(GeminiApiException.class, e -> assertThat(e.errorCode()).isEqualTo(ErrorCode.GEMINI_API_REQUEST_FAILED)); }

    private String geminiEnvelope(String payload) throws Exception {
        ArrayNode parts = objectMapper.createArrayNode()
                .add(objectMapper.createObjectNode().put("text", payload));
        ObjectNode content = objectMapper.createObjectNode().set("parts", parts);
        ArrayNode candidates = objectMapper.createArrayNode()
                .add(objectMapper.createObjectNode().set("content", content));
        return objectMapper.writeValueAsString(
                objectMapper.createObjectNode().set("candidates", candidates)
        );
    }
}
