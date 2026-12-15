-- 자람 웹앱이 쓰는 표를 만듭니다. Supabase → SQL Editor 에 붙여 넣고 Run 을 누르세요.
create table if not exists jaram_meta (
  key text primary key,
  value jsonb
);
create table if not exists jaram_users (
  key text primary key,
  role text not null,
  data jsonb not null
);
create table if not exists jaram_sessions (
  hash text primary key,
  user_key text not null,
  expires_at timestamptz not null
);
create table if not exists jaram_assessments (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists jaram_submissions (
  id text primary key,
  assessment_id text not null,
  user_key text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (assessment_id, user_key)
);
create index if not exists jaram_submissions_user_idx on jaram_submissions (user_key);
create index if not exists jaram_sessions_user_idx on jaram_sessions (user_key);

-- 보안: 공개 키로는 아무것도 읽거나 쓸 수 없게 막습니다. (서버의 비밀 키만 사용)
alter table jaram_meta enable row level security;
alter table jaram_users enable row level security;
alter table jaram_sessions enable row level security;
alter table jaram_assessments enable row level security;
alter table jaram_submissions enable row level security;

-- 서버(비밀 키)가 표를 읽고 쓸 수 있게 권한을 줍니다.
grant usage on schema public to service_role;
grant all on table jaram_meta, jaram_users, jaram_sessions, jaram_assessments, jaram_submissions to service_role;
