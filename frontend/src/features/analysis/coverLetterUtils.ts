export const MAX_COVER_LETTER_QUESTIONS = 5
export const MAX_COVER_LETTER_QUESTION_LENGTH = 500
export const MAX_COVER_LETTER_ANSWER_LENGTH = 3000

/** 공백·줄바꿈·이모지를 한 글자로 세는 서버와 같은 기준(유니코드 코드 포인트). */
export function countCharacters(value: string): number {
  return [...value].length
}
