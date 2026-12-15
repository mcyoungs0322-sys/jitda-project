# 자람 — 학생평가 도우미 (시연용)

초등 교사가 성취기준을 고르면 AI가 평가 문항·채점 기준을 만들고, 학생 답안을 AI가 채점해 학생별 피드백 초안을 만들어 주는 웹앱입니다.

## 폴더 구조

- `public/` 화면 (index.html, 성취기준 자료)
- `api/index.js` 버셀에서 쓰는 서버 함수
- `lib/` 서버 기능 (app.js 요청 처리, grading.js 채점·AI, store.js 저장소, seed.js 예시 데이터)
- `server.js` 내 컴퓨터에서 시험할 때 쓰는 서버 (`npm start` → http://localhost:3000)
- `supabase.sql` Supabase에 표를 만드는 SQL

## 버셀 환경 변수 (Vercel → Settings → Environment Variables)

| 이름 | 필요 | 설명 |
| --- | --- | --- |
| `UPSTAGE_API_KEY` | AI 쓰려면 필수 | Upstage AI 키. 없으면 예시 문항과 핵심어 채점으로 동작 |
| `SUPABASE_URL` | 선택 | Supabase 프로젝트 주소 (https://xxxx.supabase.co) |
| `SUPABASE_SECRET_KEY` | 선택 | Supabase 비밀 키 (sb_secret_… 또는 예전 service_role 키) |
| `UPSTAGE_MODEL` | 선택 | 기본값 `solar-pro-4` |

키는 버셀 설정에만 넣고 코드나 채팅에 붙여 넣지 마세요.

**Supabase 없이 배포하면** 데이터가 버셀의 임시 폴더에 저장됩니다. 시연은 되지만 잠시 쓰지 않거나 재배포하면 평가·답안·비밀번호 변경이 처음 상태로 돌아가고, 가끔 로그인이 풀릴 수 있어요. 교사 브라우저 자동 백업으로 복원할 수는 있습니다.
**Supabase를 연결하면** 데이터와 로그인이 계속 유지됩니다. `supabase.sql`을 Supabase SQL Editor에서 한 번 실행한 뒤 위 두 변수를 넣고 재배포하세요.

## AI 사용량

- 평가 초안 만들기: 1회 (정답이 두 개일 수 있는 보기가 나오면 1회 더)
- 학생 답안 1건 제출: 1회 (단답형·서술형을 한 번에 채점, 제출할 때 몇 초 기다림)
- "AI로 다시 채점": 1회
