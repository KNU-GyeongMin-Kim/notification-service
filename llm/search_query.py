import json
from urllib.request import Request, urlopen
from llm.ollama_test import CATEGORIES, MODEL, OLLAMA_URL

def parse_query(text):
    prompt = f"""학교 공지 검색 질문을 분석해 JSON으로 바꿔라.

category: {", ".join(CATEGORIES)} 중 질문이 분명히 가리키는 하나. 아니면 null
keywords: 공지 제목·본문에서 찾을 핵심 단어 1~4개. 조사, "알려줘", "공지" 같은 말은 빼고, 동의어는 함께 넣는다
recent_days: "최근", "이번 달" 같은 표현이 있으면 일수(정수), 없으면 null

예시:
- "장학금 신청 언제까지야?" → {{"category":"장학","keywords":["장학금","장학","신청"],"recent_days":null}}
- "이번 달 인턴 모집" → {{"category":"취업·인턴","keywords":["인턴","모집"],"recent_days":30}}

JSON 객체만 반환하세요.
질문: {text}"""
    payload = json.dumps({
        "model": MODEL, "stream": False, "think": False, "format": "json",
        "options": {"temperature": 0, "num_predict": 120},
        "messages": [{"role": "user", "content": prompt}],
    }).encode("utf-8")
    req = Request(OLLAMA_URL, data=payload, headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(req, timeout=20) as resp:   # 검색은 오래 기다리면 안 되므로 짧게
        out = json.loads(json.loads(resp.read())["message"]["content"])
    return {
        "category": out.get("category") if out.get("category") in CATEGORIES else None,
        "keywords": [k for k in out.get("keywords", []) if isinstance(k, str)][:6],
        "recent_days": out.get("recent_days") if isinstance(out.get("recent_days"), int) else None,
    }
