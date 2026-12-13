'use strict';

const studentNames = [
  '김하늘', '이도윤', '박서아', '최민준', '정유나', '강지호', '윤서연', '한지우',
  '오지민', '임시온', '장예린', '신우진', '조하은', '서준호', '권민서', '황도현',
  '안유진', '송지안', '전하람', '문예준', '백수아', '유현우', '노채원', '배준서',
];

const sampleAssessments = [
  {
    id: 'demo1', subject: '수학', subjectShort: '수', kind: 'math', unit: '분수의 덧셈과 뺄셈',
    title: '분수의 덧셈과 뺄셈', grade: '5학년',
    standard: '[6수01-08] 분모가 다른 분수의 덧셈과 뺄셈의 계산 원리를 탐구하고 그 계산을 할 수 있다.',
    date: '예시 평가', status: 'live', submitted: 0, total: 24, isSample: true,
    questions: [
      { type: '객관식', text: '1/2 + 1/3의 값은 얼마인가요?', options: ['5/6', '2/5', '1/5', '5/5'], answer: '5/6', exampleAnswer: '5/6', rubric: '보기 중 정답을 하나 선택함', score: 30 },
      { type: '단답형', text: '3/4 - 1/6을 계산한 값을 기약분수로 쓰세요.', answer: '7/12', exampleAnswer: '7/12', acceptedAnswers: ['7⁄12'], rubric: '기약분수 7/12를 정확히 씀', partialCredit: [{ label: '분자를 바르게 계산함', keywords: ['7'], points: 15 }, { label: '분모를 바르게 통분함', keywords: ['12'], points: 15 }], score: 30 },
      { type: '서술형', text: '1/2 + 1/3을 계산할 때 분모를 통분하는 까닭과 계산 과정을 설명해 보세요.', answer: '분모가 다른 분수는 바로 더할 수 없어 분모를 6으로 통분합니다. 3/6+2/6=5/6입니다.', exampleAnswer: '분모가 다른 분수는 바로 더할 수 없어 분모를 6으로 통분합니다. 3/6+2/6=5/6입니다.', keywords: ['분모', '통분', '3/6', '2/6', '5/6'], rubric: '통분하는 까닭과 계산 과정(3/6+2/6=5/6)을 설명함', partialCredit: [{ label: '분모가 달라 통분해야 함을 설명함', keywords: ['분모', '통분'], points: 12 }, { label: '통분한 뒤 분자끼리 더함', keywords: ['3/6', '2/6'], points: 14 }, { label: '계산 결과 5/6을 씀', keywords: ['5/6'], points: 14 }], score: 40 },
    ],
  },
  {
    id: 'demo2', subject: '국어', subjectShort: '국', kind: 'kor',
    title: '질문하며 적극적으로 듣고 말하기', grade: '5학년',
    standard: '[6국01-03] 주제와 관련하여 궁금한 내용을 질문하며 적극적으로 듣고 말한다.',
    date: '예시 평가', status: 'live', submitted: 0, total: 24, isSample: true,
    questions: [
      { type: '객관식', text: '모둠에서 ‘우리 학교에 더 필요한 쉼터’를 이야기하고 있어요. 주제와 관련해 알맞은 질문은 무엇인가요?', options: ['쉼터를 주로 언제 이용하면 좋을까요?', '오늘 점심 메뉴는 무엇이었나요?', '집에 어떤 색 연필이 있나요?', '주말에 본 영화는 재미있었나요?'], answer: '쉼터를 주로 언제 이용하면 좋을까요?', exampleAnswer: '쉼터를 주로 언제 이용하면 좋을까요?', rubric: '주제와 관련된 질문을 고름', score: 30 },
      { type: '단답형', text: '친구의 의견을 더 듣기 위해 주제와 관련한 질문을 한 문장으로 써 보세요.', answer: '친구들은 어떤 쉼터에서 쉬고 싶나요?', exampleAnswer: '친구들은 어떤 쉼터에서 쉬고 싶나요?', keywords: ['쉼터', '질문'], acceptedAnswers: [], rubric: '쉼터 주제와 관련된 궁금한 점을 질문함', partialCredit: [{ label: '질문이 쉼터 주제와 관련됨', keywords: ['쉼터'], points: 15 }, { label: '질문 형식으로 친구 의견을 물음', keywords: ['어떤','무엇','어디','언제','왜','생각','질문','싶'], points: 15 }], score: 30 },
      { type: '서술형', text: '‘우리 학교에 더 필요한 쉼터’를 주제로 친구에게 질문을 한 가지 쓰고, 그 질문을 한 까닭을 설명해 보세요.', answer: '어떤 쉼터가 필요한지 질문하고, 친구들의 의견을 모아 학교에 필요한 공간을 정하기 위해서라고 설명합니다.', exampleAnswer: '어떤 쉼터가 필요한지 질문하고, 친구들의 의견을 모아 학교에 필요한 공간을 정하기 위해서라고 설명합니다.', keywords: ['쉼터','질문','의견','필요','친구'], rubric: '주제에 맞는 구체적 질문과 질문한 까닭을 모두 제시함', partialCredit: [{ label: '쉼터 주제에 맞는 질문을 씀', keywords: ['쉼터','질문'], points: 20 }, { label: '질문한 까닭을 설명함', keywords: ['의견','친구','알아','모으','필요'], points: 20 }], score: 40 },
    ],
  },
  {
    id: 'demo3', subject: '과학', subjectShort: '과', kind: 'sci', title: '빛의 성질 알아보기',
    grade: '5학년', standard: '[6과02-02] 빛이 나아가는 현상을 관찰하여 빛이 직진, 반사, 굴절하는 성질이 있음을 말할 수 있다.',
    date: '6월 20일', status: 'draft', submitted: 0, total: 24,
    questions: [
      { type: '객관식', text: '거울에 비친 빛이 되돌아오는 현상은 무엇인가요?', options: ['빛의 반사', '빛의 굴절', '빛의 흡수', '빛의 분산'], answer: '빛의 반사', exampleAnswer: '빛의 반사', rubric: '보기 중 빛의 반사를 고름', score: 30 },
      { type: '단답형', text: '빛이 물속으로 들어갈 때 진행 방향이 꺾이는 현상을 무엇이라고 하나요?', answer: '굴절', exampleAnswer: '굴절', acceptedAnswers: ['빛의 굴절'], rubric: '빛의 굴절이라고 씀', partialCredit: [{ label: '빛과 관련된 현상을 씀', keywords: ['빛'], points: 10 }, { label: '굴절 현상이라고 씀', keywords: ['굴절','꺾'], points: 20 }], score: 30 },
      { type: '서술형', text: '생활 속에서 빛의 직진, 반사, 굴절 중 하나를 볼 수 있는 예와 그 까닭을 설명해 보세요.', answer: '거울에 얼굴이 비치는 것은 빛이 거울에서 반사되기 때문입니다.', exampleAnswer: '거울에 얼굴이 비치는 것은 빛이 거울에서 반사되기 때문입니다.', keywords: ['거울', '빛', '반사'], rubric: '생활 사례와 빛의 성질이 나타나는 까닭을 설명함', partialCredit: [{ label: '생활 속 예를 듦', keywords: ['거울','물','숟가락','렌즈','그림자'], points: 12 }, { label: '빛의 성질을 언급함', keywords: ['빛','반사','굴절','직진'], points: 14 }, { label: '그 까닭이나 진행 변화를 설명함', keywords: ['때문','방향','되돌','꺾','바뀌'], points: 14 }], score: 40 },
    ],
  },
];

module.exports = { studentNames, sampleAssessments };
