"""서버 실행 진입점. 저장소 최상위 폴더에서 실행한다.

    python -m server                 # API 서버 + 10분마다 자동 수집 (빌드한 화면이 있으면 화면도)
    python -m server --host 0.0.0.0  # 다른 컴퓨터에서도 접속할 수 있게 (.env 의 NOTIF_HOST 로도 설정)
    python -m server --no-scheduler  # API 서버만 (자동 수집 끔)
    python -m server --crawl-once    # 수집 한 번만 하고 끝냄
    python -m server --backfill 365  # 최근 365일 글을 모두 수집하고 끝냄 (이미 있는 글은 건너뜀)
    python -m server --summarize     # 요약 대기 공지를 모두 LLM 으로 요약하고 끝냄
    python -m server --notify        # 알림 대기 공지를 한 번 처리하고 끝냄
    python -m server --remind        # 마감 알림을 지금 한 번 확인하고 끝냄
"""

import argparse
import logging
import logging.handlers
import socket
import sys
from datetime import datetime

import waitress
from apscheduler.schedulers.background import BackgroundScheduler

from . import config, jobs, notifier, reminder, summarizer
from .app import create_app


def _bind(host, port):
    """포트를 먼저 차지한다. 이미 쓰는 중이면 여기서 끝낸다.

    서버가 두 개 켜지면 수집과 알림 메일도 두 번 돌기 때문에, 자동 수집을 시작하기 전에 확인한다.
    """
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if sys.platform == "win32":
        # 윈도우에서는 이 설정이 없으면 두 프로그램이 같은 포트를 함께 열 수 있다
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    else:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind((host, port))
    except OSError as e:
        sock.close()
        raise SystemExit(f"{host}:{port} 을 열 수 없습니다. 서버가 이미 켜져 있는지, 주소가 맞는지 확인해 주세요. ({e})")
    return sock


def _setup_logging():
    """로그를 화면과 파일(logs/server.log)에 같이 남긴다. 창을 닫아도 무슨 일이 있었는지 볼 수 있게."""
    fmt = logging.Formatter("%(asctime)s %(levelname)s [%(name)s] %(message)s")
    root = logging.getLogger()
    root.setLevel(logging.INFO)

    console = logging.StreamHandler()
    console.setFormatter(fmt)
    root.addHandler(console)

    try:
        config.LOG_DIR.mkdir(parents=True, exist_ok=True)
        file_handler = logging.handlers.RotatingFileHandler(
            config.LOG_DIR / "server.log",
            maxBytes=config.LOG_MAX_BYTES,
            backupCount=config.LOG_BACKUP_COUNT,
            encoding="utf-8",
        )
    except OSError as e:  # 파일을 못 만들어도 서버는 돌아가게
        root.warning("로그 파일을 만들 수 없어 화면에만 남깁니다: %s", e)
        return
    file_handler.setFormatter(fmt)
    root.addHandler(file_handler)


def main():
    parser = argparse.ArgumentParser(description="학과 공지 알림 서비스 서버")
    parser.add_argument("--no-scheduler", action="store_true", help="자동 수집을 켜지 않는다")
    parser.add_argument("--crawl-once", action="store_true", help="수집을 한 번만 하고 끝낸다")
    parser.add_argument("--backfill", type=int, metavar="DAYS", help="최근 DAYS일 글을 모두 수집하고 끝낸다")
    parser.add_argument("--summarize", action="store_true", help="요약 대기 공지를 모두 요약하고 끝낸다")
    parser.add_argument("--notify", action="store_true", help="알림 대기 공지를 한 번 처리하고 끝낸다")
    parser.add_argument("--remind", action="store_true", help="마감 알림을 지금 한 번 확인하고 끝낸다")
    parser.add_argument("--host", default=config.HOST, help="접속을 받을 주소 (기본 127.0.0.1)")
    parser.add_argument("--port", type=int, default=config.PORT)
    args = parser.parse_args()

    _setup_logging()

    app = create_app()  # DB 준비도 여기서 한다

    if args.backfill is not None:
        jobs.backfill_job(args.backfill)
        return

    if args.crawl_once:
        jobs.crawl_job()
        return

    if args.summarize:
        summarizer.summarize_all()
        return

    if args.notify:
        notifier.notify_pending()
        return

    if args.remind:
        sent, failed = reminder.remind_pending()
        logging.info("마감 알림 확인 끝: %d통 발송, %d통 실패", sent, failed)
        return

    sock = _bind(args.host, args.port)

    if not args.no_scheduler:
        scheduler = BackgroundScheduler(timezone="Asia/Seoul")
        scheduler.add_job(
            jobs.crawl_job,
            "interval",
            minutes=config.CRAWL_INTERVAL_MINUTES,
            next_run_time=datetime.now(),  # 서버를 켜자마자 한 번 수집
            max_instances=1,
            coalesce=True,
        )
        # 요약(LLM 을 끈 상태면 건너뜀)과 알림을 2분마다
        scheduler.add_job(
            jobs.summarize_job,
            "interval",
            minutes=config.SUMMARIZE_INTERVAL_MINUTES,
            max_instances=1,
            coalesce=True,
        )
        # 마감 알림: 매일 REMIND_HOUR 시부터 23시까지 매시 정각 (이미 보낸 알림은 건너뜀)
        scheduler.add_job(
            reminder.remind_pending,
            "cron",
            hour=f"{config.REMIND_HOUR}-23",
            minute=0,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=600,
        )
        scheduler.start()

    has_frontend = (config.FRONTEND_DIST / "index.html").is_file()
    logging.info("서버 시작: http://%s:%d (화면: %s)", args.host, args.port,
                 "함께 제공" if has_frontend else "빌드된 화면 없음, API 만 제공")
    # waitress: 운영용 서버. 프로세스 하나에서 여러 요청을 처리하므로 자동 수집이 두 번 돌지 않는다
    waitress.serve(app, sockets=[sock], threads=8)


if __name__ == "__main__":
    main()
