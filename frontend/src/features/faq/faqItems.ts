export type FaqGroup = '이용하기' | '결과' | '내 정보'

export interface FaqItem {
  group: FaqGroup
  question: string
  answer: string[]
  /** 첫 화면에서 보이는 순서. 없으면 `/faq`에만 보인다. */
  home?: number
}

export const faqGroups: FaqGroup[] = ['이용하기', '결과', '내 정보']

/** 답은 실제 동작과 처리방침에 맞아야 한다. 하루 횟수는 서버가 준 값만 숫자로 적는다. */
export function faqItems(dailyAnalysisLimit?: number): FaqItem[] {
  const limit = dailyAnalysisLimit ? `하루 ${dailyAnalysisLimit}번까지` : '하루에 정해진 횟수까지'
  return [
    { group: '이용하기', home: 4, question: '어떤 공고를 넣을 수 있나요?', answer: [
      '원티드, 사람인, 잡코리아 링크를 붙여넣으면 본문을 읽어요. 본문이 이미지인 공고는 이미지에서 글자를 읽어요.',
      '링크가 열리지 않으면 공고 본문을 직접 붙여넣어 주세요. 50자부터 10,000자까지 넣을 수 있어요.',
    ] },
    { group: '이용하기', home: 5, question: '이력서는 어떤 파일로 올리나요?', answer: [
      'PDF나 Word(.docx) 파일을 10MB까지 올릴 수 있어요. 한글 파일(.hwp)은 PDF로 저장해서 올려 주세요.',
      '이미지로만 된 PDF와 Word 표 안의 글은 읽지 못해요. 이럴 때는 본문을 붙여넣어 주세요.',
    ] },
    { group: '이용하기', home: 3, question: '돈이 드나요?', answer: [
      `무료예요. 분석은 ${limit} 할 수 있고, 한국 시간으로 자정에 다시 채워져요.`,
      '자기소개서 초안도 이 횟수를 함께 써요. 면접 질문과 답변 피드백은 횟수를 따로 세요.',
      '분석이 실패해도 1번을 쓴 것으로 세요.',
    ] },
    { group: '이용하기', question: '누가 쓸 수 있나요?', answer: [
      '만 18세 이상이고 Google 계정이 있으면 쓸 수 있어요. JDSnack이 쓰는 Google AI의 약관에 나이 제한이 있어요.',
    ] },
    { group: '이용하기', question: '추천받은 공고는 무엇인가요?', answer: [
      '평소에 쓰는 AI 에이전트를 연결 키로 이어 두면, 에이전트가 찾은 공고가 여기에 모여요. 모인 공고는 바로 분석할 수 있어요.',
    ] },
    { group: '결과', home: 2, question: 'AI가 안 한 경험을 지어내기도 하나요?', answer: [
      '그럴 수 있어요. AI가 쓴 문장에는 이력서에 없는 내용이 섞일 수 있으니, 실제로 한 일과 맞는지 확인하고 반영해 주세요.',
      '이력서에서 근거를 찾지 못한 업무는 ‘근거 없음’으로 알려 드려요.',
    ] },
    { group: '결과', question: '결과를 나중에 다시 볼 수 있나요?', answer: [
      '분석 결과는 저장하지 않아서, 새로고침하거나 창을 닫으면 사라져요. 남겨 두려면 결과 화면에서 내보내기나 인쇄를 눌러 주세요.',
    ] },
    { group: '결과', question: '합격할지 알 수 있나요?', answer: [
      '아니요. JDSnack은 공고의 주요업무마다 내 이력서에 근거가 있는지 보여 줘요. 합격이나 불합격을 판단하지 않아요.',
    ] },
    { group: '내 정보', home: 1, question: '이력서가 저장되나요?', answer: [
      '데이터베이스에 저장하지 않아요. 이력서에서 읽은 글은 분석할 때 Google의 AI(Gemini)로 보내요.',
      '고친 문장만 다시 볼 수 있게 서버 메모리에 30분 동안 둬요. 이름, 연락처, 주소는 가리고 올려 주세요.',
    ] },
    { group: '내 정보', question: '내 이력서로 AI를 학습시키나요?', answer: [
      'JDSnack은 이력서로 AI를 학습시키지 않아요. Google도 유료 API로 받은 내용은 제품 개선에 쓰지 않는다고 약관에 적어 두었어요.',
      '다만 Google은 금지된 사용을 찾으려고 받은 내용을 제한된 기간 보관해요.',
    ] },
    { group: '내 정보', question: '탈퇴하려면 어떻게 하나요?', answer: [
      '문의 이메일로 탈퇴를 요청해 주세요. 본인인지 확인한 뒤 계정과 추천받은 공고를 지워요. 이력서 내용이 없는 AI 호출 기록은 만든 날부터 90일까지 남아요.',
    ] },
  ]
}

export function homeFaqItems(dailyAnalysisLimit?: number): FaqItem[] {
  return faqItems(dailyAnalysisLimit).filter(({ home }) => home).sort((a, b) => (a.home ?? 0) - (b.home ?? 0))
}
