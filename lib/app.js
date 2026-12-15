'use strict';
// 자람 서버의 API 처리 부분입니다. 내 컴퓨터(server.js)와 버셀(api/index.js)이 같은 코드를 씁니다.
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { createStore } = require('./store');
const { studentNames, sampleAssessments } = require('./seed');
const {
  gradeAssessmentSubmission, callUpstageJson, checkGeneratedQuestions, buildGradingPrompt, gradingSchema,
  markAiGradingFailed, applyAiGrading, normalizeGeneratedQuestions, fixedThreeQuestionFormat,
} = require('./grading');

const scrypt = promisify(crypto.scrypt);
const SCHOOL = '금병초등학교';
const CLASS_NAME = '5학년 1반';
const TEACHER_NAME = process.env.JARAM_TEACHER_NAME || '서영석';
const SESSION_COOKIES = { teacher: 'jaram_teacher_session', student: 'jaram_student_session' };
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_BYTES = 64;
const loginAttempts = new Map();
const store = createStore();

function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function passwordRecord(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, PASSWORD_HASH_BYTES).toString('hex');
  return { salt, hash };
}
function userKey(role, username) { return `${role}:${username}`; }

// 처음 실행할 때 교사·학생 계정과 예시 평가를 만들고, 예시 평가는 매번 최신 내용으로 맞춥니다.
let seeding = null;
function ensureSeeded() {
  seeding ||= (async () => {
    if (!(await store.countUsers())) {
      const accounts = [{ username: TEACHER_NAME, role: 'teacher' }, ...studentNames.map(username => ({ username, role: 'student' }))];
      await store.saveUsers(accounts.map(account => ({ ...account, ...passwordRecord('1234'), mustChangePassword: true, createdAt: new Date().toISOString() })));
      await store.setMeta('createdAt', new Date().toISOString());
    }
    if (!(await store.getMeta('createdAt'))) await store.setMeta('createdAt', new Date().toISOString());
    const existing = await store.listAssessments();
    for (const sample of sampleAssessments) {
      const stored = existing.find(item => item.id === sample.id);
      const isFirstSeed = !existing.length;
      if (stored || isFirstSeed) await store.saveAssessment({ ...structuredClone(sample), status: stored?.status || sample.status });
    }
    for (const assessment of existing) {
      if (sampleAssessments.some(sample => sample.id === assessment.id)) continue;
      if (fixedThreeQuestionFormat(assessment)) await store.saveAssessment(assessment);
    }
  })().catch(error => { seeding = null; throw error; });
  return seeding;
}

function publicUser(user) {
  return { username: user.username, role: user.role, mustChangePassword: user.mustChangePassword };
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

function parseCookies(req) {
  const result = {};
  for (const pair of (req.headers.cookie || '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 0) continue;
    try { result[pair.slice(0, separator).trim()] = decodeURIComponent(pair.slice(separator + 1).trim()); } catch {}
  }
  return result;
}
function isSecure(req) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return forwardedProto === 'https' || (!forwardedProto && Boolean(req.socket?.encrypted));
}
function setSessionCookie(req, res, role, token) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIES[role]}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}${isSecure(req) ? '; Secure' : ''}`);
}
function clearSessionCookie(req, res, role) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIES[role]}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure(req) ? '; Secure' : ''}`);
}

async function currentSession(req, preferredRole) {
  const cookies = parseCookies(req);
  const role = preferredRole === 'teacher' || preferredRole === 'student' ? preferredRole : null;
  const token = role ? cookies[SESSION_COOKIES[role]] : cookies[SESSION_COOKIES.teacher] || cookies[SESSION_COOKIES.student];
  if (!token) return null;
  const session = await store.getSession(hashToken(token));
  if (!session) return null;
  if (session.expiresAt < Date.now()) { await store.deleteSession(hashToken(token)); return null; }
  const user = await store.getUser(session.userKey);
  return user ? { token, user } : null;
}

async function requireRole(req, res, role) {
  const session = await currentSession(req, role);
  if (!session) { sendJson(res, 401, { error: '로그인이 필요합니다.' }); return null; }
  if (session.user.mustChangePassword) { sendJson(res, 403, { error: '비밀번호를 먼저 변경해 주세요.', code: 'PASSWORD_CHANGE_REQUIRED' }); return null; }
  if (role && session.user.role !== role) { sendJson(res, 403, { error: '이 화면에 접근할 권한이 없습니다.' }); return null; }
  return session;
}

async function readJson(req, limit = 1024 * 1024) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw Object.assign(new Error('요청이 너무 큽니다.'), { status: 413 });
  }
  if (!body) return {};
  try { return JSON.parse(body); } catch { throw Object.assign(new Error('요청 형식을 확인해 주세요.'), { status: 400 }); }
}

function expectedPasswordHash(password, salt) { return scrypt(password, salt, PASSWORD_HASH_BYTES); }

async function studentSummaries() {
  const [students, submissions] = await Promise.all([store.listUsers('student'), store.listSubmissions()]);
  return students.map(user => {
    const latest = submissions.filter(submission => submission.userKey === userKey(user.role, user.username)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return { username: user.username, mustChangePassword: user.mustChangePassword, latestSubmission: latest ? { id: latest.id, assessmentId: latest.assessmentId, reviewed: latest.reviewed } : null };
  });
}

async function listAssessmentsWithCounts() {
  const [assessments, submissions] = await Promise.all([store.listAssessments(), store.listSubmissions()]);
  return assessments.map(assessment => ({ ...assessment, submitted: submissions.filter(item => item.assessmentId === assessment.id).length }));
}

function publicAssessment(assessment, includeAnswers) {
  if (includeAnswers) return assessment;
  const { questions, ...safeAssessment } = assessment;
  return { ...safeAssessment, questions: questions.map(question => {
    const safeQuestion = { ...question };
    for (const key of ['answer', 'exampleAnswer', 'rubric', 'keywords', 'acceptedAnswers', 'partialCredit']) delete safeQuestion[key];
    return safeQuestion;
  }) };
}

function publicSubmission(submission, includePrivate) {
  const { userKey: _userKey, ...safe } = submission;
  // 오래 끝나지 않은 AI 채점(서버 시간 초과 등)은 실패로 보여 줍니다.
  if (includePrivate && safe.gradingStatus === 'pending' && Date.now() - Date.parse(safe.gradingStartedAt || safe.createdAt) > 120000) markAiGradingFailed(safe, 'AI 채점이 제한 시간 안에 끝나지 않았습니다.');
  if (!includePrivate) {
    for (const key of ['aiStudentFeedback', 'aiError', 'gradingStatus', 'gradingSource', 'gradedAt', 'gradingStartedAt', 'automaticScore', 'automaticFeedback', 'teacherReviewNote', 'gradingDetails']) delete safe[key];
    if (!submission.reviewed) { delete safe.score; delete safe.feedback; }
  }
  return safe;
}

// AI 채점 후, 그사이 교사가 바꾼 내용(공개·점수)은 지키고 채점 결과만 저장합니다.
async function gradeAndSave(submissionId) {
  const submission = await store.getSubmission(submissionId);
  if (!submission) return null;
  const assessment = await store.getAssessment(submission.assessmentId);
  if (!assessment) return submission;
  const graded = structuredClone(submission);
  if (!assessment.questions.some(question => question.type !== '객관식')) graded.gradingStatus = 'done';
  else {
    try {
      const ai = await callUpstageJson({ prompt: buildGradingPrompt(assessment, graded.answers, graded), schema: gradingSchema, name: 'elementary_grading', maxTokens: 1500, temperature: 0.1, timeoutMs: 40000 });
      applyAiGrading(graded, assessment, ai);
    } catch (error) {
      markAiGradingFailed(graded, error.code === 'UPSTAGE_API_KEY_MISSING' ? 'AI 키가 서버에 설정되지 않았습니다.' : error.message);
    }
  }
  const latest = (await store.getSubmission(submissionId)) || submission;
  const gradingFields = ['gradingDetails', 'automaticScore', 'automaticFeedback', 'aiStudentFeedback', 'teacherReviewNote', 'gradingStatus', 'gradingSource', 'gradedAt', 'aiError', 'needsTeacher'];
  for (const key of gradingFields) { if (key in graded) latest[key] = graded[key]; else delete latest[key]; }
  await store.saveSubmission(latest);
  return latest;
}

// 백업에는 평가와 답안만 담습니다. 비밀번호 정보는 넣지 않습니다.
async function createBackup() {
  const [assessments, submissions, createdAt] = await Promise.all([store.listAssessments(), store.listSubmissions(), store.getMeta('createdAt')]);
  return { format: 'jaram-backup', version: 1, exportedAt: new Date().toISOString(), dataCreatedAt: createdAt, school: SCHOOL, className: CLASS_NAME, assessments, submissions };
}
async function restoreBackup(backup) {
  if (!backup || backup.format !== 'jaram-backup' || !Array.isArray(backup.assessments) || !Array.isArray(backup.submissions)) throw new Error('자람 백업 파일이 아니에요. 파일을 다시 확인해 주세요.');
  const assessments = backup.assessments.filter(item => item && typeof item.id === 'string' && Array.isArray(item.questions));
  const ids = new Set(assessments.map(item => item.id));
  const validUsers = new Set((await store.listUsers('student')).map(user => userKey('student', user.username)));
  const submissions = backup.submissions.filter(item => item && typeof item.id === 'string' && ids.has(item.assessmentId) && validUsers.has(item.userKey) && Array.isArray(item.answers));
  for (const submission of submissions) if (submission.gradingStatus === 'pending') markAiGradingFailed(submission, '복원 전에 AI 채점이 끝나지 않았습니다.');
  await store.replaceContent(assessments, submissions);
  if (typeof backup.dataCreatedAt === 'string') await store.setMeta('createdAt', backup.dataCreatedAt);
  return { assessments: assessments.length, submissions: submissions.length, dataCreatedAt: backup.dataCreatedAt || await store.getMeta('createdAt') };
}

function automaticGrade(assessment, answers) { return gradeAssessmentSubmission(assessment, answers); }

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  // 설정 점검용 주소: 키 값은 보여 주지 않고, 무엇이 설정됐는지와 Supabase 연결 결과만 알려 줍니다.
  if (req.method === 'GET' && pathname === '/api/health') {
    const report = { storage: store.kind, upstageKey: Boolean(process.env.UPSTAGE_API_KEY), supabaseUrl: Boolean(process.env.SUPABASE_URL), supabaseKey: Boolean(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) };
    try { await ensureSeeded(); report.database = 'ok'; } catch (error) { report.database = error.message; }
    return sendJson(res, 200, report);
  }
  await ensureSeeded();

  if (req.method === 'GET' && pathname === '/api/session') {
    const requestedRole = url.searchParams.get('role');
    const session = await currentSession(req, requestedRole);
    if (!session) return sendJson(res, 200, { authenticated: false });
    return sendJson(res, 200, { authenticated: true, user: publicUser(session.user), school: SCHOOL, className: CLASS_NAME, dataCreatedAt: await store.getMeta('createdAt') });
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
    const body = await readJson(req);
    const role = body.role === 'student' ? 'student' : body.role === 'teacher' ? 'teacher' : null;
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const attemptKey = `${ip}:${role || 'unknown'}:${username}`;
    const current = loginAttempts.get(attemptKey) || { count: 0, blockedUntil: 0 };
    if (current.blockedUntil > Date.now()) return sendJson(res, 429, { error: '잠시 후 다시 로그인해 주세요.' });
    const password = typeof body.password === 'string' ? body.password : '';
    const key = role && userKey(role, username);
    const user = key ? await store.getUser(key) : null;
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
    await store.saveSession(hashToken(token), { userKey: key, expiresAt: Date.now() + SESSION_TTL });
    setSessionCookie(req, res, role, token);
    return sendJson(res, 200, { authenticated: true, user: publicUser(user), school: SCHOOL, className: CLASS_NAME, dataCreatedAt: await store.getMeta('createdAt') });
  }

  if (req.method === 'POST' && pathname === '/api/logout') {
    const role = req.headers['x-jaram-role'] === 'student' ? 'student' : 'teacher';
    const session = await currentSession(req, role);
    if (session) await store.deleteSession(hashToken(session.token));
    clearSessionCookie(req, res, role);
    return sendJson(res, 200, { authenticated: false });
  }

  if (req.method === 'POST' && pathname === '/api/change-password') {
    const role = req.headers['x-jaram-role'] === 'student' ? 'student' : 'teacher';
    const session = await currentSession(req, role);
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
    await store.saveUser(session.user);
    return sendJson(res, 200, { authenticated: true, user: publicUser(session.user) });
  }

  const requestedRole = req.headers['x-jaram-role'] === 'student' ? 'student' : 'teacher';
  const session = await requireRole(req, res, requestedRole);
  if (!session) return;
  const isTeacher = session.user.role === 'teacher';

  if (req.method === 'GET' && pathname === '/api/assessments') {
    const all = await listAssessmentsWithCounts();
    const list = isTeacher ? all : all.filter(item => item.status !== 'draft');
    return sendJson(res, 200, { assessments: list.map(item => publicAssessment(item, isTeacher)) });
  }
  if (req.method === 'GET' && pathname === '/api/submissions') {
    const list = await store.listSubmissions(isTeacher ? {} : { userKey: userKey('student', session.user.username) });
    return sendJson(res, 200, { submissions: list.map(item => publicSubmission(item, isTeacher)) });
  }
  if (req.method === 'GET' && pathname === '/api/students') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 학생 목록을 볼 수 있습니다.' });
    return sendJson(res, 200, { students: await studentSummaries() });
  }

  const resetStudentPasswordRoute = pathname.match(/^\/api\/students\/([^/]+)\/reset-password$/);
  if (req.method === 'POST' && resetStudentPasswordRoute) {
    if (!isTeacher) return sendJson(res, 403, { error: '교사만 학생 비밀번호를 초기화할 수 있습니다.' });
    const username = decodeURIComponent(resetStudentPasswordRoute[1]);
    const student = await store.getUser(userKey('student', username));
    if (!student) return sendJson(res, 404, { error: '학생 계정을 찾을 수 없습니다.' });
    Object.assign(student, passwordRecord('1234'), { mustChangePassword: true, passwordResetAt: new Date().toISOString(), passwordResetBy: session.user.username });
    await store.saveUser(student);
    await store.deleteUserSessions(userKey('student', username));
    for (const attemptKey of loginAttempts.keys()) if (attemptKey.endsWith(`:student:${username}`)) loginAttempts.delete(attemptKey);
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
    // 자동 점검에서 정답이 두 개일 수 있는 보기가 나오면 한 번만 다시 만들어 봅니다(사용 한도 절약).
    let questions, check, lastError;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const retryNote = attempt && check?.blocking.length ? `\n\n주의: 직전 결과에 문제가 있었습니다. ${check.blocking.join(' ')} 값이 같은 보기(예: 1/2와 2/4)가 없도록 정답이 하나뿐인 보기를 만드세요.` : '';
      let generated;
      try { generated = await callUpstageJson({ prompt: prompt + retryNote, schema, name: 'elementary_assessment', maxTokens: 3000, temperature: 0.3, timeoutMs: 30000 }); }
      catch (error) {
        lastError = error;
        if (questions) break;
        if (error.code === 'UPSTAGE_UNREACHABLE') return sendJson(res, 502, { error: 'Upstage에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
        return sendJson(res, 502, { error: 'Upstage AI가 평가 초안을 만들지 못했습니다. API 키와 사용 한도를 확인해 주세요.' });
      }
      let candidate;
      try { candidate = normalizeGeneratedQuestions(generated); }
      catch (error) { lastError = error; if (questions) break; if (attempt) return sendJson(res, 502, { error: `AI 문항 형식을 확인해 주세요: ${error.message}` }); continue; }
      questions = candidate;
      check = checkGeneratedQuestions(questions);
      if (!check.blocking.length) break;
    }
    if (!questions) return sendJson(res, 502, { error: `AI 문항 형식을 확인해 주세요: ${lastError?.message || '알 수 없는 오류'}` });
    return sendJson(res, 200, { questions, source: 'upstage', warnings: [...check.blocking, ...check.warnings], fixes: check.fixes });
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
    await store.saveAssessment(assessment);
    return sendJson(res, 201, { assessment });
  }

  const assessmentRoute = pathname.match(/^\/api\/assessments\/([^/]+)$/);
  if (assessmentRoute) {
    const id = decodeURIComponent(assessmentRoute[1]);
    const assessment = await store.getAssessment(id);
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
      await store.saveAssessment(assessment); return sendJson(res, 200, { assessment });
    }
    if (req.method === 'DELETE') {
      if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 평가를 삭제할 수 있습니다.' });
      await store.deleteAssessment(id); return sendJson(res, 200, { deleted: true });
    }
  }

  if (req.method === 'POST' && pathname === '/api/submissions') {
    if (isTeacher) return sendJson(res, 403, { error: '학생 계정으로 로그인한 뒤 답안을 제출해 주세요.' });
    const body = await readJson(req);
    const assessment = typeof body.assessmentId === 'string' ? await store.getAssessment(body.assessmentId) : null;
    if (!assessment || !['live', 'review'].includes(assessment.status)) return sendJson(res, 404, { error: '제출할 수 있는 평가가 없습니다.' });
    const key = userKey('student', session.user.username);
    if ((await store.listSubmissions({ assessmentId: assessment.id, userKey: key })).length) return sendJson(res, 409, { error: '이미 이 평가의 답안을 제출했습니다.' });
    if (!Array.isArray(body.answers) || body.answers.length !== assessment.questions.length || body.answers.some(answer => typeof answer !== 'string' || answer.length > 5000)) return sendJson(res, 400, { error: '모든 문항에 답해 주세요.' });
    const grading = automaticGrade(assessment, body.answers);
    const useAi = Boolean(process.env.UPSTAGE_API_KEY) && assessment.questions.some(question => question.type !== '객관식');
    const submission = { id: `submission_${crypto.randomUUID()}`, assessmentId: assessment.id, userKey: key, student: session.user.username, answers: body.answers, ...grading, gradingSource: 'keyword', gradingStatus: useAi ? 'pending' : 'keyword-only', reviewed: false, feedback: '', createdAt: new Date().toISOString() };
    if (!useAi) markAiGradingFailed(submission, 'AI 키가 서버에 설정되지 않았습니다.');
    try { await store.insertSubmission(submission); }
    catch (error) { if (error.conflict) return sendJson(res, 409, { error: '이미 이 평가의 답안을 제출했습니다.' }); throw error; }
    // 버셀 함수는 응답을 보내면 멈추므로, AI 채점을 마친 뒤 응답합니다(보통 몇 초).
    const saved = useAi ? await gradeAndSave(submission.id) : submission;
    return sendJson(res, 201, { submission: publicSubmission(saved || submission, false) });
  }

  const regradeRoute = pathname.match(/^\/api\/submissions\/([^/]+)\/regrade$/);
  if (regradeRoute && req.method === 'POST') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사만 다시 채점할 수 있습니다.' });
    const submission = await store.getSubmission(decodeURIComponent(regradeRoute[1]));
    if (!submission) return sendJson(res, 404, { error: '답안을 찾을 수 없습니다.' });
    if (!process.env.UPSTAGE_API_KEY) return sendJson(res, 503, { error: 'AI 키가 서버에 설정되지 않아 다시 채점할 수 없습니다.', code: 'UPSTAGE_API_KEY_MISSING' });
    if (submission.gradingStatus === 'pending' && Date.now() - Date.parse(submission.gradingStartedAt || submission.createdAt) < 90000) return sendJson(res, 409, { error: '이미 AI가 채점하고 있어요. 잠시 후 새로고침해 주세요.' });
    const assessment = await store.getAssessment(submission.assessmentId);
    if (!assessment) return sendJson(res, 404, { error: '평가를 찾을 수 없습니다.' });
    Object.assign(submission, automaticGrade(assessment, submission.answers), { gradingStatus: 'pending', gradingSource: 'keyword' });
    delete submission.aiError; delete submission.aiStudentFeedback;
    submission.gradingStartedAt = new Date().toISOString();
    await store.saveSubmission(submission);
    const regraded = await gradeAndSave(submission.id);
    return sendJson(res, 200, { submission: publicSubmission(regraded || submission, true) });
  }

  if (req.method === 'GET' && pathname === '/api/backup') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사만 백업할 수 있습니다.' });
    return sendJson(res, 200, await createBackup());
  }
  if (req.method === 'POST' && pathname === '/api/restore') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사만 복원할 수 있습니다.' });
    const body = await readJson(req, 8 * 1024 * 1024);
    let restored;
    try { restored = await restoreBackup(body); }
    catch (error) { return sendJson(res, 400, { error: error.message }); }
    return sendJson(res, 200, { restored: true, ...restored });
  }

  const submissionRoute = pathname.match(/^\/api\/submissions\/([^/]+)$/);
  if (submissionRoute && req.method === 'PATCH') {
    if (!isTeacher) return sendJson(res, 403, { error: '교사 계정만 점수와 피드백을 공개할 수 있습니다.' });
    const id = decodeURIComponent(submissionRoute[1]);
    const submission = await store.getSubmission(id);
    if (!submission) return sendJson(res, 404, { error: '답안을 찾을 수 없습니다.' });
    const body = await readJson(req);
    const score = Number(body.score);
    if (!Number.isInteger(score) || score < 0 || score > 100 || typeof body.feedback !== 'string' || !body.feedback.trim() || body.feedback.length > 2000) return sendJson(res, 400, { error: '0~100점 점수와 피드백을 입력해 주세요.' });
    submission.score = score; submission.feedback = body.feedback.trim(); submission.reviewed = true; submission.publishedAt = new Date().toISOString();
    await store.saveSubmission(submission);
    return sendJson(res, 200, { submission: publicSubmission(submission, true) });
  }

  sendJson(res, 404, { error: 'API 주소를 찾을 수 없습니다.' });
}

// http 요청 하나를 처리합니다. /api/ 로 시작하는 요청만 넘겨 주세요.
async function handle(req, res, pathnameOverride) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return sendJson(res, 400, { error: '잘못된 주소입니다.' }); }
  if (pathnameOverride) url.pathname = pathnameOverride;
  try {
    return await handleApi(req, res, url);
  } catch (error) {
    console.error('요청 처리 오류:', error.message);
    if (res.headersSent) return res.destroy();
    if (error.missingTables) return sendJson(res, 500, { error: 'Supabase에 표가 아직 없어요. supabase.sql 을 Supabase SQL Editor에서 실행해 주세요.' });
    if (error.badKey) return sendJson(res, 500, { error: `Supabase 키가 맞지 않아요. 버셀의 SUPABASE_SECRET_KEY 에 Secret key(sb_secret_…)를 넣었는지 확인해 주세요. (${error.message})` });
    if (error.noPermission) return sendJson(res, 500, { error: `Supabase 표에 접근 권한이 없어요. supabase.sql 의 grant 줄을 SQL Editor에서 실행해 주세요. (${error.message})` });
    if (error.supabase || error.cause || /fetch failed/i.test(error.message)) return sendJson(res, 500, { error: `서버가 Supabase와 연결하지 못했어요. SUPABASE_URL 이 https://….supabase.co 형식인지 확인해 주세요. (${error.message})` });
    sendJson(res, error.status || 500, { error: error.status ? error.message : '서버에서 요청을 처리하지 못했습니다.' });
  }
}

module.exports = { handle };
