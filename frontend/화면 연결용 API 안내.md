# 화면 연결용 API 안내

Nov 27, 2026

## 시작하기

화면은 `/api/...` 주소만 부르면 됩니다. Vite proxy가 요청을 서버(5000 포트)로 넘겨서, 로그인 쿠키도 자동으로 오갑니다.

1. 서버 실행 (저장소 최상위 폴더, `feature/backend` 또는 합친 뒤 `develop`)
   - 처음 한 번: `pip install -r requirements.txt`
   - 공지 채우기: `python -m server --backfill 7` (최근 7일, 약 3분)
   - 서버 켜기: `python -m server --no-scheduler`
   - Ollama가 없는 컴퓨터면 환경 변수 `NOTIF_LLM=0`을 주고 켭니다 (요약 없이 동작)
2. `frontend/vite.config.js`에 proxy 추가
3. 화면 실행: `npm run dev` 후 http://localhost:5173

```js
// frontend/vite.config.js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:5000' } },
});
```

모든 요청은 JSON으로 보내고 JSON으로 받습니다. 아래 함수 하나를 만들어 두고 어디서나 쓰면 편합니다.

```js
// 예: api('/me'), api('/auth/login', { method: 'POST', body: { email, password } })
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '요청에 실패했어요.'), { status: res.status });
  return data;
}
```

실패하면 `error.message`에 서버가 보낸 안내 문구가, `error.status`에 상태 코드(401 등)가 들어 있습니다.

## 화면별 연결 표

지금 브라우저 저장(`localStorage`)이나 가짜 데이터로 하는 부분을 아래 API로 바꾸면 됩니다.

| 화면 | 할 일 | API |
| --- | --- | --- |
| 앱 시작(헤더) | 로그인 상태 확인. 401이면 로그인 안 한 상태 | `GET /api/me` |
| 헤더 | 로그아웃 | `POST /api/auth/logout` |
| 홈, 공지 목록 | 공지 목록 | `GET /api/notices` |
| 공지 목록 | 분류 탭 개수 (사이트 분류, 세부 분류) | `GET /api/categories` |
| 공지 상세 | 본문, 이미지, 첨부파일, 원문 링크 | `GET /api/notices/<id>` |
| 로그인 | 로그인 | `POST /api/auth/login` |
| 로그인(회원가입) | 가입 후 바로 로그인 | `POST /api/auth/signup` |
| 알림 설정 | 이메일 알림 켜기·끄기 | `PATCH /api/me` |
| 알림 설정 | 관심 키워드 저장 (쉼표로 나눈 글자를 목록으로) | `PUT /api/me/keywords` |
| 알림 설정 | 구독 분류 저장 | `GET` · `PUT /api/me/categories` |
| 공지 카드·상세 | 공지 저장·해제 | `PUT` · `DELETE /api/me/saved/<id>` |
| 저장한 공지 | 저장한 공지 목록 | `GET /api/me/saved` |

읽음 표시와 문자·웹 알림 채널은 서버 기능이 없으니 지금처럼 브라우저 저장을 그대로 쓰면 됩니다. 로그인을 안 한 사용자의 저장한 공지도 브라우저 저장을 쓰고, 로그인한 뒤에만 서버를 씁니다.

## 공지 API

로그인 없이 쓸 수 있습니다. 공지 `id`는 학과 게시판 글번호이고, 시연용 공지는 음수(-1, -2, ...)입니다.

### 목록: `GET /api/notices`

| 값 | 내용 | 기본값 |
| --- | --- | --- |
| `page` | 페이지 번호 | 1 |
| `size` | 한 페이지 개수 (최대 100) | 20 |
| `category` | 세부 분류로 거르기. 비우거나 `전체`면 모두 | 없음 |
| `board_category` | 사이트 분류로 거르기. 비우거나 `전체`면 모두 | 없음 |

최신순으로 옵니다. 검색과 마감순·오래된순 정렬은 지금처럼 화면에서 해도 됩니다 (최근 몇백 건을 받아두고 걸러내기).

```json
{
  "items": [
    {
      "id": 29537,
      "title": "2027학년도 1학기 농어촌희망재단 청년창업농장학생 선발 안내",
      "date": "2026-11-26 14:02",
      "url": "https://aicollege.knu.ac.kr/bbs/board.php?bo_table=sub6_1_a&wr_id=29537",
      "category": "장학",
      "board_category": "장학",
      "summary": "농어촌희망재단이 청년창업농 장학생을 선발합니다...",
      "summary_status": "done",
      "target": null,
      "application_period": null,
      "has_attachments": true
    }
  ],
  "total": 500,
  "page": 1,
  "size": 20
}
```

| 항목 | 내용 |
| --- | --- |
| `date` | 게시 일시 `2026-11-26 14:02`. 화면 형식(`2026.11.26`)으로 바꿔 쓰기 |
| `category` | 세부 분류 (LLM이 붙임). 요약 전에는 `null` |
| `board_category` | 사이트 분류 |
| `summary` | AI 요약. 요약 전에는 `null` |
| `summary_status` | `pending`(요약 대기), `done`(완료), `failed`(실패), `skipped`(본문 없음) |
| `target`, `application_period` | 지원 대상, 신청 기간. 지금은 LLM이 주지 않아 대부분 `null` |
| `has_attachments` | 첨부파일 있음 |

마감일(`deadline`)은 아직 없습니다. D-day와 마감순 정렬은 마감일이 없는 공지도 깨지지 않게 두세요.

### 상세: `GET /api/notices/<id>`

목록 항목에 아래가 더해집니다. 없는 번호면 404입니다.

| 항목 | 내용 |
| --- | --- |
| `content` | 공지 원문 글. 줄바꿈 포함 (`white-space: pre-line`으로 표시). 본문이 없으면 빈 글자 |
| `images` | 본문 이미지 주소 목록. 학교 서버 주소라 안 뜨면 원문 링크로 안내 |
| `attachments` | 첨부파일 이름 목록. 파일은 원문 게시판(`url`)에서 받기 |
| `documents` | 제출 서류 목록 (지금은 대부분 빈 목록) |

### 분류 개수: `GET /api/categories`

```json
{
  "category": [{"name": "학사", "count": 31}, {"name": "장학", "count": 12}],
  "board_category": [{"name": "일반공지", "count": 120}, {"name": "학사", "count": 40}]
}
```

개수가 0인 분류는 목록에 없습니다. 탭은 지금처럼 정해둔 목록을 쓰고 개수만 여기서 채우면 됩니다.

## 로그인·사용자 API

로그인 상태는 서버가 주는 쿠키로 유지됩니다. 화면에서 토큰을 따로 저장할 필요가 없고, `localStorage`에 비밀번호를 넣어서도 안 됩니다. `/api/me`로 시작하는 주소는 로그인하지 않으면 401을 돌려줍니다.

| 주소 | 보내는 값 | 돌아오는 값 |
| --- | --- | --- |
| `POST /api/auth/signup` | `{"email", "password", "name"}` | 내 정보 (201). 가입하면 바로 로그인됨. 이메일 중복이면 409 |
| `POST /api/auth/login` | `{"email", "password"}` | 내 정보. 틀리면 401 |
| `POST /api/auth/logout` |  | `{"ok": true}` |
| `GET /api/me` |  | 내 정보 |
| `PATCH /api/me` | `{"name"?, "notify_on"?}` | 내 정보. 보낸 값만 바뀜 |
| `GET /api/me/keywords` |  | `{"keywords": [...]}` |
| `PUT /api/me/keywords` | `{"keywords": ["장학금", "인턴"]}` | `{"keywords": [...]}`. 전체를 이 목록으로 바꿈 |
| `POST /api/me/keywords` | `{"word": "AI"}` | `{"keywords": [...]}`. 하나 추가 |
| `DELETE /api/me/keywords/<키워드>` |  | `{"keywords": [...]}`. 하나 삭제 |
| `GET /api/me/categories` |  | `{"categories": [...], "available": [8개 분류]}` |
| `PUT /api/me/categories` | `{"categories": ["장학", "취업·인턴"]}` | 위와 같음. 전체를 이 목록으로 바꿈 |
| `GET /api/me/saved` |  | `{"items": [공지 목록과 같은 모양]}` |
| `PUT /api/me/saved/<id>` |  | `{"saved": true, "id": ...}` |
| `DELETE /api/me/saved/<id>` |  | `{"saved": false, "id": ...}` |

내 정보 모양:

```json
{
  "id": 1,
  "email": "student@knu.ac.kr",
  "name": "김원중",
  "notify_on": true,
  "created_at": "2026-11-27 10:32:46",
  "keywords": ["장학금", "AI"],
  "categories": ["장학", "취업·인턴"]
}
```

사용 예:

```js
// 앱 시작 때 로그인 상태 확인
const me = await api('/me').catch((e) => (e.status === 401 ? null : Promise.reject(e)));

// 회원가입·로그인 (성공하면 내 정보가 바로 옴)
const user = await api('/auth/signup', { method: 'POST', body: { email, password, name } });
const user2 = await api('/auth/login', { method: 'POST', body: { email, password } });

// 알림 설정 화면 저장: 쉼표로 나눈 키워드 글자를 목록으로
const keywords = prefs.keywords.split(',').map((k) => k.trim()).filter(Boolean);
await api('/me/keywords', { method: 'PUT', body: { keywords } });
await api('/me', { method: 'PATCH', body: { notify_on: true } });
```

- 키워드는 앞뒤 공백과 중복을 서버가 정리합니다. 최대 30개, 한 개에 30자까지입니다.
- 키워드는 공지 제목·본문·요약에서 띄어쓰기를 무시하고 찾습니다. "국가 장학금"과 "국가장학금"이 같습니다.
- 키워드나 구독 분류 중 하나라도 맞으면 새 공지 메일이 갑니다. `notify_on`이 `false`면 안 갑니다.

## 오류 처리와 주의 사항

오류 응답은 모두 `{"error": "안내 문구"}` 모양이라, 문구를 화면에 그대로 띄우면 됩니다.

| 상태 코드 | 뜻 | 화면에서 할 일 |
| --- | --- | --- |
| 400 | 입력이 잘못됨 (이메일 형식, 비밀번호 길이 등) | 문구를 입력창 아래 표시 |
| 401 | 로그인 안 함, 또는 로그인 정보 틀림 | 로그인 화면으로 안내 |
| 404 | 없는 공지 | 기존 404 화면 |
| 409 | 이미 가입된 이메일 | 문구 표시, 로그인으로 안내 |

- [ ] 비밀번호 기준을 화면도 **8자 이상**으로 맞추기 (지금 화면은 4자)
- [ ] `localStorage`에 저장하던 계정(`moabom-accounts`)과 비밀번호는 지우기. 사용자 정보는 `/api/me` 결과만 쓰기
- [ ] 세부 분류 이름은 글자 하나까지 서버와 같아야 함: 학사, 장학, 취업·인턴, 공모전·대회, 연구, 행사·프로그램, 해외·교류, 일반 (가운뎃점은 `·`). `GET /api/me/categories`의 `available`을 쓰면 안전함
- [ ] 상세 화면의 "원문 게시판 방문" 링크를 공지의 `url`로 바꾸기
- [ ] 요약 전(`summary`가 `null`) 공지는 "AI 요약을 준비하고 있어요", 본문 없는 공지(`skipped`)는 "원문에서 확인" 같은 문구 보여주기

**시연용 공지:** 발표 때는 서버에서 `python -m server.demo add 장학`으로 제목에 `[시연용]`이 붙은 공지를 넣습니다. `id`가 음수(-1)라도 상세 주소(`/notices/-1`)가 동작하게 해 주세요. 목록을 1분마다 다시 불러오면 새로고침 없이도 새 공지가 나타나서 시연이 자연스럽습니다.

더 자세한 서버 설명은 저장소의 `server/README.md`에 있습니다. 궁금한 점은 이 문서에 댓글로 남겨 주세요.
