"""저장한 공지의 마감이 다가오면 이메일로 알린다.

사용자마다 마감 며칠 전에 받을지 정한다 (users.remind_days, 기본 D-3과 D-1, 0 은 마감 당일).
매일 REMIND_HOUR 시부터 1시간마다 확인하고, 이미 보낸 알림은 deadline_reminders 기록으로 건너뛴다.

알림을 보낼 차례 정하기:
    남은 날이 정한 날 중 하나와 같으면 그 날의 알림을 보낸다.
    서버가 꺼져 있었거나 마감 직전에 저장해서 그 날을 놓쳤으면, 남은 날 이상인 정한 날 중 가장 가까운 것으로 한 번 보낸다.
    예) [3, 1]로 정하고 마감 2일 전에 저장: 그날 D-2 알림(D-3 차례로 기록), 다음 날 D-1 알림.
    한 공지에 대해 한 번 확인할 때 최대 한 통만 보낸다.

- 알림을 끈 사용자(notify_on = 0)와 마감 알림 날짜를 비운 사용자에게는 보내지 않는다.
- 메일이 실패하면 기록하지 않으므로 다음 확인 때 다시 보낸다. 마감일이 지나면 더 보내지 않는다.

시험 (저장소 최상위 폴더에서):
    python -m server --remind     # 시각과 상관없이 지금 한 번 확인
"""

import logging
import threading
from datetime import date, datetime

from database import db

from .mailer import Mailer, build_deadline_email, d_day

log = logging.getLogger(__name__)

_lock = threading.Lock()

last_remind = {"started_at": None, "finished_at": None, "sent": 0, "failed": 0, "error": None}


def due_reminder(days_left, remind_days):
    """지금 보낼 차례인 '정한 날'. 보낼 차례가 아니면 None.

    남은 날 이상인 정한 날 중 가장 작은 것. 예) remind_days [3, 1]: 남은 날 3, 2 -> 3, 1, 0 -> 1, 5 -> None
    """
    if days_left < 0:
        return None
    candidates = [d for d in remind_days if d >= days_left]
    return min(candidates) if candidates else None


def remind_pending(today=None):
    """마감 알림을 보낸다. (보낸 메일 수, 실패한 메일 수)를 돌려준다."""
    if not _lock.acquire(blocking=False):
        return 0, 0
    try:
        today = today or date.today()
        due = []
        for item in db.get_reminder_candidates(today.isoformat()):
            days_left = (date.fromisoformat(item["deadline"]) - today).days
            days_before = due_reminder(days_left, item["remind_days"])
            if days_before is None or db.reminder_sent(item["user_id"], item["id"], days_before):
                continue
            due.append((item, days_left, days_before))
        if not due:
            return 0, 0

        last_remind.update(started_at=_now(), finished_at=None, sent=0, failed=0, error=None)
        sent = failed = 0
        try:
            with Mailer() as mailer:
                for item, days_left, days_before in due:
                    msg = build_deadline_email(item, item["user_email"], days_left)
                    if mailer.send(msg):
                        db.log_reminder(item["user_id"], item["id"], days_before)
                        sent += 1
                    else:
                        failed += 1
        except Exception as e:  # 메일 서버 연결 실패: 기록하지 않았으므로 다음 확인 때 다시
            last_remind.update(finished_at=_now(), error=f"메일 서버 연결 실패: {e}")
            log.error("메일 서버에 연결할 수 없어 마감 알림을 다음 차례로 미룹니다: %s", e)
            return sent, failed

        last_remind.update(finished_at=_now(), sent=sent, failed=failed)
        log.info("마감 알림: %d통 발송, %d통 실패 (%s)", sent, failed,
                 ", ".join(f"[{i['post_no']}] {d_day(left)}" for i, left, _ in due))
        return sent, failed
    finally:
        _lock.release()


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
