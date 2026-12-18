# 서버 (server)

크롤러, 데이터베이스, LLM, 화면을 잇는 Flask API 서버입니다.

- 담당: 김문수
- 브랜치: `feature/backend`

## 하는 일

1. 10분마다 크롤러를 실행해 새 공지를 DB에 저장합니다. 서버를 켜자마자 한 번 바로 실행합니다.
   DB가 비어 있으면 첫 수집으로 최근 365일 글(약 500건, 약 1시간 30분)을 가져옵니다.
2. 화면(React)이 공지 목록과 상세를 가져갈 수 있게 JSON API를 제공합니다.
3. 요약 대기 공지를 LLM(Ollama)으로 요약·분류합니다. 새 공지는 수집 직후 바로, 나머지는 2분마다 20건씩 처리합니다.
4. 요약이 끝난 새 공지를 관심 키워드나 구독 분류가 맞는 사용자에게 이메일로 보냅니다.
5. 사용자가 저장한 공지의 마감이 다가오면 정한 날(기본 D-3, D-1)에 이메일로 알립니다.

첫 수집(기간 수집)한 글은 "기존 공지"로 저장해서 알림 대상에서 뺍니다. 새 글 수집이라도 작성된 지 3일이 넘은 글은 알림을 보내지 않습니다.

첫 수집이 중간에 멈췄다면(서버 종료 등) `python -m server --backfill 365`로 남은 글을 마저 가져옵니다. 이미 있는 글은 건너뜁니다.

## 실행 방법

저장소 최상위 폴더에서 실행합니다.

```
pip install -r requirements.txt
python -m server                 # API 서버 + 10분마다 자동 수집 (빌드한 화면이 있으면 화면도)
python -m server --host 0.0.0.0  # 다른 컴퓨터에서도 접속할 수 있게
python -m server --no-scheduler  # API 서버만 (자동 수집 끔, 화면 작업할 때)
python -m server --crawl-once    # 수집 한 번만 하고 끝냄
python -m server --backfill 365  # 최근 365일 글을 모두 수집하고 끝냄 (이미 있는 글은 건너뜀)
python -m server --summarize     # 요약 대기 공지를 모두 LLM 으로 요약하고 끝냄
python -m server --notify        # 알림 대기 공지를 한 번 처리하고 끝냄
python -m server --remind        # 마감 알림을 지금 한 번 확인하고 끝냄
```

- 주소: http://127.0.0.1:5000
- DB 파일: `database/notices.db` (저장소에는 올라가지 않음). DB 코드는 `database/db.py`
- 로그: 화면과 `logs/server.log`에 같이 남습니다 (파일당 5MB, 최근 5개 보관, 저장소에는 올라가지 않음). 위치는 `NOTIF_LOG_DIR`로 바꿀 수 있습니다.
- 사이트 규칙에 따라 요청 사이에 10초씩 쉬므로 글 1건에 약 10초 걸립니다. 첫 수집 기간은 `config.py`의 `FIRST_RUN_DAYS`로 바꿀 수 있습니다. 개발 중에는 `python -m server --backfill 7`로 짧게 채워두는 걸 추천합니다.

## 서버 컴퓨터에 배포하기

서버가 빌드된 화면(`frontend/dist`)도 함께 보여주므로, 주소 하나로 화면과 API를 모두 쓸 수 있습니다. 운영용 서버(`waitress`)로 실행됩니다.

1. 파이썬, Node.js, Ollama를 설치하고 저장소를 받습니다.
2. 도구와 모델을 설치합니다.
   ```
   pip install -r requirements.txt
   ollama pull qwen3.5:9b
   ```
3. `.env.example`을 복사해 `.env`를 만들고 메일 계정, 앱 비밀번호, `SECRET_KEY`를 넣습니다. 실제로 메일을 보내려면 `MAIL_DRY_RUN=0`, 다른 컴퓨터에서 접속하려면 `NOTIF_HOST=0.0.0.0`으로 바꿉니다.
4. 화면을 빌드합니다. 화면 코드가 바뀔 때마다 다시 합니다.
   ```
   cd frontend
   npm ci
   npx vite build
   cd ..
   ```
5. 공지를 채우고 요약합니다. 1년치 수집은 약 1시간 30분 걸립니다.
   ```
   python -m server --backfill 365
   python -m server --summarize
   ```
6. 서버를 켭니다: `python -m server`
7. 방화벽에서 5000번 포트를 열고, 다른 컴퓨터에서 `http://서버주소:5000`에 접속해 봅니다.

주의할 점:

- **서버는 하나만 켭니다.** 두 개가 켜지면 수집과 알림 메일이 두 번 돕니다. 같은 주소와 포트로 하나 더 켜면 자동 수집을 시작하기 전에 오류를 내고 끝나지만, 포트를 다르게 주면 막지 못합니다.
- **Ollama 포트(11434)는 외부에 열지 않습니다.** 인증 기능이 없습니다.
- **HTTP는 암호화되지 않습니다.** 비밀번호가 그대로 전송되므로, HTTPS를 적용하기 전에는 시연용 계정으로만 쓰고 실제 사용자를 받지 않습니다.
- 터미널을 닫거나 컴퓨터를 다시 켜면 서버도 꺼집니다. 자동 실행은 운영체제에 맞게 따로 설정해야 합니다.

## 파일 구성

| 파일 | 내용 |
|---|---|
| `__main__.py` | 실행 진입점, 자동 수집 예약 |
| `app.py` | API 주소와 응답 형식 |
| `jobs.py` | 주기 작업 (수집, 이후 요약·알림) |
| `config.py` | 포트, DB 위치, 수집 주기 등 설정 |
| `summarizer.py` | 요약 대기 공지를 LLM으로 요약·분류해 저장 |
| `mailer.py` | 알림 메일 만들기·보내기, 키워드 대조 |
| `notifier.py` | 알림 흐름: 대상 사용자 찾기, 발송, 발송 기록 |
| `reminder.py` | 마감 알림: 저장한 공지의 마감이 다가오면 메일 |
| `demo.py` | 시연용 공지 넣기·지우기 |
| `auth.py` | 로그인, 내 정보, 키워드·구독 분류·저장한 공지 API |

## LLM 요약 연결

`summarizer.py`가 LLM 담당이 만든 `llm/ollama_test.py`의 `summarize_and_classify(notice)`를 그대로 부릅니다. 서버는 순서와 실패 처리만 맡습니다.

- 결과(`summary`, `category`)는 DB에 저장되고 `summary_status`가 `done`이 됩니다.
- 결과에 `deadline`이 있으면 마감일로 저장합니다. `2026-12-12`, `2026.12.12.`, `2026년 12월 12일`, 뒤에 시각이 붙은 형태를 받고, `해당없음`처럼 날짜가 아니면 저장하지 않습니다. LLM 담당에게는 `YYYY-MM-DD` 또는 `null`로 달라고 요청했습니다.
- **처리 순서:** 알림 대상인 새 공지부터, 그다음 최신 글부터. 기간 수집으로 쌓인 옛 공지 수백 건 뒤에서 새 공지가 기다리지 않게 하기 위해서입니다.
- **Ollama에 연결할 수 없으면**(꺼짐, 주소 틀림, 모델 없음) 그 차례를 멈추고 공지는 대기 상태로 둡니다. Ollama가 켜지면 다음 차례에 이어서 처리합니다. 공지를 실패로 표시하지 않습니다.
- **모델 응답이 형식에 맞지 않으면**(정해진 8개 분류 밖 등) 그 공지만 `failed`로 표시하고 넘어갑니다.
- 본문이 없는 공지(`skipped`)는 요약하지 않습니다.
- 진행 상황은 `/api/health`의 `summary_status`(상태별 개수)로 볼 수 있습니다.

### 설정 (환경 변수)

| 이름 | 내용 | 기본값 |
|---|---|---|
| `OLLAMA_URL` | Ollama 주소 | `http://127.0.0.1:11434/api/chat` |
| `OLLAMA_MODEL` | 모델 이름 | `qwen3.5:9b` |
| `NOTIF_LLM` | `0`이면 요약을 하지 않음 (Ollama 없는 컴퓨터에서 개발할 때) | `1` |

1년치(약 500건)를 처음 요약하면 1건 약 4초라 30분 남짓 걸립니다. `python -m server --summarize`로 한 번에 처리할 수 있습니다.

## 이메일 발송

`mailer.py`가 공지 1건으로 알림 메일을 만들어 보냅니다. 메일에는 제목, 분류, 게시일, 신청 기간, 대상, AI 요약, 걸린 키워드, **원문 링크(항상)** 가 들어갑니다. 본문이 없는 공지는 "원문에서 확인해 주세요" 안내가 붙습니다.

### 설정

1. 저장소 최상위의 `.env.example`을 복사해 `.env`로 이름을 바꿉니다. `.env`는 저장소에 올라가지 않습니다.
2. 보내는 지메일 계정에서 2단계 인증을 켜고 **앱 비밀번호**(16자리)를 만듭니다. 구글 계정 비밀번호가 아닙니다.
3. `.env`에 `SMTP_USER`(지메일 주소)와 `SMTP_PASSWORD`(앱 비밀번호)를 넣고, `MAIL_DRY_RUN=0`으로 바꿉니다.

계정을 넣지 않았거나 `MAIL_DRY_RUN=1`이면 실제로 보내지 않고 `server/outbox/`에 `.eml` 파일로 저장합니다. `.eml`은 더블클릭하면 메일 프로그램으로 열어볼 수 있습니다.

### 시험

```
python -m server.mailer --post 29519                                  # 미리보기만 (outbox 에 저장)
python -m server.mailer --post 29519 --keywords "장학금, 안전교육"     # 키워드 대조 결과 포함
python -m server.mailer --post 29519 --to 내주소@gmail.com             # 실제로 보내기
```

### 다른 코드에서 쓰기

```python
from server.mailer import Mailer, build_notice_email, match_keywords

matched = match_keywords(notice, ["장학금", "인턴"])   # 제목·본문·요약에서 찾음, 띄어쓰기 무시
if matched:
    with Mailer() as m:                                  # SMTP 연결 하나로 여러 통
        m.send(build_notice_email(notice, "user@example.com", matched))   # 성공 True / 실패 False
```

- 지메일 개인 계정은 하루 약 500통까지 보낼 수 있습니다.
- 학교 메일 등에서는 스팸함으로 갈 수 있으니 시험할 때 스팸함도 확인합니다.

## 알림 흐름

`notifier.py`가 요약이 끝난 새 공지를 사용자에게 알립니다. 새 글 수집 직후와 2분마다 실행됩니다.

1. 알림 대기 공지를 꺼냅니다 (`notified = 0`, 요약 완료). LLM을 끈 상태(`NOTIF_LLM=0`)면 요약을 기다리지 않습니다.
2. 알림을 켠 사용자마다 **관심 키워드**(제목·본문·요약에서 찾음, 띄어쓰기 무시) 또는 **구독 분류**(세부 분류)가 맞는지 봅니다.
3. 맞으면 메일을 보내고 발송 기록을 남깁니다. 같은 사용자에게 같은 공지는 한 번만 보냅니다.
4. 모두 보내면 공지를 알림 완료로 표시합니다.

- 메일 한 통이라도 실패하면 그 공지는 완료로 표시하지 않고, 다음 차례에 **실패한 사람에게만** 다시 보냅니다.
- 작성된 지 3일이 넘은 공지는 실패가 있어도 더 시도하지 않습니다.
- 메일 서버에 연결할 수 없으면 아무것도 표시하지 않고 다음 차례에 다시 시도합니다.
- 필요한 DB 함수(`get_notices_to_notify`, `get_subscribers`, `was_sent`, `log_sent`, `mark_notified`)가 없으면 알림을 건너뜁니다.

## 마감 알림

`reminder.py`가 사용자가 **저장한 공지**의 마감이 다가오면 메일을 보냅니다. 매일 9시부터 23시까지 매시 정각에 확인합니다.

- 사용자마다 마감 며칠 전에 받을지 정합니다 (`remind_days`). 기본은 `[3, 1]`(D-3, D-1)이고, `0`은 마감 당일, `[]`이면 받지 않습니다. 0~14일, 3개까지 정할 수 있습니다.
- 알림을 끈 사용자(`notify_on: false`)에게는 보내지 않습니다.
- 같은 알림은 한 번만 보냅니다 (발송 기록 `deadline_reminders`).
- 서버가 꺼져 있었거나 마감 직전에 저장해서 정한 날을 놓쳤으면, 다음 확인 때 한 번 보냅니다. 예) `[3, 1]`로 정하고 마감 2일 전에 저장하면 그날 D-2 알림, 다음 날 D-1 알림.
- 메일 제목은 `[마감 D-3] 공지 제목`, 마감 당일은 `[오늘 마감] 공지 제목`입니다. 내용은 새 공지 알림과 같습니다.
- 메일이 실패하면 다음 확인 때 다시 보냅니다. 마감일이 지나면 보내지 않습니다.
- 마감일은 LLM이 요약할 때 뽑아 저장합니다. 시험할 때는 `python -m server.demo add 공모전`(마감 2일 뒤)을 넣고 화면에서 저장한 뒤 `python -m server --remind`를 실행합니다.
- 알림 시각은 `config.py`의 `REMIND_HOUR`로 바꿀 수 있습니다.

새 공지 알림과 마감 알림 메일에는 마감일이 있으면 `마감일: 2026-12-12 (D-3)` 줄이 들어갑니다.

## 시연용 공지

발표 당일 새 공지가 없어도 "새 공지 → 요약 → 알림 메일"을 보여주기 위한 도구입니다.

```
python -m server.demo list-presets       # 준비된 예시: 장학, 공모전, 취업, 이미지(본문 없는 공지)
python -m server.demo add 장학            # 예시 공지를 넣고 바로 요약 -> 알림까지 실행
python -m server.demo add --title "제목" --content "본문"
python -m server.demo add 장학 --no-run   # 넣기만 하고 요약·알림은 실행 중인 서버에 맡김
python -m server.demo add 장학 --deadline 2026-12-20   # 마감일 직접 지정
python -m server.demo set-deadline 29537 2026-12-15    # 아무 공지(실제 공지 포함)에 마감일 넣기, none 이면 지움
python -m server.demo list                # 시연용 공지와 요약·알림 상태
python -m server.demo clear               # 시연용 공지와 발송 기록 모두 삭제 (실제 공지는 그대로)
```

- 시연용 공지는 **음수 글번호**(-1, -2, ...)로 저장되고 제목 앞에 `[시연용]`이 붙습니다. 실제 게시판 글과 섞이지 않고 새 글 수집에도 영향을 주지 않습니다.
- 게시일이 지금 시각이라 목록 맨 위에 나오고, 새 공지로 취급되어 알림 대상이 됩니다.
- 예시 공지의 날짜는 넣는 날 기준으로 채워지고 마감일도 붙습니다 (장학 4일 뒤, 공모전 2일 뒤, 취업 7일 뒤, 이미지는 없음).
- 화면에서는 `/api/notices/-1`처럼 음수 번호로 상세를 볼 수 있습니다.
- 발표가 끝나면 `clear`로 지웁니다.

## API

모든 응답은 JSON입니다. 공지 번호(`id`)는 게시판 글번호(`post_no`)를 그대로 씁니다.

| 주소 | 내용 |
|---|---|
| `GET /api/health` | 서버 상태, 저장된 공지 수, 마지막 수집 결과 |
| `GET /api/notices` | 공지 목록 (최신순) |
| `GET /api/notices/<id>` | 공지 상세 (본문, 이미지, 첨부파일 포함) |
| `GET /api/categories` | 분류별 공지 개수 (세부 분류, 사이트 분류 따로) |
| `GET /api/search?q=질문` | 자연어 검색 (전수민) |

### 공지 목록

`GET /api/notices?page=1&size=20&category=장학&board_category=일반공지`

| 값 | 내용 | 기본값 |
|---|---|---|
| `page` | 페이지 번호 | 1 |
| `size` | 한 페이지 개수 (최대 100) | 20 |
| `category` | 세부 분류(AI: 학사, 장학, 취업, 공모전, 연구 등). 비우거나 `전체`면 모두 | 없음 |
| `board_category` | 사이트 분류(일반공지, 학사, 장학 등). 비우거나 `전체`면 모두 | 없음 |

```json
{
  "items": [
    {
      "id": 29526,
      "title": "[융합전공] 2027학년도 1학기 융합전공 이수 대상자 선발 안내",
      "date": "2026-11-19 10:38",
      "url": "https://aicollege.knu.ac.kr/bbs/board.php?bo_table=sub6_1_a&wr_id=29526",
      "category": null,
      "board_category": "일반공지",
      "summary": null,
      "summary_status": "pending",
      "target": null,
      "application_period": null,
      "deadline": "2026-12-12",
      "has_attachments": true
    }
  ],
  "total": 15,
  "page": 1,
  "size": 20
}
```

- 분류는 두 가지를 같이 씁니다. `category`는 팀이 정한 세부 분류(LLM이 붙임), `board_category`는 사이트 자체 분류입니다.
- `category`, `summary`, `target`, `application_period`: LLM 요약이 붙기 전에는 `null`입니다.
- `summary_status`: `pending`(요약 대기), `done`(완료), `failed`(실패), `skipped`(본문이 없어 건너뜀)
- `deadline`: 마감일 `YYYY-MM-DD`, 없으면 `null`. 목록·상세·저장한 공지(`/api/me/saved`) 모두 같은 필드입니다.

### 자연어 검색

`GET /api/search?q=장학금 신청 언제까지야?&size=20`

LLM이 질문을 세부 분류·키워드·기간으로 바꾸고(`llm/search_query.py`), 제목·요약·대상·본문에서 키워드를 찾아 점수순으로 돌려줍니다.

```json
{
  "items": [ /* 공지 목록과 같은 모양 */ ],
  "total": 2,
  "parsed": {"category": "장학", "keywords": ["장학금", "장학"], "recent_days": null}
}
```

- Ollama가 꺼져 있거나 키워드를 못 뽑으면 질문 단어로 그대로 찾습니다. 분류·기간 조건 때문에 결과가 없으면 조건을 빼고 다시 찾습니다.
- 검색어가 비면 400, 100자를 넘으면 400입니다.

### 분류 목록

`GET /api/categories`

```json
{
  "category": [{"name": "장학", "count": 3}],
  "board_category": [{"name": "일반공지", "count": 12}, {"name": "장학", "count": 2}]
}
```

### 공지 상세

`GET /api/notices/29526` — 목록 항목에 아래가 더해집니다. 없는 번호면 404입니다.

| 항목 | 내용 |
|---|---|
| `content` | 본문 글 |
| `images` | 본문 이미지 주소 목록 |
| `attachments` | 첨부파일 이름 목록 (파일은 원문 링크에서 받기) |
| `documents` | 제출 서류 목록 (LLM) |
| `fetched_at` | 수집 시각 |

### 로그인과 사용자 설정

로그인 상태는 **세션 쿠키**로 유지됩니다. 화면은 Vite proxy로 `/api`를 부르면 쿠키가 자동으로 오갑니다. `.env`에 `SECRET_KEY`를 꼭 넣어 주세요 (없으면 서버를 다시 켤 때마다 모두 로그아웃됨).

| 주소 | 보내는 값 | 내용 |
|---|---|---|
| `POST /api/auth/signup` | `{"email", "password", "name"}` | 회원가입 후 바로 로그인. 비밀번호 8자 이상. 이메일 중복이면 409 |
| `POST /api/auth/login` | `{"email", "password"}` | 로그인. 틀리면 401 |
| `POST /api/auth/logout` | | 로그아웃 |
| `GET /api/me` | | 내 정보 (로그인 안 했으면 401) |
| `PATCH /api/me` | `{"name"?, "notify_on"?, "remind_days"?}` | 이름, 이메일 알림 켜기·끄기, 마감 알림 날짜 |
| `GET /api/me/keywords` | | 내 키워드 |
| `PUT /api/me/keywords` | `{"keywords": ["장학금", "인턴"]}` | 키워드 전체 바꾸기 (설정 화면 저장용) |
| `POST /api/me/keywords` | `{"word": "AI"}` | 키워드 하나 추가 |
| `DELETE /api/me/keywords/<키워드>` | | 키워드 하나 삭제 |
| `GET /api/me/categories` | | 구독 분류와 고를 수 있는 분류 목록(`available`) |
| `PUT /api/me/categories` | `{"categories": ["장학", "취업·인턴"]}` | 구독 분류 전체 바꾸기. 8개 세부 분류만 가능 |
| `GET /api/me/saved` | | 저장한 공지 목록 |
| `PUT /api/me/saved/<공지 id>` | | 공지 저장 |
| `DELETE /api/me/saved/<공지 id>` | | 저장 해제 |

내 정보 응답:

```json
{"id": 1, "email": "a@x.com", "name": "김문수", "notify_on": true, "created_at": "2026-11-27 10:32:46",
 "keywords": ["장학금", "AI"], "categories": ["장학", "취업·인턴"], "remind_days": [3, 1]}
```

- `remind_days`: 저장한 공지의 마감 며칠 전에 메일을 받을지. `0`은 마감 당일, `[]`이면 받지 않음. 0~14 정수, 3개까지. 큰 수부터 정렬되고 중복은 지워집니다. 예: `PATCH /api/me {"remind_days": [7, 1]}`

- 이메일은 소문자로 바꿔 저장합니다. 비밀번호는 해시(scrypt)로만 저장되고 응답에 나가지 않습니다.
- 로그인 실패 문구는 "이메일이 없음"과 "비밀번호 틀림"을 구분하지 않습니다 (가입 여부 노출 방지).
- 오류 응답은 모두 `{"error": "안내 문구"}` 형태라 화면에 그대로 보여주면 됩니다.

### 화면에서 호출하기

React 개발 서버(`http://localhost:5173`)에서 오는 요청은 허용되어 있습니다.

```js
const res = await fetch("http://127.0.0.1:5000/api/notices?page=1");
const data = await res.json();
```

## 진행 상황

- [x] Flask 서버 뼈대, 공지 목록·상세·분류 API
- [x] 10분마다 자동 수집, 첫 수집은 최근 365일 기간 수집, 알림 제외
- [x] 새 공지 LLM 요약·분류 연결 (`summarizer.py`)
- [x] 로그인·내 정보·키워드·구독 분류·저장한 공지 API (`auth.py`)
- [x] 이메일 만들기·보내기, 키워드 대조 (`mailer.py`)
- [x] 알림 흐름 (`notifier.py`): 키워드·분류 대조, 발송, 재시도, 중복 방지
- [x] 알림 흐름 실제 동작 (DB 사용자 함수 연결)
- [x] 시연용 공지 넣기·지우기 (`demo.py`)
- [x] 저장한 공지 마감 알림, 사용자별 알림 날짜 (`reminder.py`)
