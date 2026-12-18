import os
from database import db

db.DB_PATH = "test_deadline.db"
if os.path.exists(db.DB_PATH):
    os.remove(db.DB_PATH)

# 1. 새 DB에 deadline 칼럼이 생긴다
db.init_db()
conn = db.get_conn()
cols = [r["name"] for r in conn.execute("PRAGMA table_info(notices)")]
version = conn.execute("PRAGMA user_version").fetchone()[0]
conn.close()
assert "deadline" in cols
assert version == len(db.MIGRATIONS)

# 2. 두 번 실행해도 안전하다
db.init_db()

# 3. 저장과 조회: 마감일이 가까운 순, 지난 마감은 기본으로 제외
for no in (1, 2, 3, 4):
    db.add_notice({"post_no": no, "title": f"공지{no}"})
ids = {n["post_no"]: n["id"] for n in db.get_notices()}
db.set_deadline(ids[1], "2099-12-31")
db.set_deadline(ids[2], "2099-01-15")
db.set_deadline(ids[3], "2000-01-01")  # 지난 마감
# 4번 공지는 마감일 없음
assert [r["post_no"] for r in db.list_notices_with_deadline()] == [2, 1]
assert [r["post_no"] for r in db.list_notices_with_deadline(from_date="1999-01-01")] == [3, 2, 1]

# 4. 마감일 지우기
db.set_deadline(ids[2], None)
assert [r["post_no"] for r in db.list_notices_with_deadline()] == [1]

# 5. 형식이 틀리면 ValueError
try:
    db.set_deadline(ids[1], "2099/12/31")
    raise AssertionError("ValueError가 나와야 한다")
except ValueError:
    pass

print("전부 통과")