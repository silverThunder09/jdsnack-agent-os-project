package com.jdsnack.coverletter;

import java.util.List;

/**
 * 문항 하나에 대해 provider가 고른 이력서 구절 번호(1부터 시작).
 * outline은 핵심부터 읽는 순서다. 원문은 서버가 번호로 다시 찾는다.
 */
public record CoverLetterSelection(
        List<Integer> experiences,
        List<Integer> outline
) {

    public CoverLetterSelection {
        experiences = experiences == null ? List.of() : List.copyOf(experiences);
        outline = outline == null ? List.of() : List.copyOf(outline);
    }
}
