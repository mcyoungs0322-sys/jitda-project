'use strict';
// 데이터 저장소입니다.
// - SUPABASE_URL 과 SUPABASE_SECRET_KEY 가 있으면 Supabase(버셀 배포용)에 저장합니다.
// - 없으면 내 컴퓨터에서 시험할 때처럼 .data/school-data.json 파일에 저장합니다.
const fs = require('node:fs');
const path = require('node:path');

// ───────────────────────── 파일 저장소 (로컬 시험용) ─────────────────────────
function createFileStore(dataDir) {
  const file = path.join(dataDir, 'school-data.json');
  let db = null;
  function load() {
    if (db) return db;
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    try { db = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { db = { users: {}, sessions: {}, assessments: [], submissions: [], meta: {} }; }
    db.users ||= {}; db.sessions ||= {}; db.assessments ||= []; db.submissions ||= []; db.meta ||= {};
    if (db.createdAt && !db.meta.createdAt) db.meta.createdAt = db.createdAt;
    return db;
  }
  function save() {
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(db, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, file);
  }
  const clone = value => (value == null ? value : structuredClone(value));
  return {
    kind: 'file',
    async getMeta(key) { return clone(load().meta[key]); },
    async setMeta(key, value) { load().meta[key] = value; save(); },
    async countUsers() { return Object.keys(load().users).length; },
    async getUser(key) { return clone(load().users[key]); },
    async saveUser(user) { load().users[`${user.role}:${user.username}`] = clone(user); save(); },
    async saveUsers(users) { for (const user of users) load().users[`${user.role}:${user.username}`] = clone(user); save(); },
    async listUsers(role) { return clone(Object.values(load().users).filter(user => user.role === role)); },
    async getSession(hash) { return clone(load().sessions[hash]); },
    async saveSession(hash, session) {
      const now = Date.now();
      for (const [key, value] of Object.entries(load().sessions)) if (value.expiresAt < now) delete db.sessions[key];
      db.sessions[hash] = clone(session); save();
    },
    async deleteSession(hash) { delete load().sessions[hash]; save(); },
    async deleteUserSessions(userKey) { for (const [key, value] of Object.entries(load().sessions)) if (value.userKey === userKey) delete db.sessions[key]; save(); },
    async listAssessments() { return clone(load().assessments); },
    async getAssessment(id) { return clone(load().assessments.find(item => item.id === id)); },
    async saveAssessment(assessment) {
      const list = load().assessments, index = list.findIndex(item => item.id === assessment.id);
      if (index >= 0) list[index] = clone(assessment); else list.unshift(clone(assessment));
      save();
    },
    async deleteAssessment(id) { load(); db.assessments = db.assessments.filter(item => item.id !== id); db.submissions = db.submissions.filter(item => item.assessmentId !== id); save(); },
    async listSubmissions(filter = {}) { return clone(load().submissions.filter(item => (!filter.userKey || item.userKey === filter.userKey) && (!filter.assessmentId || item.assessmentId === filter.assessmentId))); },
    async getSubmission(id) { return clone(load().submissions.find(item => item.id === id)); },
    async insertSubmission(submission) {
      if (load().submissions.some(item => item.assessmentId === submission.assessmentId && item.userKey === submission.userKey)) throw Object.assign(new Error('duplicate'), { conflict: true });
      db.submissions.unshift(clone(submission)); save();
    },
    async saveSubmission(submission) {
      const list = load().submissions, index = list.findIndex(item => item.id === submission.id);
      if (index >= 0) list[index] = clone(submission); else list.unshift(clone(submission));
      save();
    },
    async replaceContent(assessments, submissions) { load(); db.assessments = clone(assessments); db.submissions = clone(submissions); save(); },
  };
}

// ───────────────────────── Supabase 저장소 (버셀 배포용) ─────────────────────────
// 추가 패키지 없이 Supabase의 REST 주소(/rest/v1)를 직접 부릅니다. 비밀 키는 서버에서만 씁니다.
function createSupabaseStore(baseUrl, secretKey) {
  const root = `${baseUrl.replace(/\/+$/, '')}/rest/v1`;
  const headers = { apikey: secretKey, 'Content-Type': 'application/json' };
  if (secretKey.startsWith('eyJ')) headers.Authorization = `Bearer ${secretKey}`; // 예전 방식 service_role 키
  async function request(method, pathAndQuery, { body, prefer } = {}) {
    const response = await fetch(`${root}/${pathAndQuery}`, {
      method,
      headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    if (!response.ok) {
      let detail = {};
      try { detail = JSON.parse(text); } catch {}
      const error = new Error(`Supabase 오류(${response.status}${detail.code ? `, ${detail.code}` : ''}): ${detail.message || text.slice(0, 200)}`);
      error.supabase = true;
      if (response.status === 401 || /api key/i.test(detail.message || '')) error.badKey = true;
      if (detail.code === '42501') error.noPermission = true;
      if (response.status === 409 || detail.code === '23505') error.conflict = true;
      if (detail.code === '42P01' || detail.code === 'PGRST205') error.missingTables = true;
      throw error;
    }
    return text ? JSON.parse(text) : null;
  }
  const enc = encodeURIComponent;
  const upsert = (table, rows, onConflict) => request('POST', `${table}?on_conflict=${onConflict}`, { body: rows, prefer: 'resolution=merge-duplicates,return=minimal' });
  const submissionRow = item => ({ id: item.id, assessment_id: item.assessmentId, user_key: item.userKey, data: item, created_at: item.createdAt || new Date().toISOString() });
  const assessmentRow = item => ({ id: item.id, data: item, created_at: item.createdAt || '2000-01-01T00:00:00Z' });
  return {
    kind: 'supabase',
    async getMeta(key) { const rows = await request('GET', `jaram_meta?key=eq.${enc(key)}&select=value`); return rows[0]?.value ?? null; },
    async setMeta(key, value) { await upsert('jaram_meta', [{ key, value }], 'key'); },
    async countUsers() { const rows = await request('GET', 'jaram_users?select=key&limit=1'); return rows.length; },
    async getUser(key) { const rows = await request('GET', `jaram_users?key=eq.${enc(key)}&select=data`); return rows[0]?.data || null; },
    async saveUser(user) { await upsert('jaram_users', [{ key: `${user.role}:${user.username}`, role: user.role, data: user }], 'key'); },
    async saveUsers(users) { await upsert('jaram_users', users.map(user => ({ key: `${user.role}:${user.username}`, role: user.role, data: user })), 'key'); },
    async listUsers(role) { const rows = await request('GET', `jaram_users?role=eq.${enc(role)}&select=data&order=key`); return rows.map(row => row.data); },
    async getSession(hash) { const rows = await request('GET', `jaram_sessions?hash=eq.${enc(hash)}&select=user_key,expires_at`); return rows[0] ? { userKey: rows[0].user_key, expiresAt: Date.parse(rows[0].expires_at) } : null; },
    async saveSession(hash, session) {
      await request('DELETE', `jaram_sessions?expires_at=lt.${enc(new Date().toISOString())}`).catch(() => {});
      await upsert('jaram_sessions', [{ hash, user_key: session.userKey, expires_at: new Date(session.expiresAt).toISOString() }], 'hash');
    },
    async deleteSession(hash) { await request('DELETE', `jaram_sessions?hash=eq.${enc(hash)}`); },
    async deleteUserSessions(userKey) { await request('DELETE', `jaram_sessions?user_key=eq.${enc(userKey)}`); },
    async listAssessments() { const rows = await request('GET', 'jaram_assessments?select=data&order=created_at.desc,id.asc'); return rows.map(row => row.data); },
    async getAssessment(id) { const rows = await request('GET', `jaram_assessments?id=eq.${enc(id)}&select=data`); return rows[0]?.data || null; },
    async saveAssessment(assessment) { await upsert('jaram_assessments', [assessmentRow(assessment)], 'id'); },
    async deleteAssessment(id) { await request('DELETE', `jaram_submissions?assessment_id=eq.${enc(id)}`); await request('DELETE', `jaram_assessments?id=eq.${enc(id)}`); },
    async listSubmissions(filter = {}) {
      const where = [filter.userKey ? `user_key=eq.${enc(filter.userKey)}` : '', filter.assessmentId ? `assessment_id=eq.${enc(filter.assessmentId)}` : ''].filter(Boolean).join('&');
      const rows = await request('GET', `jaram_submissions?select=data&order=created_at.desc${where ? `&${where}` : ''}`);
      return rows.map(row => row.data);
    },
    async getSubmission(id) { const rows = await request('GET', `jaram_submissions?id=eq.${enc(id)}&select=data`); return rows[0]?.data || null; },
    async insertSubmission(submission) { await request('POST', 'jaram_submissions', { body: [submissionRow(submission)], prefer: 'return=minimal' }); },
    async saveSubmission(submission) { await upsert('jaram_submissions', [submissionRow(submission)], 'id'); },
    async replaceContent(assessments, submissions) {
      await request('DELETE', 'jaram_submissions?id=not.is.null');
      await request('DELETE', 'jaram_assessments?id=not.is.null');
      if (assessments.length) await upsert('jaram_assessments', assessments.map(assessmentRow), 'id');
      if (submissions.length) await upsert('jaram_submissions', submissions.map(submissionRow), 'id');
    },
  };
}

function createStore() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (url && key) return createSupabaseStore(url, key);
  // 버셀에서 Supabase 없이 쓰면 임시 폴더에 저장합니다. 시연은 되지만 잠시 뒤나 재배포 때 데이터가 처음 상태로 돌아갈 수 있어요.
  const fallbackDir = process.env.VERCEL ? path.join(require('node:os').tmpdir(), 'jaram-data') : path.join(__dirname, '..', '.data');
  const dataDir = process.env.JARAM_DATA_DIR ? path.resolve(process.env.JARAM_DATA_DIR) : fallbackDir;
  return createFileStore(dataDir);
}

module.exports = { createStore };
