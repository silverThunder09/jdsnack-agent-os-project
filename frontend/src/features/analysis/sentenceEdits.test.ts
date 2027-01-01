import { describe, expect, it } from 'vitest'
import type { SentenceEdit } from '../../types/diagnosis'
import { buildResultMarkdown } from './analysisUtils'
import { exportSentences, fillSentence, isSentenceFilled } from './sentenceEdits'

/** 서버와 같은 방식으로 `[안내 문구]`의 위치를 붙인다. */
function edit(improved: string): SentenceEdit {
  const blanks = [...improved.matchAll(/\[([^\]]+)\]/g)].map((match) => (
    { start: match.index, end: match.index + match[0].length, label: match[1] }))
  return { original: '원문', reason: '이유', improved, blanks }
}

describe('문장 빈칸 채우기 (#702 AC-04 / TC-05)', () => {
  it('빈칸이 없으면 문장을 그대로 쓰고, 안 채운 빈칸은 안내 문구로 남긴다', () => {
    expect(fillSentence({ original: '', reason: '', improved: '완성된 문장' })).toBe('완성된 문장')
    expect(isSentenceFilled({ original: '', reason: '', improved: '완성된 문장' })).toBe(true)

    const sentence = edit('[어떤 오류]가 났을 때 [원인]을 고쳤습니다.')
    expect(fillSentence(sentence, ['', ' 빠진 인덱스 '])).toBe('[어떤 오류]가 났을 때 빠진 인덱스를 고쳤습니다.')
    expect(isSentenceFilled(sentence, ['', '빠진 인덱스'])).toBe(false)
    expect(isSentenceFilled(sentence, ['   ', '빠진 인덱스'])).toBe(false)
    expect(isSentenceFilled(sentence, ['시간 초과', '빠진 인덱스'])).toBe(true)
  })

  it.each([
    ['[값]가 났습니다.', '시간 초과', '시간 초과가 났습니다.'],
    ['[값]가 났습니다.', '연결 끊김', '연결 끊김이 났습니다.'],
    ['[값]을 찾았습니다.', '원인', '원인을 찾았습니다.'],
    ['[값]으로 바꿨습니다.', '새 쿼리', '새 쿼리로 바꿨습니다.'],
    ['[값]으로 바꿨습니다.', '메일', '메일로 바꿨습니다.'],
    ['[값]로 바꿨습니다.', '인덱싱', '인덱싱으로 바꿨습니다.'],
    ['[값]가 났습니다.', 'timeout', 'timeout가 났습니다.'],
    ['[값]이었습니다.', '문제', '문제이었습니다.'],
    ['[값]% 줄였습니다.', '40', '40% 줄였습니다.'],
  ])('%s에 %s 넣기', (improved, value, expected) => {
    expect(fillSentence(edit(improved), [value])).toBe(expected)
  })
})

describe('빈칸이 남은 문장 내보내기 (#702)', () => {
  const edits = [edit('로그로 [원인]을 찾았습니다.'), edit('[기술]로 [기능]을 만들었습니다.'), edit('테스트를 자동화했습니다.')]

  it('모두 채운 문장과 빈칸이 없는 문장만 담고, 뺀 개수를 적는다', () => {
    const exported = exportSentences(edits, { 0: ['빠진 인덱스'], 1: ['자바', ' '] })
    expect(exported.edits.map(({ improved }) => improved)).toEqual(['로그로 빠진 인덱스를 찾았습니다.', '테스트를 자동화했습니다.'])
    expect(exported.unfilledCount).toBe(1)
    const markdown = buildResultMarkdown(undefined, exported)
    expect(markdown).toContain('빈칸을 채우지 않은 문장 1개는 뺐습니다.')
    expect(markdown).not.toMatch(/\[기능\]|자바/)
  })

  it('모든 문장에 빈칸이 남으면 첨삭할 문장이 없다고 하지 않는다', () => {
    const markdown = buildResultMarkdown(undefined, exportSentences(edits.slice(0, 2), {}))
    expect(markdown).toContain('빈칸을 채우지 않은 문장 2개는 뺐습니다.')
    expect(markdown).not.toContain('첨삭할 문장이 없습니다.')
  })
})
