"""Flask API 서버. 화면(React)은 이 API로 데이터를 가져간다.

API 목록은 server/README.md 참고.
"""

import logging
import mimetypes
from datetime import timedelta
from pathlib import Path

from flask import Flask, jsonify, request, send_file
from werkzeug.utils import safe_join

from database import db

from . import auth, config, jobs, notifier, reminder, summarizer

log = logging.getLogger(__name__)

# 윈도우는 레지스트리 설정에 따라 .js 를 text/plain 으로 보내기도 하는데, 그러면 브라우저가 화면 코드를 실행하지 않는다.
mimetypes.add_type("text/javascript", ".js")


def create_app():
    if config.DB_PATH:  # 지정하지 않으면 database 모듈의 기본 위치를 쓴다
        db.DB_PATH = config.DB_PATH
    db.init_db()

    app = Flask(__name__)

    # 로그인 세션 쿠키
    app.secret_key = config.SECRET_KEY
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,     # 자바스크립트가 쿠키를 읽지 못하게
        SESSION_COOKIE_SAMESITE="Lax",    # 다른 사이트에서 보낸 요청에는 쿠키가 안 붙게
        PERMANENT_SESSION_LIFETIME=timedelta(days=14),
    )
    if not config.SECRET_KEY_FROM_ENV:
        log.warning(".env 에 SECRET_KEY 가 없어 임시 값을 씁니다. 서버를 다시 켜면 모두 로그아웃됩니다.")
    app.register_blueprint(auth.bp)
    app.json.ensure_ascii = False  # 한글을 \uXXXX 로 바꾸지 않고 그대로 보낸다

    @app.after_request
    def allow_frontend(resp):
        # React 개발 서버(5173 포트)에서 이 서버(5000 포트)로 요청할 수 있게 허용
        origin = request.headers.get("Origin")
        if origin in config.CORS_ORIGINS:
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            resp.headers["Access-Control-Allow-Credentials"] = "true"
        return resp

    @app.get("/api/health")
    def health():
        _, total = db.list_notices(limit=1)
        return jsonify(
            status="ok",
            notices=total,
            summary_status=db.count_summary_status(),
            last_crawl=jobs.last_crawl,
            last_summary=summarizer.last_summary,
            last_notify=notifier.last_notify,
            last_remind=reminder.last_remind,
        )

    @app.get("/api/notices")
    def notices():
        page = max(request.args.get("page", 1, type=int), 1)
        size = min(max(request.args.get("size", config.PAGE_SIZE, type=int), 1), config.MAX_PAGE_SIZE)
        rows, total = db.list_notices(
            category=_filter_value("category"),
            board_category=_filter_value("board_category"),
            limit=size,
            offset=(page - 1) * size,
        )
        return jsonify(items=[notice_to_dict(r) for r in rows], total=total, page=page, size=size)

    @app.get("/api/notices/<int(signed=True):post_no>")  # 시연용 공지는 음수 번호
    def notice_detail(post_no):
        row = db.get_notice_by_post_no(post_no)
        if row is None:
            return jsonify(error="공지를 찾을 수 없습니다."), 404
        return jsonify(notice_to_dict(row, detail=True))

    @app.get("/api/categories")
    def categories():
        def counts(column):
            return [{"name": name, "count": cnt} for name, cnt in db.count_by_category(column)]

        return jsonify(category=counts("category"), board_category=counts("board_category"))

    @app.get("/api/search")
    def search():
        """자연어 검색 (전수민). LLM 이 질문을 분류·키워드로 바꾸고, DB 에서 점수순으로 찾는다."""
        q = (request.args.get("q") or "").strip()
        if not q:
            return jsonify(error="검색어를 입력해 주세요."), 400
        if len(q) > config.MAX_SEARCH_LENGTH:
            return jsonify(error=f"검색어는 {config.MAX_SEARCH_LENGTH}자 이하로 입력해 주세요."), 400
        size = min(max(request.args.get("size", config.PAGE_SIZE, type=int), 1), config.MAX_PAGE_SIZE)

        words = q.split()[:10]
        parsed = None
        if config.LLM_ENABLED:
            try:
                from llm.search_query import parse_query

                parsed = parse_query(q)
            except Exception as e:  # Ollama 꺼짐, 시간 초과, 형식 오류 모두 단순 검색으로 대체
                log.warning("검색어 해석 실패, 단어 검색으로 대체: %s", e)
        if not parsed or not parsed["keywords"]:  # LLM 을 안 쓰거나 키워드를 못 뽑으면 질문 단어 그대로
            parsed = {"category": (parsed or {}).get("category"), "keywords": words,
                      "recent_days": (parsed or {}).get("recent_days")}

        rows = db.search_notices(**parsed, limit=size)
        if not rows and (parsed["category"] or parsed["recent_days"]):  # LLM 이 조건을 잘못 짚은 경우 대비
            rows = db.search_notices(parsed["keywords"], None, None, size)
        if not rows and parsed["keywords"] != words:  # LLM 키워드로도 없으면 질문 단어로 한 번 더
            rows = db.search_notices(words, None, None, size)
        return jsonify(items=[notice_to_dict(r) for r in rows], total=len(rows), parsed=parsed)
    
    @app.errorhandler(404)
    def not_found(e):
        # API 주소가 아니면 빌드된 화면에서 찾는다. 라우트로 만들지 않아서 API 의 404/405 응답에 영향이 없다.
        page = _frontend_response(request.path) if request.method in ("GET", "HEAD") else None
        return page or (jsonify(error="없는 주소입니다."), 404)

    @app.errorhandler(405)
    def method_not_allowed(e):
        return jsonify(error="이 주소에서 지원하지 않는 요청 방식입니다."), 405

    return app


def _frontend_response(path):
    """빌드된 화면(frontend/dist)의 응답. 화면이 없거나 API·없는 파일 주소면 None."""
    index = config.FRONTEND_DIST / "index.html"
    if path == "/api" or path.startswith("/api/") or not index.is_file():
        return None

    name = path.lstrip("/")
    if name:
        found = safe_join(str(config.FRONTEND_DIST), name)  # 폴더 밖(../)을 가리키면 None
        if found is None:
            return None
        if Path(found).is_file() and Path(found) != index:
            # assets/ 안의 파일은 내용이 바뀌면 이름도 바뀌므로 오래 보관해도 된다
            max_age = 31536000 if name.startswith("assets/") else None
            return send_file(Path(found).resolve(), max_age=max_age)
        if name.startswith("assets/"):
            return None

    # /notices/123 처럼 React 가 처리하는 주소는 index.html 을 보낸다 (새로고침해도 화면이 나오게)
    resp = send_file(index.resolve())
    resp.headers["Cache-Control"] = "no-cache"
    return resp


def _filter_value(name):
    """목록 필터 값. 비어 있거나 '전체'면 거르지 않는다."""
    value = request.args.get(name) or None
    return None if value == "전체" else value


def notice_to_dict(row, detail=False):
    """DB 공지(dict)를 화면에 보낼 형태로 바꾼다. 공지 번호는 게시판 글번호(post_no)를 쓴다."""
    d = {
        "id": row["post_no"],
        "title": row["title"],
        "date": row["published_at"],
        "url": row["url"],
        "category": row["category"],              # 세부 분류 (AI). 요약 전에는 null
        "board_category": row["board_category"],  # 사이트 분류
        "summary": row["summary"],
        "summary_status": row["summary_status"],
        "target": row["target"],
        "application_period": row["application_period"],
        "deadline": row.get("deadline") or None,  # 마감일 'YYYY-MM-DD', 없으면 null
        "has_attachments": bool(row["attachments"]),
    }
    if detail:
        d.update(
            content=row["content"],
            images=row["images"],
            attachments=row["attachments"],
            documents=row["documents"],
            fetched_at=row["fetched_at"],
        )
    return d
