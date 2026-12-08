package com.jdsnack.coverletter;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
public class StubCoverLetterProvider implements CoverLetterProvider {

    @Override
    public List<CoverLetterSelection> select(List<String> passages, List<CoverLetterQuestion> questions) {
        throw new ApiException(ErrorCode.COVER_LETTER_NOT_ENABLED);
    }
}
