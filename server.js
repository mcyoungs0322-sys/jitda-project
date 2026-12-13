const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, '.data');
const DB_FILE = path.join(DATA_DIR, 'school-data.json');
const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIES = { teacher: 'jaram_teacher_session', student: 'jaram_student_session' };
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_BYTES = 64;
const sessions = new Map();
const loginAttempts = new Map();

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

function passwordRecord(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, PASSWORD_HASH_BYTES).toString('hex');
  return { salt, hash };
}

function createSeedDatabase() {
  const users = {};
  const accounts = [{ username: '서영석', role: 'teacher' }, ...studentNames.map(username => ({ username, role: 'student' }))];
  for (const account of accounts) {
    users[`${account.role}:${account.username}`] = {
      ...account,
      ...passwordRecord('1234'),
      mustChangePassword: true,
      createdAt: new Date().toISOString(),
    };
  }
  return {
    version: 1,
    school: '금병초등학교',
    className: '5학년 1반',
    users,
    assessments: structuredClone(sampleAssessments),
    submissions: [],
  };
}

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
let db;
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch {
  db = createSeedDatabase();
  persist();
}

function persist() {
  const temporary = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, DB_FILE);
}

const rubricStopWords = new Set(['그리고','그래서','하지만','또는','관련','내용','방법','설명','하는','한다','있다','할수','수있다','수있는','자신의','대하여','대한','것을','것은','에서','으로','에게','까지','부터','처럼','보다','위해','위하여','통해','따라','우리','여러','어떤','모든','바르게','알맞은','핵심','성취기준','평가']);
function extractRubricKeywords(text) {
  return [...new Set((String(text || '').match(/[가-힣]{2,}|\d+\/\d+|\d+(?:\.\d+)?/g) || []).filter(word => !rubricStopWords.has(word)))].slice(0, 5);
}
function normalizeAnswer(text) {
  return String(text || '').toLowerCase().replace(/[\s.,!?。！？·'"“”‘’()\[\]{}]/g, '').replace(/정도$/,'');
}
const rubricAliases = [['질문','묻'],['의견','생각'],['까닭','이유','때문'],['사례','예'],['무역','수출','수입']];
function containsRubricTerm(response, term) {
  const normalizedResponse = normalizeAnswer(response), normalizedTerm = normalizeAnswer(term);
  if (normalizedTerm && normalizedResponse.includes(normalizedTerm)) return true;
  const group = rubricAliases.find(aliases => aliases.some(alias => normalizeAnswer(alias) === normalizedTerm));
  return Boolean(group?.some(alias => normalizedResponse.includes(normalizeAnswer(alias))));
}
function shortAcceptedAnswers(question) {
  const values = [question.answer, ...(Array.isArray(question.acceptedAnswers) ? question.acceptedAnswers : [])];
  if (question.answer === '굴절') values.push('빛의 굴절');
  if (question.answer === '7/12') values.push('7⁄12', '칠분의 십이');
  if (question.answer === '2/3') values.push('2⁄3', '이분의 삼');
  if (question.answer === '80점') values.push('80');
  return values.map(normalizeAnswer).filter(Boolean);
}
function distributeRubricPoints(total, count) {
  if (!count) return [];
  const each = Math.floor(total / count), remainder = total - each * count;
  return Array.from({ length: count }, (_, index) => each + (index < remainder ? 1 : 0));
}
function normalizeRubricPointTotal(criteria, target) {
  if (!criteria.length) return criteria;
  const current = criteria.reduce((sum, item) => sum + Math.max(0, Number(item.points) || 0), 0);
  if (current === target) return criteria;
  if (!current) {
    const points = distributeRubricPoints(target, criteria.length);
    return criteria.map((item, index) => ({ ...item, points: points[index] }));
  }
  const scaled = criteria.map(item => {
    const exact = Math.max(0, Number(item.points) || 0) / current * target;
    return { ...item, points: Math.floor(exact), fraction: exact - Math.floor(exact) };
  });
  let remainder = target - scaled.reduce((sum, item) => sum + item.points, 0);
  const order = scaled.map((item, index) => ({ index, fraction: item.fraction })).sort((a, b) => b.fraction - a.fraction);
  for (let index = 0; index < remainder; index += 1) scaled[order[index % order.length].index].points += 1;
  return scaled.map(({ fraction: _fraction, ...item }) => item);
}
function partialCriteria(question, maxScore) {
  if (Array.isArray(question.partialCredit) && question.partialCredit.length) return question.partialCredit.map(item => ({
    label: String(item.label || '부분 기준'),
    keywords: Array.isArray(item.keywords) ? item.keywords.map(String) : [],
    points: Math.max(0, Number(item.points) || 0),
  })).filter(item => item.points > 0);
  const terms = Array.isArray(question.keywords) && question.keywords.length
    ? question.keywords
    : extractRubricKeywords(`${question.rubric || ''} ${question.exampleAnswer || question.answer || ''}`);
  const points = distributeRubricPoints(maxScore, terms.length);
  return terms.map((term, index) => ({ label: term, keywords: [term], points: points[index] }));
}
function matchesAny(response, words) {
  return (words || []).some(word => containsRubricTerm(response, word));
}
function characterSimilarity(first, second) {
  const previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= second.length; column += 1) current[column] = Math.min(current[column - 1] + 1, previous[column] + 1, previous[column - 1] + (first[row - 1] === second[column - 1] ? 0 : 1));
    for (let column = 0; column <= second.length; column += 1) previous[column] = current[column];
  }
  return 1 - previous[second.length] / Math.max(first.length, second.length);
}
function shortAnswerPartialScore(question, answer, maxScore) {
  const criteria = partialCriteria(question, maxScore);
  const matched = criteria.filter(item => matchesAny(answer, item.keywords));
  const keywordScore = matched.reduce((sum, item) => sum + item.points, 0);
  if (keywordScore > 0) return { score: Math.min(maxScore, keywordScore), matched };

  // 숫자·분수처럼 핵심 구성 요소 중 일부만 맞은 경우도 부분 점수를 제안합니다.
  const expectedNumbers = String(question.exampleAnswer || question.answer || '').match(/\d+/g) || [];
  const actualNumbers = String(answer || '').match(/\d+/g) || [];
  if (expectedNumbers.length >= 2 && actualNumbers.length >= 2) {
    const common = expectedNumbers.filter((number, index) => actualNumbers.includes(number) && expectedNumbers.indexOf(number) === index).length;
    if (common) return { score: Math.min(maxScore - 1, Math.round(maxScore * common / expectedNumbers.length)), matched: [{ label: '정답의 숫자 일부가 맞음', points: common }] };
  }
  const expected = normalizeAnswer(question.exampleAnswer || question.answer), actual = normalizeAnswer(answer);
  if (expected.length >= 3 && actual.length >= 3) {
    const similarity = characterSimilarity(expected, actual);
    if (similarity >= 0.58) return { score: Math.max(1, Math.min(maxScore - 1, Math.round(maxScore * similarity * 0.6))), matched: [{ label: '예시 답과 일부 표현이 유사함', points: 0 }] };
  }
  return { score: 0, matched: [] };
}
function gradeAssessmentSubmission(assessment, answers) {
  let total = 0;
  let needsTeacher = false;
  const results = assessment.questions.map((question, index) => {
    const answer = String(answers[index] || '').trim();
    const points = Number(question.score) || 0;
    if (question.type === '객관식') {
      const correct = answer === question.answer;
      const score = correct ? points : 0;
      total += score;
      return { score, maxScore: points, status: correct ? 'correct' : 'incorrect', studentFeedback: correct ? '정답이에요! 핵심 개념을 잘 이해했어요.' : '괜찮아요. 보기를 다시 읽고 어떤 내용이 알맞은지 살펴봐요.' };
    }
    if (question.type === '단답형') {
      const normalized = normalizeAnswer(answer);
      const accepted = shortAcceptedAnswers(question);
      const correct = Boolean(normalized) && accepted.some(value => value === normalized);
      const partial = correct ? { score: points, matched: partialCriteria(question, points) } : shortAnswerPartialScore(question, answer, points);
      const score = partial.score;
      total += score;
      needsTeacher = true;
      const studentFeedback = correct ? '핵심 답을 정확히 찾았어요! 단위나 풀이 표기도 확인해 봐요.' : score ? '답의 일부에서 맞는 내용을 찾았어요. 예시 답과 비교해 빠진 부분을 살펴봐요.' : '좋은 시도예요. 예시 답을 참고해 핵심 낱말이나 계산을 다시 확인해 봐요.';
      return { score, maxScore: points, status: correct ? 'suggested-correct' : 'teacher-check', matchedCriteria: partial.matched.map(item => item.label), studentFeedback, teacherReviewNote: `${partial.matched.length}개 단답 채점 기준이 일치해 ${score}/${points}점으로 제안했습니다. 동등한 표현인지 확인해 주세요.` };
    }
    needsTeacher = true;
    const criteria = partialCriteria(question, points);
    const matched = criteria.filter(item => matchesAny(answer, item.keywords));
    const score = Math.max(0, Math.min(points, matched.reduce((sum, item) => sum + item.points, 0)));
    total += score;
    const studentFeedback = !answer ? '답안이 비어 있어요. 배운 내용을 떠올려 한 문장씩 써 볼까요?' : score >= points * 0.75 ? '핵심 내용을 잘 담았어요! 풀이와 이유를 설명한 점이 좋아요.' : score > 0 ? '중요한 내용을 일부 잘 담았어요. 예시 답을 참고해 빠진 설명을 한 가지 더 보태 봐요.' : '좋은 시도예요. 배운 개념과 문제의 조건을 연결해 다시 설명해 봐요.';
    const teacherReviewNote = !answer ? '서술형 답안이 비어 있어 직접 확인이 필요합니다.' : `${matched.length}/${criteria.length}개 채점 기준(${matched.map(item => item.label).join(', ') || '일치 항목 없음'})을 반영해 ${score}/${points}점으로 제안했습니다. 표현의 의미와 근거를 확인해 주세요.`;
    return { score, maxScore: points, status: 'teacher-check', matchedCriteria: matched.map(item => item.label), studentFeedback, teacherReviewNote };
  });
  const studentFeedback = `답안을 끝까지 작성해 줘서 고마워요. ${results.map((item, index) => `${index + 1}번: ${item.studentFeedback}`).join(' ')}`;
  const teacherReviewNote = `교사용 채점 검토: 자동 점수 제안은 ${total}/100점입니다. 단답형·서술형은 부분 기준을 바탕으로 한 참고 점수이므로, 학생 답의 뜻과 풀이 근거를 확인해 최종 점수와 학생용 피드백을 정해 주세요.`;
  return { automaticScore: total, needsTeacher, gradingDetails: results, automaticFeedback: studentFeedback, teacherReviewNote };
}

function normalizeGeneratedQuestions(value) {
  if (!value || !Array.isArray(value.questions) || value.questions.length !== 3) throw new Error('AI가 세 문항을 모두 만들지 못했습니다. 다시 시도해 주세요.');
  const expectedTypes = ['객관식', '단답형', '서술형'];
  const scores = [30, 30, 40];
  return value.questions.map((raw, index) => {
    const type = expectedTypes[index];
    if (!raw || typeof raw.text !== 'string' || !raw.text.trim()) throw new Error(`${index + 1}번 문항 내용을 확인해 주세요.`);
    const answer = String(raw.answer || raw.exampleAnswer || '').trim();
    const exampleAnswer = String(raw.exampleAnswer || answer).trim();
    const rubric = String(raw.rubric || '').trim();
    if (!answer || !exampleAnswer || !rubric) throw new Error(`${index + 1}번 문항의 예시 답과 채점 기준이 빠져 있어요.`);
    const question = { type, text: raw.text.trim(), answer, exampleAnswer, rubric, score: scores[index] };
    if (type === '객관식') {
      if (!Array.isArray(raw.options) || raw.options.length !== 4) throw new Error('객관식 보기는 네 개여야 합니다.');
      question.options = raw.options.map(option => String(option).trim());
      if (question.options.some(option => !option) || !question.options.includes(answer)) throw new Error('객관식 정답은 네 보기 중 하나와 일치해야 합니다.');
      question.keywords = [];
      question.partialCredit = [];
    } else {
      question.keywords = Array.isArray(raw.keywords) ? raw.keywords.map(item => String(item).trim()).filter(Boolean).slice(0, 8) : [];
      question.acceptedAnswers = type === '단답형' && Array.isArray(raw.acceptedAnswers) ? raw.acceptedAnswers.map(item => String(item).trim()).filter(Boolean).slice(0, 5) : [];
      question.partialCredit = Array.isArray(raw.partialCredit) ? raw.partialCredit.map(item => ({ label: String(item.label || '').trim(), keywords: Array.isArray(item.keywords) ? item.keywords.map(String) : [], points: Number(item.points) || 0 })).filter(item => item.label && item.keywords.length && item.points > 0) : [];
      if (type === '서술형' && !question.keywords.length) question.keywords = extractRubricKeywords(`${exampleAnswer} ${rubric}`).slice(0, 5);
      if (!question.partialCredit.length) {
        const criteria = question.keywords.length ? question.keywords : extractRubricKeywords(`${exampleAnswer} ${rubric}`).slice(0, 4);
        const points = distributeRubricPoints(scores[index], criteria.length);
        question.partialCredit = criteria.map((keyword, criterionIndex) => ({ label: `핵심 내용: ${keyword}`, keywords: [keyword], points: points[criterionIndex] }));
      }
      question.partialCredit = normalizeRubricPointTotal(question.partialCredit, scores[index]);
      if (question.partialCredit.reduce((sum, item) => sum + item.points, 0) !== scores[index]) throw new Error(`${index + 1}번 문항 부분 점수 기준의 합계가 ${scores[index]}점이 아닙니다.`);
    }
    return question;
  });
}

function fixedThreeQuestionFormat(assessment) {
  if (!Array.isArray(assessment.questions)) assessment.questions = [];
  const old = assessment.questions;
  if (old.length === 3 && old[0]?.type === '객관식' && old[1]?.type === '단답형' && old[2]?.type === '서술형') {
    const code = (String(assessment.standard || '').match(/\[(6[^\]]+)\]/) || [])[1] || '';
    const shortExamples = { '6수01-08':'7/12', '6수01-06':'2/3', '6수04-01':'80점', '6과02-02':'굴절', '6과01-02':'역암', '6사05-01':'유교 문화', '6사01-01':'지형도', '6사04-01':'유물' };
    const essayExamples = {
      '6사05-01':'조선 시대에는 유교를 중요하게 여겨 어른을 공경하고 예를 지키는 생활 모습이 나타났습니다.',
      '6사01-01':'우리나라에는 동쪽에 산지가 많고 서쪽으로 갈수록 지대가 낮아지는 특징이 있습니다. 지형도에서 산지와 하천의 위치를 비교해 알 수 있습니다.',
      '6사04-01':'빗살무늬 토기를 보면 신석기 사람들이 토기에 음식을 담거나 저장했음을 짐작할 수 있습니다.',
      '6사11-03':'우리나라는 바나나처럼 따뜻한 지역에서 자라는 과일을 수입합니다. 나라별 기후와 자원이 달라 서로 필요한 물건을 무역하기 때문입니다.',
      '6국01-03':'친구에게 “어떤 쉼터가 필요하다고 생각해?”라고 질문합니다. 친구의 의견을 듣고 주제에 대한 생각을 더 알아볼 수 있기 때문입니다.',
      '6과02-02':'숟가락을 물컵에 넣으면 꺾여 보입니다. 공기에서 물로 들어가는 빛이 굴절하기 때문입니다.',
      '6수01-08':'분모가 다른 분수는 바로 더할 수 없어서 분모를 6으로 통분합니다. 3/6+2/6=5/6입니다.'
    };
    const changed = old.some(question => !question.exampleAnswer || !question.rubric || (question.type !== '객관식' && (!Array.isArray(question.partialCredit) || !question.partialCredit.length)) || (question.type === '서술형' && (!Array.isArray(question.keywords) || !question.answer || question.answer.startsWith('성취기준의 핵심 내용:'))) || (question.type === '단답형' && (!Array.isArray(question.acceptedAnswers) || !question.answer || question.answer.includes('선택한 성취기준의 핵심 답'))));
    for (const [index, question] of old.entries()) {
      question.exampleAnswer ||= question.answer;
      question.rubric ||= question.type === '객관식' ? '정답 선택지를 정확히 고름' : question.type === '단답형' ? '예시 답안과 같거나 의미가 같은 짧은 답을 씀' : '핵심 개념을 설명하고 풀이 또는 근거를 제시함';
      if (question.type === '단답형') {
        if (!question.answer || question.answer.includes('선택한 성취기준의 핵심 답')) question.answer = shortExamples[code] || `${assessment.unit || assessment.title}의 핵심 낱말`;
        question.exampleAnswer = question.answer;
        question.acceptedAnswers ||= [];
        if (!question.partialCredit?.length) {
          const terms = question.keywords?.length ? question.keywords : extractRubricKeywords(question.exampleAnswer).slice(0, 3);
          const points = distributeRubricPoints(Number(question.score) || 30, Math.max(1, terms.length));
          question.partialCredit = terms.map((keyword, criterionIndex) => ({ label: `핵심 답: ${keyword}`, keywords: [keyword], points: points[criterionIndex] }));
        }
      }
      if (question.type === '서술형') {
        if (!question.answer || question.answer.startsWith('성취기준의 핵심 내용:')) question.answer = essayExamples[code] || `${assessment.unit || assessment.title}의 핵심 개념을 사례에 적용하고 그 까닭을 설명합니다.`;
        question.exampleAnswer = question.answer;
        question.keywords ||= extractRubricKeywords(`${question.rubric} ${assessment.standard}`).slice(0, 4);
        if (!question.partialCredit?.length) {
          const terms = question.keywords.length ? question.keywords : extractRubricKeywords(question.exampleAnswer).slice(0, 4);
          const points = distributeRubricPoints(Number(question.score) || 40, Math.max(1, terms.length));
          question.partialCredit = terms.map((keyword, criterionIndex) => ({ label: `핵심 내용: ${keyword}`, keywords: [keyword], points: points[criterionIndex] }));
        }
      }
      if (question.type === '객관식' && index === 0) question.exampleAnswer = question.answer;
    }
    return changed;
  }
  const objective = old.find(question => question.type === '객관식' || question.type === '선택형');
  const short = old.find(question => question.type === '단답형');
  const shortSource = short || old.find(question => (question.type === '객관식' || question.type === '선택형') && question !== objective);
  const essay = old.find(question => question.type === '서술형');
  const standardCode = (String(assessment.standard || '').match(/\[(6[^\]]+)\]/) || [])[1] || '';
  const fallbackObjective = {
    text: `${assessment.title || '이 단원'}의 핵심 내용을 바르게 이해한 것은 무엇인가요?`,
    options: [String(assessment.standard || '배운 내용을 바르게 적용한다.').replace(/^\[[^\]]+\]\s*/, ''), '문제의 조건과 관계없는 내용을 고른다.', '계산이나 설명의 근거를 생략한다.', '배운 개념과 반대되는 내용을 고른다.'],
    answer: String(assessment.standard || '배운 내용을 바르게 적용한다.').replace(/^\[[^\]]+\]\s*/, ''),
  };
  const fallbackShort = {
    text: `${assessment.title || '이 단원'}에서 배운 핵심 낱말이나 답을 한두 낱말로 쓰세요.`,
    answer: '선택한 성취기준에 맞는 핵심 답',
  };
  const fallbackEssay = {
    text: `${assessment.title || '이 단원'}에서 배운 내용을 실제 사례에 적용하고, 그렇게 생각한 까닭을 설명해 보세요.`,
    answer: `선택한 성취기준을 사례에 적용하고 근거를 설명함${standardCode ? ` (${standardCode})` : ''}`,
  };
  const sourceObjective = objective || fallbackObjective;
  const sourceShort = short || shortSource || fallbackShort;
  const sourceEssay = essay || fallbackEssay;
  assessment.questions = [
    { ...sourceObjective, type: '객관식', options: Array.isArray(sourceObjective.options) && sourceObjective.options.length >= 2 ? sourceObjective.options.slice(0, 6) : fallbackObjective.options, answer: String(sourceObjective.answer || fallbackObjective.answer), exampleAnswer: String(sourceObjective.answer || fallbackObjective.answer), rubric: '정답 선택지를 정확히 고름', score: 30 },
    { type: '단답형', text: String(sourceShort.text || fallbackShort.text), answer: String(sourceShort.answer || fallbackShort.answer), exampleAnswer: String(sourceShort.answer || fallbackShort.answer), acceptedAnswers: [], rubric: '예시 답안과 같거나 의미가 같은 짧은 답을 씀', score: 30 },
    { type: '서술형', text: String(sourceEssay.text || fallbackEssay.text), answer: String(sourceEssay.answer || fallbackEssay.answer), exampleAnswer: String(sourceEssay.answer || fallbackEssay.answer), keywords: extractRubricKeywords(`${sourceEssay.answer || fallbackEssay.answer} ${assessment.standard}`).slice(0, 4), rubric: '핵심 개념을 설명하고 풀이 또는 근거를 제시함', score: 40 },
  ];
  if (!assessment.questions[0].options.includes(assessment.questions[0].answer)) assessment.questions[0].answer = assessment.questions[0].options[0];
  return true;
}

let migrated = false;
for (const sample of sampleAssessments) {
  const stored = db.assessments.find(assessment => assessment.id === sample.id);
  if (stored) {
    Object.assign(stored, structuredClone(sample));
    stored.questions = structuredClone(sample.questions);
    stored.submitted = db.submissions.filter(submission => submission.assessmentId === sample.id).length;
    migrated = true;
  }
}
for (const assessment of db.assessments) {
  if (fixedThreeQuestionFormat(assessment)) migrated = true;
}
  if (migrated) persist();

function publicUser(user) {
  return { username: user.username, role: user.role, mustChangePassword: user.mustChangePassword };
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function parseCookies(req) {
  const result = {};
  for (const pair of (req.headers.cookie || '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 0) continue;
    result[pair.slice(0, separator).trim()] = decodeURIComponent(pair.slice(separator + 1).trim());
  }
  return result;
}

function setSessionCookie(req, res, role, token) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = forwardedProto === 'https' || (!forwardedProto && req.socket.encrypted);
  res.setHeader('Set-Cookie', `${SESSION_COOKIES[role]}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}${secure ? '; Secure' : ''}`);
}

function clearSessionCookie(req, res, role) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = forwardedProto === 'https' || (!forwardedProto && req.socket.encrypted);
  res.setHeader('Set-Cookie', `${SESSION_COOKIES[role]}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
}

function currentSession(req, preferredRole) {
  const cookies = parseCookies(req);
  const role = preferredRole === 'teacher' || preferredRole === 'student' ? preferredRole : null;
  const token = role ? cookies[SESSION_COOKIES[role]] : cookies[SESSION_COOKIES.teacher] || cookies[SESSION_COOKIES.student];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  const user = db.users[session.userKey];
  return user ? { token, user } : null;
}

function requireRole(req, res, role) {
  const session = currentSession(req, role);
  if (!session) {
    sendJson(res, 401, { error: '로그인이 필요합니다.' });
    return null;
  }
  if (session.user.mustChangePassword) {
    sendJson(res, 403, { error: '비밀번호를 먼저 변경해 주세요.', code: 'PASSWORD_CHANGE_REQUIRED' });
    return null;
  }
  if (role && session.user.role !== role) {
    sendJson(res, 403, { error: '이 화면에 접근할 권한이 없습니다.' });
    return null;
  }
  return session;
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1024 * 1024) throw Object.assign(new Error('요청이 너무 큽니다.'), { status: 413 });
  }
  if (!body) return {};
  try { return JSON.parse(body); } catch { throw Object.assign(new Error('요청 형식을 확인해 주세요.'), { status: 400 }); }
}

function expectedPasswordHash(password, salt) {
  return scrypt(password, salt, PASSWORD_HASH_BYTES);
}

function userKey(role, username) { return `${role}:${username}`; }

function studentSummaries() {
  return Object.values(db.users).filter(user => user.role === 'student').map(user => {
    const latest = db.submissions.filter(submission => submission.userKey === userKey(user.role, user.username)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return { username: user.username, mustChangePassword: user.mustChangePassword, latestSubmission: latest ? { id: latest.id, assessmentId: latest.assessmentId, reviewed: latest.reviewed } : null };
  });
}

function publicAssessment(assessment, includeAnswers) {
  if (includeAnswers) return assessment;
  const { questions, ...safeAssessment } = assessment;
  return { ...safeAssessment, questions: questions.map(question => {
    const safeQuestion = { ...question };
    for (const key of ['answer', 'exampleAnswer', 'rubric', 'keywords', 'acceptedAnswers']) delete safeQuestion[key];
    return safeQuestion;
  }) };
}

function publicSubmission(submission, includePrivate) {
  const { userKey: _userKey, ...safe } = submission;
  if (!includePrivate) {
    delete safe.automaticScore;
    delete safe.automaticFeedback;
    delete safe.teacherReviewNote;
    delete safe.gradingDetails;
  }
  if (!includePrivate && !submission.reviewed) {
    delete safe.score;
    delete safe.feedback;
    delete safe.automaticScore;
    delete safe.automaticFeedback;
    delete safe.teacherReviewNote;
    delete safe.gradingDetails;
  }
  return safe;
}

function automaticGrade(assessment, answers) {
  return gradeAssessmentSubmission(assessment, answers);
}

function getAssessmentStatus(assessmentId) {
  const assessment = db.assessments.find(item => item.id === assessmentId);
  if (!assessment) return;
  const records = db.submissions.filter(item => item.assessmentId === assessmentId);
  assessment.submitted = records.length;
  // 제출·검토 상태와 평가 게시 기간은 서로 다른 상태입니다.
  // 답안 제출이나 개별 공개로 평가 자체를 자동 종료하지 않습니다.
  if (assessment.status !== 'draft' && assessment.status !== 'done') assessment.status = 'live';
}

function staticFile(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { sendJson(res, 400, { error: '잘못된 주소입니다.' }); return; }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  if (relative.split('/').some(part => part.startsWith('.'))) {
    sendJson(res, 404, { error: '요청한 파일이 없습니다.' });
    return;
  }
  const filePath = path.resolve(ROOT, relative);
  if (!filePath.startsWith(`${ROOT}${path.sep}`) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendJson(res, 404, { error: '요청한 파일이 없습니다.' });
    return;
  }
  const extensions = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
  const contentType = extensions[path.extname(filePath)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(filePath).pipe(res);
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/api/session') {
    const requestedRole = url.searchParams.get('role');
    const session = currentSession(req, requestedRole);
    if (!session) return sendJson(res, 200, { authenticated: false });
    return sendJson(res, 200, { authenticated: true, user: publicUser(session.user), school: db.school, className: db.className });
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    const ip = req.socket.remoteAddress || 'unknown';
    const body = await readJson(req);
    const role = body.role === 'student' ? 'student' : body.role === 'teacher' ? 'teacher' : null;
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const attemptKey = `${ip}:${role || 'unknown'}:${username}`;
    const current = loginAttempts.get(attemptKey) || { count: 0, blockedUntil: 0 };
    if (current.blockedUntil > Date.now()) return sendJson(res, 429, { error: '잠시 후 다시 로그인해 주세요.' });
    const password = typeof body.password === 'string' ? body.password : '';
    const key = role && userKey(role, username);
    const user = key && db.users[key];
    let valid = false;
    if (user && /^\d{4}$/.test(password)) {
      const actual = await expectedPasswordHash(password, user.salt);
      valid = crypto.timingSafeEqual(actual, Buffer.from(user.hash, 'hex'));
    }
    if (!valid) {
      current.count += 1;
      if (current.count >= 8) { current.blockedUntil = Date.now() + 10 * 60 * 1000; current.count = 0; }
      loginAttempts.set(attemptKey, current);
      return sendJson(res, 401, { error: '역할, 이름, 비밀번호를 다시 확인해 주세요.' });
    }
    loginAttempts.delete(attemptKey);
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, { userKey: key, expiresAt: Date.now() + SESSION_TTL });
    setSessionCookie(req, res, role, token);
    return sendJson(res, 200, { authenticated: true, user: publicUser(user), school: db.school, className: db.className });
  }

  if (req.method === 'POST' && pathname === '/api/logout') {
    const role = req.headers['x-jaram-role'] === 'student' ? 'student' : 'teacher';
    const session = currentSession(req, role);
    if (session) sessions.delete(session.token);
    clearSessionCookie(req, res, role);
    return sendJson(res, 200, { authenticated: false });
  }

  if (req.method === 'POST' && pathname === '/api/change-password') {
    const role = req.headers['x-jaram-role'] === 'student' ? 'student' : 'teacher';
    const session = currentSession(req, role);
    if (!session) return sendJson(res, 401, { error: '로그인이 필요합니다.' });
    const body = await readJson(req);
    const currentPassword = String(body.currentPassword || '');
    const nextPassword = String(body.newPassword || '');
    if (!/^\d{4}$/.test(nextPassword)) return sendJson(res, 400, { error: '새 비밀번호는 숫자 4자리로 입력해 주세요.' });
    if (!/^\d{4}$/.test(currentPassword)) return sendJson(res, 400, { error: '현재 비밀번호를 숫자 4자리로 입력해 주세요.' });
    if (currentPassword === nextPassword) return sendJson(res, 400, { error: '새 비밀번호는 현재 비밀번호와 달라야 합니다.' });
    const actual = await expectedPasswordHash(currentPassword, session.user.salt);
    if (!crypto.timingSafeEqual(actual, Buffer.from(session.user.hash, 'hex'))) return sendJson(res, 401, { error: '현재 비밀번호가 맞지 않습니다.' });
    Object.assign(session.user, passwordRecord(nextPassword), { mustChangePassword: false, passwordChangedAt: new Date().toISOString() });
    persist();
    return sendJson(res, 200, { authenticated: true, user: publicUser(session.user) });
  }

  const requestedRole = req.headers['x-jaram-role'] === 'student' ? 'student' : 'teacher';
  const session = requireRole(req, res, requestedRole);
  if (!session) return;
  const isTeacher = session.user.role === 'teacher';

  if (req.method === 'GET' && pathname === '/api/assessments') {
    const list = isTeacher ? db.assessments : db.assessments.filter(item => item.status !== 'draft');
    return sendJson(res, 200, { assessments: list.map(item => publicAssessment(item, isTeacher)) });
  }
  if (req.method === 'GET' && pathname === '/api/submissions') {
    const list = isTeacher ? db.submissions : db.submissions.filter(item => item.userKey === userKey('student', session.user.username));
    return sendJson(res, 200, { submissions: list.map(item => publicSubmission(item, isTeacher)) });
  }
  if (req.method === 'GET' && pathname === '/api/students') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 학생 목록을 볼 수 있습니다.' });
    return sendJson(res, 200, { students: studentSummaries() });
  }

  const resetStudentPasswordRoute = pathname.match(/^\/api\/students\/([^/]+)\/reset-password$/);
  if (req.method === 'POST' && resetStudentPasswordRoute) {
    if (!isTeacher) return sendJson(res, 403, { error: '교사만 학생 비밀번호를 초기화할 수 있습니다.' });
    const username = decodeURIComponent(resetStudentPasswordRoute[1]);
    const student = db.users[userKey('student', username)];
    if (!student) return sendJson(res, 404, { error: '학생 계정을 찾을 수 없습니다.' });
    Object.assign(student, passwordRecord('1234'), { mustChangePassword: true, passwordResetAt: new Date().toISOString(), passwordResetBy: session.user.username });
    for (const [token, active] of sessions.entries()) if (active.userKey === userKey('student', username)) sessions.delete(token);
    for (const attemptKey of loginAttempts.keys()) if (attemptKey.endsWith(`:student:${username}`)) loginAttempts.delete(attemptKey);
    persist();
    return sendJson(res, 200, { reset: true, username, mustChangePassword: true });
  }

  if (req.method === 'POST' && pathname === '/api/generate-assessment') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 평가 초안을 만들 수 있습니다.' });
    const body = await readJson(req);
    const grade = String(body.grade || '').trim(), subject = String(body.subject || '').trim(), unit = String(body.unit || '').trim();
    const standards = Array.isArray(body.standards) ? body.standards.filter(item => item && typeof item.code === 'string' && typeof item.text === 'string') : [];
    if (!grade || !subject || !unit || !standards.length) return sendJson(res, 400, { error: '학년, 과목, 단원·주제와 성취기준을 먼저 선택해 주세요.' });
    if (unit.length > 160 || standards.length > 10 || standards.some(item => item.text.length > 1000)) return sendJson(res, 400, { error: '입력한 단원·주제나 성취기준이 너무 깁니다.' });
    if (!process.env.UPSTAGE_API_KEY) return sendJson(res, 503, { error: 'Upstage API 키가 설정되지 않았습니다. 안전한 환경 설정을 확인해 주세요.', code: 'UPSTAGE_API_KEY_MISSING' });
    const schema = {
      type: 'object',
      properties: { questions: { type: 'array', items: { type: 'object', properties: {
        type: { type: 'string', enum: ['객관식', '단답형', '서술형'] },
        text: { type: 'string' },
        options: { type: 'array', items: { type: 'string' } },
        answer: { type: 'string' },
        exampleAnswer: { type: 'string' },
        rubric: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
        acceptedAnswers: { type: 'array', items: { type: 'string' } },
        partialCredit: { type: 'array', items: { type: 'object', properties: {
          label: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } }, points: { type: 'integer' },
        }, required: ['label', 'keywords', 'points'], additionalProperties: false } },
      }, required: ['type', 'text', 'options', 'answer', 'exampleAnswer', 'rubric', 'keywords', 'acceptedAnswers', 'partialCredit'], additionalProperties: false } } },
      required: ['questions'], additionalProperties: false,
    };
    const prompt = `초등학교 ${grade} ${subject} 평가 문항을 한국어로 만듭니다. 단원·주제: ${unit}\n성취기준:\n${standards.map(item => `[${item.code}] ${item.text}`).join('\n')}\n총 3문항을 반드시 순서대로 만드세요. 1번은 객관식 4보기, 정답은 보기와 완전히 같은 문장. 2번은 짧게 답하는 단답형. 3번은 풀이·근거를 쓰는 서술형. 배점은 각각 30, 30, 40점입니다. 모든 문항에 실제 학년 수준에 맞는 문제, 모범 예시 답(exampleAnswer), 학생이 이해하기 쉬운 구체적 교사용 채점 기준(rubric)을 만드세요. 단답형과 서술형에는 각 부분 기준(partialCredit)을 넣고, 기준 점수의 합은 해당 문항 배점과 정확히 같게 하세요. 기준마다 어떤 핵심 단어나 의미를 보면 인정할지 keywords에 넣으세요. 단답형 허용 표기는 acceptedAnswers에 넣습니다. 서술형 부분 기준은 질문에서 요구한 요소를 각각 나누어 채점하세요. 객관식 오답 보기는 같은 단원에서 흔히 하는 오개념으로 구성하고 정답만 하나 있게 하세요. JSON 형식에 맞추고 추가 설명은 쓰지 마세요.`;
    let upstream;
    try {
      upstream = await fetch('https://api.upstage.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${process.env.UPSTAGE_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'solar-pro-4', messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_schema', json_schema: { name: 'elementary_assessment', strict: true, schema } }, max_tokens: 3000, temperature: 0.3 }),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      return sendJson(res, 502, { error: 'Upstage에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
    }
    if (!upstream.ok) {
      console.error('Upstage assessment generation failed with status:', upstream.status);
      return sendJson(res, 502, { error: 'Upstage AI가 평가 초안을 만들지 못했습니다. API 키와 사용 한도를 확인해 주세요.' });
    }
    const response = await upstream.json();
    const text = response.choices?.[0]?.message?.content;
    let generated;
    try { generated = JSON.parse(text || ''); } catch { return sendJson(res, 502, { error: 'Upstage AI 응답을 평가 문항으로 읽지 못했습니다. 다시 시도해 주세요.' }); }
    try { return sendJson(res, 200, { questions: normalizeGeneratedQuestions(generated), source: 'upstage' }); }
    catch (error) { return sendJson(res, 502, { error: `AI 문항 형식을 확인해 주세요: ${error.message}` }); }
  }

  if (req.method === 'POST' && pathname === '/api/assessments') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 평가를 만들 수 있습니다.' });
    const body = await readJson(req);
    if (!body.title || !body.grade || !body.subject || !body.standard || !Array.isArray(body.questions) || body.questions.length !== 3 || body.questions.some((question, index) => question.type !== ['객관식', '단답형', '서술형'][index])) return sendJson(res, 400, { error: '평가는 객관식·단답형·서술형 문항 각 1개씩, 총 3문항으로 구성해 주세요.' });
    const scores = body.questions.map(question => Number(question.score));
    const [objective, shortAnswer, essay] = body.questions;
    if (scores.some(score => !Number.isInteger(score) || score < 1 || score > 100) || scores.reduce((sum, score) => sum + score, 0) !== 100) return sendJson(res, 400, { error: '세 문항의 배점 합계가 100점이 되도록 확인해 주세요.' });
    if (!objective.text?.trim() || !Array.isArray(objective.options) || objective.options.length < 2 || objective.options.length > 6 || !objective.options.includes(objective.answer) || !shortAnswer.text?.trim() || !shortAnswer.answer?.trim() || !essay.text?.trim() || !essay.answer?.trim()) return sendJson(res, 400, { error: '객관식 선택지·정답과 단답형·서술형 채점 기준을 확인해 주세요.' });
    const assessment = { ...body, id: `assessment_${crypto.randomUUID()}`, status: 'draft', date: body.date || '방금 생성', submitted: 0, total: 24, owner: session.user.username, isSample: false, createdAt: new Date().toISOString() };
    delete assessment.answerKey;
    db.assessments.unshift(assessment); persist();
    return sendJson(res, 201, { assessment });
  }

  const assessmentRoute = pathname.match(/^\/api\/assessments\/([^/]+)$/);
  if (assessmentRoute) {
    const id = decodeURIComponent(assessmentRoute[1]);
    const assessment = db.assessments.find(item => item.id === id);
    if (!assessment) return sendJson(res, 404, { error: '평가를 찾을 수 없습니다.' });
    if (req.method === 'PATCH') {
      if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 평가 상태를 바꿀 수 있습니다.' });
      const body = await readJson(req);
      if (body.action === 'publish') { assessment.status = 'live'; assessment.publishedAt = new Date().toISOString(); }
      else if (body.action === 'updateDraft') {
        if (assessment.status !== 'draft' || assessment.isSample || assessment.owner !== session.user.username) return sendJson(res, 409, { error: '작성 중인 본인 평가만 수정할 수 있습니다.' });
        const updated = body.assessment;
        if (!updated || typeof updated.title !== 'string' || !updated.title.trim() || updated.title.length > 120 || typeof updated.standard !== 'string' || !updated.standard.trim() || updated.standard.length > 4000 || !Array.isArray(updated.questions) || updated.questions.length !== 3) return sendJson(res, 400, { error: '평가는 객관식·단답형·서술형 문항 각 1개씩, 총 3문항으로 구성해 주세요.' });
        let totalScore = 0;
        const expectedTypes = ['객관식', '단답형', '서술형'];
        for (const [index, question] of updated.questions.entries()) {
          if (!question || question.type !== expectedTypes[index] || typeof question.text !== 'string' || !question.text.trim() || question.text.length > 1200 || typeof question.answer !== 'string' || !question.answer.trim() || question.answer.length > 2000) return sendJson(res, 400, { error: `문항 ${index + 1}은(는) ${expectedTypes[index]}으로 작성하고 문제와 정답·채점 기준을 입력해 주세요.` });
          const score = Number(question.score);
          if (!Number.isInteger(score) || score < 1 || score > 100) return sendJson(res, 400, { error: '문항별 배점은 1~100점으로 입력해 주세요.' });
          totalScore += score;
          if (question.type === '객관식' && (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 6 || question.options.some(option => typeof option !== 'string' || !option.trim() || option.length > 300) || !question.options.includes(question.answer))) return sendJson(res, 400, { error: '1번 객관식 문항의 선택지와 정답을 확인해 주세요.' });
          question.text = question.text.trim(); question.answer = question.answer.trim();
          if (question.type === '객관식') question.options = question.options.map(option => option.trim());
          else delete question.options;
          question.score = score;
          if (question.type !== '객관식') {
            const criteria = Array.isArray(question.partialCredit) ? question.partialCredit.filter(item => item && item.label && Array.isArray(item.keywords) && item.keywords.length && Number(item.points) > 0).map(item => ({ label: String(item.label).trim().slice(0, 180), keywords: item.keywords.map(String).map(word => word.trim()).filter(Boolean).slice(0, 8), points: Number(item.points) })) : [];
            if (!criteria.length || criteria.reduce((sum, item) => sum + item.points, 0) !== score) return sendJson(res, 400, { error: `${index + 1}번 문항의 부분 점수 기준 합계가 문항 배점 ${score}점과 같아야 합니다.` });
            if (question.type !== '객관식' && (!criteria.length || criteria.reduce((sum, item) => sum + item.points, 0) !== score)) return sendJson(res, 400, { error: `${index + 1}번 문항의 부분 점수 기준 합계가 배점과 같아야 합니다.` });
        question.partialCredit = criteria;
            question.keywords = [...new Set(criteria.flatMap(item => item.keywords))];
          }
        }
        if (totalScore !== 100) return sendJson(res, 400, { error: `문항 배점 합계가 100점이어야 합니다. 현재 ${totalScore}점입니다.` });
        assessment.title = updated.title.trim(); assessment.unit = typeof updated.unit === 'string' ? updated.unit.trim() : assessment.unit;
        assessment.standard = updated.standard.trim(); assessment.questions = updated.questions;
        if (typeof updated.date === 'string' && updated.date.trim()) assessment.date = updated.date.trim();
      }
      else return sendJson(res, 400, { error: '지원하지 않는 변경입니다.' });
      persist(); return sendJson(res, 200, { assessment });
    }
    if (req.method === 'DELETE') {
      if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 평가를 삭제할 수 있습니다.' });
      db.assessments = db.assessments.filter(item => item.id !== id);
      db.submissions = db.submissions.filter(item => item.assessmentId !== id);
      persist(); return sendJson(res, 200, { deleted: true });
    }
  }

  if (req.method === 'POST' && pathname === '/api/submissions') {
    if (isTeacher) return sendJson(res, 403, { error: '학생 계정으로 로그인한 뒤 답안을 제출해 주세요.' });
    const body = await readJson(req);
    const assessment = db.assessments.find(item => item.id === body.assessmentId);
    if (!assessment || !['live', 'review'].includes(assessment.status)) return sendJson(res, 404, { error: '제출할 수 있는 평가가 없습니다.' });
    const key = userKey('student', session.user.username);
    if (db.submissions.some(item => item.assessmentId === assessment.id && item.userKey === key)) return sendJson(res, 409, { error: '이미 이 평가의 답안을 제출했습니다.' });
    if (!Array.isArray(body.answers) || body.answers.length !== assessment.questions.length || body.answers.some(answer => typeof answer !== 'string' || answer.length > 5000)) return sendJson(res, 400, { error: '모든 문항에 답해 주세요.' });
    const grading = automaticGrade(assessment, body.answers);
    const submission = { id: `submission_${crypto.randomUUID()}`, assessmentId: assessment.id, userKey: key, student: session.user.username, answers: body.answers, ...grading, reviewed: false, feedback: '', createdAt: new Date().toISOString() };
    db.submissions.unshift(submission); getAssessmentStatus(assessment.id); persist();
    return sendJson(res, 201, { submission: publicSubmission(submission, false) });
  }

  const submissionRoute = pathname.match(/^\/api\/submissions\/([^/]+)$/);
  if (submissionRoute && req.method === 'PATCH') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 점수와 피드백을 공개할 수 있습니다.' });
    const id = decodeURIComponent(submissionRoute[1]);
    const submission = db.submissions.find(item => item.id === id);
    if (!submission) return sendJson(res, 404, { error: '답안을 찾을 수 없습니다.' });
    const body = await readJson(req);
    const score = Number(body.score);
    if (!Number.isInteger(score) || score < 0 || score > 100 || typeof body.feedback !== 'string' || !body.feedback.trim() || body.feedback.length > 2000) return sendJson(res, 400, { error: '0~100점 점수와 피드백을 입력해 주세요.' });
    submission.score = score; submission.feedback = body.feedback.trim(); submission.reviewed = true; submission.publishedAt = new Date().toISOString();
    getAssessmentStatus(submission.assessmentId); persist();
    return sendJson(res, 200, { submission: publicSubmission(submission, true) });
  }

  sendJson(res, 404, { error: 'API 주소를 찾을 수 없습니다.' });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); } catch { return sendJson(res, 400, { error: '잘못된 주소입니다.' }); }
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: '지원하지 않는 요청입니다.' });
    return staticFile(req, res, url.pathname);
  } catch (error) {
    console.error('요청 처리 오류:', error.message);
    if (!res.headersSent) sendJson(res, error.status || 500, { error: error.status ? error.message : '서버에서 요청을 처리하지 못했습니다.' });
    else res.destroy();
  }
});

server.listen(PORT, '0.0.0.0', () => console.log(`Jaram server listening on ${PORT}`));
