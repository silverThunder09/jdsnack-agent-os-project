package com.jdsnack.coverletter;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * 외부 호출 없는 테스트용 provider. 문항 단어가 들어 있는 이력서 구절을 최대 세 개 고른다.
 * 겹치는 단어가 없으면 빈 선택을 돌려 근거 부족을 확인할 수 있다.
 */
@Component
public class FixtureCoverLetterProvider implements CoverLetterProvider {

    private static final int MAX_PICKS = 3;

    @Override
    public List<CoverLetterSelection> select(List<String> passages, List<CoverLetterQuestion> questions) {
        return questions.stream().map(question -> selection(passages, question)).toList();
    }

    private CoverLetterSelection selection(List<String> passages, CoverLetterQuestion question) {
        List<String> tokens = tokens(question.text());
        List<int[]> scored = new ArrayList<>();
        for (int index = 0; index < passages.size(); index++) {
            int score = score(passages.get(index).toLowerCase(Locale.ROOT), tokens);
            if (score > 0) {
                scored.add(new int[]{index + 1, score});
            }
        }
        List<Integer> picks = scored.stream()
                .sorted(Comparator.<int[]>comparingInt(item -> item[1]).reversed()
                        .thenComparingInt(item -> item[0]))
                .limit(MAX_PICKS)
                .map(item -> item[0])
                .toList();
        return new CoverLetterSelection(picks, picks);
    }

    private List<String> tokens(String question) {
        List<String> tokens = new ArrayList<>();
        for (String token : question.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
            if (token.codePointCount(0, token.length()) >= 2) {
                tokens.add(token);
            }
        }
        return tokens;
    }

    private int score(String passage, List<String> tokens) {
        int score = 0;
        for (String token : tokens) {
            String stem = token.codePointCount(0, token.length()) >= 3
                    ? token.substring(0, token.offsetByCodePoints(token.length(), -1))
                    : token;
            if (passage.contains(token) || passage.contains(stem)) {
                score++;
            }
        }
        return score;
    }
}
