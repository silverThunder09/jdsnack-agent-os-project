package com.jdsnack.coverletter;

import java.util.List;

public interface CoverLetterProvider {

    /** 문항 순서대로 같은 개수의 선택 결과를 돌려준다. 구절 번호는 1부터 passages.size()까지다. */
    List<CoverLetterSelection> select(List<String> passages, List<CoverLetterQuestion> questions);
}
