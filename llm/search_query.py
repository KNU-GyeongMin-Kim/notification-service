import json
from urllib.request import Request, urlopen
from llm.ollama_test import CATEGORIES, MODEL, OLLAMA_URL

def parse_query(text):
    prompt = f"""당신은 학교 공지사항 검색 시스템의 쿼리 분석기입니다.
사용자의 자연어 질문을 분석해 검색에 최적화된 JSON 객체만 반환하세요.

[필드 규칙]
1. category:
   - {", ".join(CATEGORIES)} 중 질문의 핵심 목적과 가장 명확히 일치하는 항목 1개를 선택하세요.
   - 애매하거나 여러 분야에 걸치거나 확실하지 않으면 반드시 null을 반환하세요.

2. keywords:
   - 공지 제목·본문에서 실제로 등장할 가능성이 높은 핵심 검색어 1~4개를 문자열 배열로 반환하세요.
   - 조사, 문장 어미, "알려줘", "찾아줘", "보여줘", "공지", "공지사항", "뭐있어", "어떤거", "같은", "관련", "정보", "내역" 같은 불용어는 제외하세요.
   - 구어체·비유·축약어가 나오면 학교 공지에서 실제 쓰이는 공식/표준 용어나 동의어·유의어를 함께 포함하세요.
     · 예: "교내 알바" / "학교 알바" → "근로장학", "근로", "교내근로", "조교"
     · 예: "기숙사" / "기숙사비" → "생활관", "입사", "관생"
     · 예: "학자금" / "등록금 대출" → "학자금대출", "등록금", "대출"
     · 예: "수강신청" / "수강정정" → "수강신청", "수강정정", "수강"
     · 예: "휴학" / "복학" / "자퇴" → "휴학", "복학", "학적"
   - 질문에 대상, 장소, 방식, 모집/신청/납부 같은 세부 조건이 있으면 너무 넓은 단어만 남기지 말고 조건을 좁혀주는 단어를 함께 넣으세요.
   - 검색 변별력이 높은 명사 위주로 구성하세요.

3. recent_days:
   - "최근", "요즘", "방금 올라온" → 7
   - "이번 주", "일주일" → 7
   - "이번 달", "한 달" → 30
   - "N일 이내", "N주 이내" 등 명시적 기간이 있으면 일수(정수)로 변환하세요.
   - 기간 언급이 없으면 null을 반환하세요.

[출력 형식]
- 설명이나 부가 텍스트 없이 유효한 JSON 객체만 반환하세요.

예시:
- "교내 알바같은 장학금 뭐있어?" → {{"category":"장학","keywords":["근로장학","근로","교내근로","조교"],"recent_days":null}}
- "장학금 신청 언제까지야?" → {{"category":"장학","keywords":["장학금","장학","신청"],"recent_days":null}}
- "생활관 입사 신청 언제까지야?" → {{"category":null,"keywords":["생활관","입사","신청","모집"],"recent_days":null}}
- "이번 달 인턴 모집" → {{"category":"취업·인턴","keywords":["인턴","모집"],"recent_days":30}}
- "최근 등록금 납부 고지서 언제 나오는지 알려줘" → {{"category":null,"keywords":["등록금","납부","고지서"],"recent_days":7}}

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
