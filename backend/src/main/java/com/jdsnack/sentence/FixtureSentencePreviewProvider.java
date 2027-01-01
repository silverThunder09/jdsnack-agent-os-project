package com.jdsnack.sentence;

import org.springframework.stereotype.Component;

import java.util.List;

@Component
public class FixtureSentencePreviewProvider implements SentencePreviewProvider {

    @Override
    public SentencePreviewResponse preview(SentencePreviewRequest request) {
        return new SentencePreviewResponse(List.of(
                new SentenceEdit(
                        "Spring Boot 기반 API를 개발했습니다.",
                        "Spring Boot 기반 REST API를 설계하고 테스트 자동화를 적용해 배포 안정성을 높였습니다.",
                        "JD의 API 설계와 테스트 자동화 요구를 구체적인 행동과 결과로 연결했습니다."
                ),
                new SentenceEdit(
                        "팀원들과 협업했습니다.",
                        "팀원들과 {{함께 정한 내용}}을 문서로 정리해 {{달라진 점}}을 만들었습니다.",
                        "무엇을 함께 했고 무엇이 달라졌는지 드러나지 않아요."
                )
        ));
    }
}
