export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    throw Object.assign(new Error(data?.error || '서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'), { status: res.status });
  }
  return data;
}

export async function fetchNotices({ page, size, board, category, signal }) {
  const params = new URLSearchParams({ page, size });
  if (board) params.set('board_category', board);
  if (category) params.set('category', category);
  return api(`/notices?${params}`, { signal });
}

export function searchNotices(query, signal) {
  const params = new URLSearchParams({ q: query, size: '100' });
  return api(`/search?${params}`, { signal });
}

export async function fetchRecentNotices(filters) {
  const first = await fetchNotices({ ...filters, page: 1, size: 100 });
  const pages = Math.min(3, Math.ceil(first.total / first.size));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, index) =>
    fetchNotices({ ...filters, page: index + 2, size: 100 })));
  return [...first.items, ...rest.flatMap((page) => page.items)];
}
