# 학과 공지사항 통합 관리 및 알림 서비스

경북대학교 컴퓨터학부 공지사항을 자동으로 모아 보여주고, 관심 키워드나 분류에 맞는 새 공지와 저장한 공지의 마감일을 이메일로 알려주는 웹 서비스입니다. 공지 요약·분류와 자연어 검색에는 Ollama 기반 LLM을 사용합니다.

## 주요 기능

- 학과 공지사항 자동 수집 및 통합 조회
- 공지 요약, 분류, 신청 기간·대상·마감일 추출
- 키워드와 구독 분류에 맞춘 새 공지 이메일 알림
- 공지 저장 및 마감일 이메일 알림
- 자연어 검색
- 회원가입, 로그인, 개인 알림 설정

## 구성

| 폴더 | 역할 |
| --- | --- |
| `frontend/` | React 웹 화면 |
| `server/` | Flask API, 스케줄러, 이메일 알림 |
| `crawler/` | 학과 게시판 공지 수집 |
| `database/` | SQLite 데이터베이스 코드 및 로컬 DB |
| `llm/` | Ollama 요약·분류·검색 기능 |

## 필요한 프로그램

- Python 3.10 이상
- Node.js와 npm
- LLM 요약·분류·검색을 사용할 경우 Ollama와 프로젝트에서 설정한 모델

## 로컬에서 실행하기

명령은 저장소 최상위 폴더에서 실행합니다.

### 1. Python 패키지 설치

```bash
python -m venv .venv
```

가상환경을 활성화합니다.

```bash
# Windows PowerShell
.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate
```

필요한 패키지를 설치합니다.

```bash
python -m pip install -r requirements.txt
```

### 2. 환경 변수 파일 준비

저장소 최상위의 `.env.example`을 복사해 `.env`를 만듭니다. 로그인 세션을 유지하려면 `SECRET_KEY`에 무작위 비밀 값을 설정하세요.

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

`.env`의 `SECRET_KEY`는 다음 명령으로 만들 수 있습니다.

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

메일을 실제 발송하려면 지메일 2단계 인증으로 만든 앱 비밀번호를 `SMTP_USER`, `SMTP_PASSWORD`에 입력하고 `MAIL_DRY_RUN=0`으로 설정합니다. 기본값 `MAIL_DRY_RUN=1`에서는 실제 메일을 보내지 않고 `server/outbox/`에 미리보기 파일을 저장합니다.

### 3. 화면 설치 및 빌드

```bash
cd frontend
npm ci
npm run build
cd ..
```

빌드된 화면은 서버가 API와 함께 제공합니다.

### 4. 서비스 실행

```bash
python -m server
```

브라우저에서 [http://127.0.0.1:5000](http://127.0.0.1:5000)을 엽니다. 서버를 처음 실행하면 데이터베이스가 준비되고 자동 수집이 시작됩니다. 신규 공지는 10분마다 확인하며, 요약과 알림 작업은 설정된 주기로 실행됩니다. 처음 DB를 채울 때는 최근 365일의 공지를 가져오므로 수집에 시간이 걸릴 수 있습니다.

화면을 개발 모드로 실행하려면 서버와 별도 터미널에서 다음 명령을 사용합니다.

```bash
# 터미널 1: API 서버 (자동 수집 끄기)
python -m server --no-scheduler

# 터미널 2
cd frontend
npm run dev
```

개발 화면은 보통 [http://localhost:5173](http://localhost:5173)에서 열립니다.

## Ollama 설정

Ollama를 실행하고 프로젝트에서 사용하는 모델을 내려받습니다. 기본 모델 이름은 `qwen3.5:9b`입니다.

```bash
ollama pull qwen3.5:9b
```

필요하면 `.env`에 `OLLAMA_URL`, `OLLAMA_MODEL`을 설정합니다. LLM 없이 API와 화면을 실행하려면 `NOTIF_LLM=0`으로 설정할 수 있습니다. 이 경우 공지 요약·분류는 동작하지 않습니다.

## 주요 명령

저장소 최상위 폴더에서 실행합니다.

| 명령 | 동작 |
| --- | --- |
| `python -m server` | API와 자동 수집·요약·알림 스케줄러 실행 |
| `python -m server --no-scheduler` | 자동 작업 없이 API 서버만 실행 |
| `python -m server --crawl-once` | 공지 수집을 한 번 실행하고 종료 |
| `python -m server --backfill 7` | 최근 7일 공지를 DB에 채우고 종료 |
| `python -m server --backfill 365` | 최근 365일 공지를 DB에 채우고 종료 |
| `python -m server --summarize` | 요약 대기 공지를 처리하고 종료 |
| `python -m server --notify` | 알림 대기 공지를 처리하고 종료 |
| `python -m server --remind` | 저장한 공지의 마감 알림을 확인하고 종료 |
| `python -m server --host 0.0.0.0` | 다른 기기에서 접속할 수 있도록 서버 실행 |

다른 기기 접속은 같은 네트워크 및 방화벽 설정이 필요합니다. 공개 네트워크에서 사용할 때는 HTTPS와 접근 제어를 포함한 배포 환경을 구성하세요.

## 데이터와 설정

- SQLite 데이터베이스: `database/notices.db`
- 로그: `logs/server.log`
- 미리보기 이메일: `server/outbox/`
- 환경 변수 예시: `.env.example`
- 서버 API 및 상세 설정: [`server/README.md`](server/README.md)
- 크롤러 설명: [`crawler/README.md`](crawler/README.md)

로컬 데이터베이스, 로그, 비밀 설정 파일은 저장소에 커밋하지 마세요. 실제 이메일 발송 전에는 미리보기 모드에서 내용을 확인하세요.

## 기술 스택

- Frontend: React, Vite, React Router
- Backend: Python, Flask, Waitress, APScheduler
- Database: SQLite
- Crawler: Requests, Beautiful Soup
- LLM: Ollama
- Notification: SMTP 이메일

## 팀원 역할

| 팀원 | 역할 |
| --- | --- |
| 김경민 | 팀장, LLM 관리, 공지 요약·분류 |
| 김문수 | 공지 크롤러, 서버, 발표 |
| 김원중 | 프론트엔드 |
| 노디르벡 | 데이터베이스 |
| 전수민 | 자연어 검색 기능, PPT 제작 |
