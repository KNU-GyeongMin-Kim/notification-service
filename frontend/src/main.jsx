import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Bell, Monitor, Bookmark, BookmarkCheck, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, GraduationCap, LogIn, LogOut, Menu, Search, Sparkles, X } from 'lucide-react';
import './styles.css';
import { api, fetchNotices, fetchRecentNotices, searchNotices } from './api';

const primaryCategories = ['\uC804\uCCB4', '\uC77C\uBC18\uACF5\uC9C0', '\uD559\uC0AC', '\uC7A5\uD559', '\uC2EC\uCEF4', '\uCCA8\uCEF4', '\uC778\uCEF4', '\uAE00\uC19D', '\uD50C\uC19D[\uAD6C.\uC2EC\uCEF4]', 'ICT\uC735\uD569[\uD559\uBD80]'];
const detailCategories = ['\uCDE8\uC5C5\u00B7\uC778\uD134', '\uC5F0\uAD6C', '\uD589\uC0AC\u00B7\uD504\uB85C\uADF8\uB7A8', '\uD574\uC678\u00B7\uAD50\uB958', '\uC77C\uBC18', '\uD559\uC0AC', '\uC7A5\uD559', '\uACF5\uBAA8\uC804\u00B7\uB300\uD68C'];
const allCategories = primaryCategories[0];
const StoreContext = createContext(null);
const useStore = () => useContext(StoreContext);
const formatDate = (value) => value?.slice(0, 10).replaceAll('-', '. ') || '';
const dateValue = (value) => Date.parse(value?.replace(' ', 'T')) || 0;
const koreaDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });
const sortOptions = [['recent', '최신순'], ['oldest', '오래된순'], ['deadline', '마감 임박순']];

function compareDeadlines(a, b, today) {
  if (!a || !b) return Number(Boolean(b)) - Number(Boolean(a));
  const aClosed = a < today;
  const bClosed = b < today;
  if (aClosed !== bClosed) return aClosed ? 1 : -1;
  return aClosed ? b.localeCompare(a) : a.localeCompare(b);
}

function Deadline({ value }) {
  if (!value) return null;
  return <span className="deadline"><Clock3 size={14} aria-hidden="true" /> 마감일 <time dateTime={value}>{formatDate(value)}</time></span>;
}
const summaryText = (notice) => notice.summary || ({
  pending: 'AI 요약을 준비하고 있어요.',
  failed: 'AI 요약을 불러올 수 없어요. 원문을 확인해 주세요.',
  skipped: '원문 게시판에서 내용을 확인해 주세요.',
}[notice.summary_status] || 'AI 요약이 아직 없어요.');

function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function useRequest(key, load, { enabled = true, refresh = false } = {}) {
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function run() {
      if (pending) return;
      pending = true;
      try {
        const data = await loadRef.current(controller.signal);
        if (!controller.signal.aborted) setState({ key, attempt, data });
      } catch (error) {
        if (!controller.signal.aborted) {
          setState((old) => ({ key, attempt, data: old?.key === key ? old.data : undefined, error }));
        }
      } finally { pending = false; }
    }
    run();
    const timer = refresh ? window.setInterval(run, 60000) : null;
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [key, attempt, enabled, refresh]);

  const current = enabled && state?.key === key && state.attempt === attempt ? state : null;
  const update = (change) => setState((old) =>
    old?.key === key && old.attempt === attempt && old.data ? { ...old, data: change(old.data) } : old);
  return { ...current, loading: enabled && !current, retry: () => setAttempt((value) => value + 1), update };
}

function RequestStatus({ request, loadingText = '불러오는 중이에요…' }) {
  if (request.loading) return <p className="loading-route" role="status">{loadingText}</p>;
  if (!request.error) return null;
  return <div className="request-error"><p role="alert">{request.error.message}</p><button type="button" className="button button-outline" onClick={request.retry}>다시 시도</button></div>;
}

function StoreProvider({ children }) {
  const [authOverride, setAuthOverride] = useState(undefined);
  const session = useRequest('session', async (signal) => {
    try { return await api('/me', { signal }); }
    catch (error) { if (error.status === 401) return null; throw error; }
  }, { enabled: authOverride === undefined });
  const user = authOverride === undefined ? session.data ?? null : authOverride;
  const [guestSaved, setGuestSaved] = useState(() => readLocal('moabom-saved', []));
  const [savedVersion, setSavedVersion] = useState(0);
  const accountSaved = useRequest(`saved:${user?.id}:${savedVersion}`,
    (signal) => api('/me/saved', { signal }), { enabled: Boolean(user) });
  const [savedPending, setSavedPending] = useState([]);
  const mutating = useRef(new Set());
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  const [read, setRead] = useState(() => readLocal('moabom-read', []));
  const [localPrefs, setLocalPrefs] = useState(() => {
    const old = readLocal('moabom-prefs', {});
    return { channels: (old.channels ?? ['앱']).filter((channel) => channel !== '이메일'), deadline: old.deadline ?? true };
  });
  const latest = useRequest('latest', (signal) => fetchNotices({ page: 1, size: 4, signal }), { refresh: true });
  const [toast, setToast] = useState('');
  const toastTimer = useRef();
  useEffect(() => {
    localStorage.removeItem('moabom-user');
    localStorage.removeItem('moabom-accounts');
  }, []);
  useEffect(() => { localStorage.setItem('moabom-saved', JSON.stringify(guestSaved)); }, [guestSaved]);
  useEffect(() => { localStorage.setItem('moabom-read', JSON.stringify(read)); }, [read]);
  useEffect(() => { localStorage.setItem('moabom-prefs', JSON.stringify(localPrefs)); }, [localPrefs]);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const notify = (message) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  };
  const setUser = (next) => {
    setAuthOverride(next);
    setSavedVersion((version) => version + 1);
  };
  const updateUser = (changes) => setAuthOverride((current) => {
    const active = current === undefined ? session.data : current;
    return active?.id === user?.id ? { ...active, ...changes } : active;
  });
  const logout = async () => {
    if (logoutPending.current) return false;
    logoutPending.current = true;
    setLoggingOut(true);
    try {
      await api('/auth/logout', { method: 'POST' });
      setUser(null);
      notify('로그아웃했어요.');
      return true;
    } catch (error) {
      if (error.status === 401) { setUser(null); return true; }
      notify(error.message);
      return false;
    } finally {
      logoutPending.current = false;
      setLoggingOut(false);
    }
  };
  const saved = user ? (accountSaved.data?.items ?? []).map((notice) => notice.id) : guestSaved;
  const toggleSaved = async (notice) => {
    const { id } = notice;
    if (session.loading || session.error) return;
    if (!user) {
      setGuestSaved((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);
      return;
    }
    if (!accountSaved.data || mutating.current.has(id)) return;
    mutating.current.add(id);
    setSavedPending((items) => [...items, id]);
    try {
      const result = await api(`/me/saved/${id}`, { method: saved.includes(id) ? 'DELETE' : 'PUT' });
      accountSaved.update((data) => {
        const items = data.items.filter((item) => item.id !== id);
        return { ...data, items: result.saved ? [notice, ...items] : items };
      });
    } catch (error) {
      if (error.status === 401) setUser(null);
      notify(error.message);
    } finally {
      mutating.current.delete(id);
      setSavedPending((items) => items.filter((item) => item !== id));
    }
  };
  const saveDisabled = (id) => session.loading || Boolean(session.error) || savedPending.includes(id) || Boolean(user && !accountSaved.data);
  const markRead = (id) => setRead((items) => items.includes(id) ? items : [...items, id]);
  return <StoreContext.Provider value={{
    user, setUser, updateUser, logout, loggingOut, session, saved, accountSaved, saveDisabled, toggleSaved, read, markRead,
    localPrefs, setLocalPrefs, latest, notify, toast,
  }}>{children}</StoreContext.Provider>;
}

function App() {
  return <BrowserRouter><StoreProvider><AppShell /></StoreProvider></BrowserRouter>;
}

function AppShell() {
  const { user, read, toast, latest, session, logout, loggingOut } = useStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }, [location.pathname]);
  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner">
      <Link to="/" className="brand"><span className="brand-mark"><GraduationCap size={22} /></span><span>모아봄<span className="brand-dot">.</span></span></Link>
      <nav className={`main-nav ${menuOpen ? 'open' : ''}`} aria-label="주 메뉴">
        <NavLink to="/" end>홈</NavLink><NavLink to="/notices">공지사항</NavLink>
        <NavLink to={user ? '/settings' : '/login'}>알림 설정</NavLink>
      </nav>
      <div className="header-actions">
        <div className="notification-wrap"><button className="icon-button notification-button" onClick={() => setNotificationsOpen((v) => !v)} aria-label="알림 목록" aria-expanded={notificationsOpen}>
          <Bell size={19} />{latest.data?.items.some((notice) => !read.includes(notice.id)) && <span className="notification-dot" />}
        </button>{notificationsOpen && <NotificationPopover onClose={() => setNotificationsOpen(false)} />}</div>
        {user ? <Link to="/settings" className="user-chip"><span className="avatar">{user.name?.slice(0, 1) || '원'}</span><span className="user-name">{user.name}님</span></Link> : <Link to="/login" className="button button-primary header-login"><LogIn size={16} /> 로그인</Link>}
        {user && <button type="button" className="icon-button" aria-label="로그아웃" title="로그아웃" disabled={loggingOut} onClick={async () => { if (await logout()) navigate('/'); }}><LogOut size={17} /></button>}
        <button className="icon-button menu-toggle" onClick={() => setMenuOpen((v) => !v)} aria-label="메뉴 열기">{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
      </div>
    </div></header>
    <main className="main-content">{session.error && <RequestStatus request={session} />}<Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/notices" element={<NoticeListPage />} />
      <Route path="/notices/:id" element={<NoticeDetailPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes></main>
    <Footer />
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

function NotificationPopover({ onClose }) {
  const { read, markRead, latest } = useStore();
  const navigate = useNavigate();
  const items = latest.data?.items ?? [];
  return <div className="notification-popover"><div className="notification-popover-head"><div><b>알림</b><span>{items.filter((n) => !read.includes(n.id)).length}개의 새 소식</span></div><button onClick={() => items.forEach((n) => markRead(n.id))}>모두 읽음</button></div>{!items.length && (latest.loading || latest.error ? <RequestStatus request={latest} /> : <p>새 공지가 없어요.</p>)}{items.map((notice) => <button className={`notification-item ${read.includes(notice.id) ? 'is-read' : ''}`} key={notice.id} onClick={() => { markRead(notice.id); onClose(); navigate(`/notices/${notice.id}`); }}><span className={`notification-item-icon blue`}><Bell size={14} /></span><span className="notification-item-copy"><b>{notice.title}</b><small>{notice.board_category} · {formatDate(notice.date)}</small></span>{!read.includes(notice.id) && <i />}</button>)}<Link to="/notices" className="notification-all" onClick={onClose}>공지사항 전체 보기 <ChevronRight size={13} /></Link></div>;
}

function Footer() {
  return <footer className="footer"><div className="footer-inner"><Link to="/" className="brand footer-brand"><span className="brand-mark"><GraduationCap size={19} /></span><span>모아봄<span className="brand-dot">.</span></span></Link><p>학교 소식, 한눈에 모아봄.</p><span className="copyright">© 2026 모아봄. 학생들의 더 나은 캠퍼스 생활을 위해.</span></div></footer>;
}

function Eyebrow({ children }) { return <div className="eyebrow"><span className="eyebrow-line" />{children}</div>; }
function SectionHeading({ eyebrow, title, description, action }) { return <div className="section-heading"><div><Eyebrow>{eyebrow}</Eyebrow><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>; }
function NoticeCard({ notice, compact = false }) {
  const { saved, toggleSaved, saveDisabled } = useStore();
  const navigate = useNavigate();
  return <article className={`notice-card ${compact ? 'compact' : ''}`} onClick={(event) => { if (event.target.closest('a, button')) return; navigate(`/notices/${notice.id}`); }}>
    <div className="card-topline"><span className={`category-pill blue`}>{notice.board_category || '공지'}</span><span className="card-date">{formatDate(notice.date)}</span></div>
    <Link className="card-title" to={`/notices/${notice.id}`}>{notice.title}</Link>
    <p className="card-summary">{summaryText(notice)}</p>
    <div className="card-bottom">
      <span className="source-name">{notice.category}{notice.has_attachments && `${notice.category ? ' · ' : ''}첨부파일 있음`}</span>
      <div className="card-meta">
        <Deadline value={notice.deadline} />
        <button type="button" className={`save-button ${saved.includes(notice.id) ? 'is-saved' : ''}`} disabled={saveDisabled(notice.id)} aria-pressed={saved.includes(notice.id)} onClick={() => toggleSaved(notice)} aria-label={saved.includes(notice.id) ? '저장 취소' : '공지 저장'}>
          {saved.includes(notice.id) ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
        </button>
      </div>
    </div>
  </article>;
}

function HomePage() {
  const { user, latest } = useStore();
  const recent = latest.data?.items ?? [];
  return <>
    <section className="hero">
      <div className="hero-inner">
        <div className="hero-copy">
          <h1>학교 소식,<br /><span>한눈에 모아봄.</span></h1>
          <p>흩어져 있던 학과 공지사항을 한곳에 모았어요.</p>
          <div className="hero-actions"><Link to="/notices" className="button button-dark">공지사항 둘러보기 <ChevronRight size={17} /></Link><Link to={user ? '/settings' : '/login'} className="button button-plain">알림 설정하기 <Bell size={16} /></Link></div>
        </div>
        <div className="hero-visual">
          <div className="hero-board">
            <div className="board-section-head"><strong>최근 올라온 공지</strong><Link to="/notices">전체 보기 <ChevronRight size={13} /></Link></div>
            {recent.length ? recent.slice(0, 2).map((notice) => (
              <Link to={`/notices/${notice.id}`} className="board-notice" key={notice.id}>
                <span className="board-icon blue"><CalendarDays size={15} /></span>
                <span className="board-notice-copy"><b>{notice.title}</b><small>{notice.board_category} · {formatDate(notice.date)}</small></span>
                <ChevronRight size={16} className="board-chevron" />
              </Link>
            )) : latest.data ? <p>등록된 공지가 없어요.</p> : <RequestStatus request={latest} />}
          </div>
        </div>
      </div>
    </section>
    {recent.length > 0 && <section className="content-section home-notices"><div className="content-wrap"><SectionHeading eyebrow="LATEST NOTICES" title="최신 공지" action={<Link className="text-link" to="/notices">공지 전체 보기 <ChevronRight size={15} /></Link>} /><div className="notice-grid three-col">{recent.slice(0, 3).map((notice) => <NoticeCard key={notice.id} notice={notice} compact />)}</div></div></section>}
    <section className="feature-strip"><div className="content-wrap feature-inner"><span className="feature-sparkle"><Sparkles size={23} /></span><div><strong>필요한 소식만, 놓치지 않도록</strong><p>관심 키워드를 설정하면 새로운 공지를 바로 알려드려요.</p></div><Link to={user ? '/settings' : '/login'} className="button button-white">내 알림 설정하기 <ChevronRight size={16} /></Link></div></section>
  </>;
}

function NoticeListPage() {
  const [board, setBoard] = useState(allCategories);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [page, setPage] = useState(1);
  const [selectedSort, setSelectedSort] = useState(null);
  const { saved, user, session, accountSaved, latest } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const showSaved = searchParams.get('filter') === 'saved';
  const pageSize = 6;
  const searching = Boolean(query) && !showSaved;
  const sort = selectedSort ?? (searching ? 'relevance' : 'recent');
  const sortChoices = searching ? [['relevance', '관련도순'], ...sortOptions] : sortOptions;
  const recentSubset = !searching && sort !== 'recent';
  const localPaging = showSaved || searching || recentSubset;
  const filters = { board: board === allCategories ? '' : board, category };
  const categories = useRequest('categories', (signal) => api('/categories', { signal }), { refresh: true });
  const request = useRequest(JSON.stringify([filters, recentSubset, recentSubset ? 1 : page]), async (signal) => {
    if (recentSubset) return { items: await fetchRecentNotices({ ...filters, signal }) };
    return fetchNotices({ ...filters, page, size: pageSize, signal });
  }, { enabled: !showSaved && !searching, refresh: true });
  const searchRequest = useRequest(query, (signal) => searchNotices(query, signal), { enabled: searching });
  const guestRequest = useRequest(`guest:${saved.join(',')}`, async (signal) => {
    const items = await Promise.all(saved.map(async (id) => {
      try { return await api(`/notices/${id}`, { signal }); }
      catch (error) { if (error.status === 404) return null; throw error; }
    }));
    return { items: items.filter(Boolean) };
  }, { enabled: showSaved && !user && !session.loading && !session.error });

  const savedRequest = user ? accountSaved : session.loading || session.error ? session : guestRequest;
  const activeRequest = showSaved ? savedRequest : searching ? searchRequest : request;
  const source = activeRequest.data?.items;
  const searchTerm = query.toLowerCase();
  const today = koreaDate.format(new Date());
  const filtered = localPaging ? (source ?? []).filter((notice) =>
    (!filters.board || notice.board_category === filters.board)
    && (!category || notice.category === category)
    && (!showSaved || !searchTerm || [notice.title, notice.summary, notice.board_category, notice.category].some((value) => value?.toLowerCase().includes(searchTerm)))
  ) : [];
  if (localPaging && sort !== 'relevance') filtered.sort((a, b) => {
    if (sort === 'deadline') {
      const order = compareDeadlines(a.deadline, b.deadline, today);
      if (order) return order;
    }
    return (sort === 'oldest' ? 1 : -1) * (dateValue(a.date) - dateValue(b.date));
  });
  const total = localPaging ? filtered.length : request.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const items = localPaging ? filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize) : source ?? [];
  useEffect(() => {
    if (!localPaging && request.data && page > pageCount) setPage(pageCount);
  }, [localPaging, request.data, page, pageCount]);

  const clearFilters = () => {
    setDraft(''); setQuery(''); setSearchParams({}); setBoard(allCategories); setCategory(''); setPage(1);
  };
  const selectBoard = (value) => { setBoard(board === value ? allCategories : value); setPage(1); };
  const selectDetailCategory = (value) => { setCategory(category === value ? '' : value); setPage(1); };
  const search = (event) => { event.preventDefault(); setQuery(draft.trim()); setPage(1); };
  const countFor = (kind, name) => categories.data?.[kind]?.find((item) => item.name === name)?.count ?? 0;
  const boardOptions = [...new Set([...primaryCategories, ...(categories.data?.board_category ?? []).map((item) => item.name)])];

  return <div className="page-wrap list-page">
    <div className="page-intro"><Eyebrow>NOTICE BOARD</Eyebrow><h1>공지사항</h1><p>학교의 모든 소식을 한곳에서 확인해 보세요.</p></div>
    <div className="list-tools">
      <form className="search-box" onSubmit={search}><Search size={18} /><input value={draft} maxLength={100} onChange={(e) => setDraft(e.target.value)} placeholder="궁금한 공지를 검색해 보세요" aria-label="공지 검색" /><button type="submit">검색</button></form>
      <div className="list-tool-right">
        <button className={`saved-filter ${showSaved ? 'active' : ''}`} aria-pressed={showSaved} onClick={() => { setSearchParams(showSaved ? {} : { filter: 'saved' }); setPage(1); }}><Bookmark size={15} /> 저장한 공지 <span>{saved.length}</span></button>
        <div className="sort-toggle" role="group" aria-label="정렬 기준">
          {sortChoices.map(([value, label]) => <button type="button" key={value} className={sort === value ? 'active' : ''} aria-pressed={sort === value} onClick={() => { setSelectedSort(value === 'relevance' ? null : value); setPage(1); }}>{label}</button>)}
        </div>
      </div>
    </div>
    <div className="category-tabs" role="group" aria-label="기본 카테고리">
      {boardOptions.map((name) => <button type="button" key={name} aria-pressed={board === name} className={board === name ? 'active' : ''} onClick={() => selectBoard(name)}>
        {name}{categories.data && <span>{name === allCategories ? latest.data?.total : countFor('board_category', name)}</span>}
      </button>)}
    </div>
    <div className="subcategory-tabs" role="group" aria-label="세부 카테고리">
      {detailCategories.map((name) => <button type="button" key={name} aria-pressed={category === name} className={category === name ? 'active' : ''} onClick={() => selectDetailCategory(name)}>
        {name}{categories.data && <span>{countFor('category', name)}</span>}
      </button>)}
    </div>
    {categories.error && <RequestStatus request={categories} />}
    <div className="results-caption">
      <span>{showSaved ? '저장한 공지 ' : searching ? '검색 결과 (상위 100건 기준) · ' : recentSubset ? '최근 최대 300건 기준 · ' : ''}{source && <>총 <strong>{total}개</strong>의 공지</>}</span>
      {(query || showSaved || board !== allCategories || category) && <button onClick={clearFilters}>필터 지우기 <X size={13} /></button>}
    </div>
    <RequestStatus request={activeRequest} />
    {items.length > 0 && <div className="notice-grid two-col">{items.map((notice) => <NoticeCard key={notice.id} notice={notice} />)}</div>}
    {source && !total && !activeRequest.error && <div className="empty-state"><span><Search size={24} /></span><h3>{showSaved && !saved.length ? '저장한 공지가 없어요' : '조건에 맞는 공지가 없어요'}</h3><button className="button button-outline" onClick={clearFilters}>전체 공지 보기</button></div>}
    {source && pageCount > 1 && <div className="pagination">
      <button aria-label="이전 페이지" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} /></button>
      <span aria-live="polite">{currentPage} / {pageCount}</span>
      <button aria-label="다음 페이지" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} /></button>
    </div>}
  </div>;
}

function webUrl(value, base) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value, base);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function NoticeImage({ src, index, original }) {
  const [failed, setFailed] = useState(false);
  return <figure className="notice-image">
    {failed ? <p>이미지를 불러올 수 없어요. {original && <a href={original} target="_blank" rel="noreferrer">원문에서 확인</a>}</p> : <img src={src} alt={`공지 이미지 ${index + 1}`} loading="lazy" onError={() => setFailed(true)} />}
  </figure>;
}

function NoticeDetailPage() {
  const { id } = useParams();
  const validId = /^-?\d+$/.test(id);
  const { saved, toggleSaved, saveDisabled, markRead, notify } = useStore();
  const request = useRequest(id, (signal) => api(`/notices/${id}`, { signal }), { enabled: validId });
  const notice = request.data;
  const noticeId = notice?.id;
  useEffect(() => { if (noticeId !== undefined) markRead(noticeId); }, [noticeId]);
  if (!validId || request.error?.status === 404) return <NotFoundPage />;
  if (!notice) return <div className="page-wrap"><RequestStatus request={request} /></div>;

  const isSaved = saved.includes(notice.id);
  const original = webUrl(notice.url);
  const images = (notice.images ?? []).map((url) => webUrl(url, original ?? undefined)).filter(Boolean);
  const save = () => toggleSaved(notice);
  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); notify('링크를 복사했어요.'); }
    catch { notify('링크를 복사할 수 없어요. 주소창의 주소를 복사해 주세요.'); }
  };

  return <div className="page-wrap detail-page">
    <Link className="back-link" to="/notices"><ChevronLeft size={17} /> 공지사항 목록</Link>
    <article className="detail-layout">
      <div className="detail-main">
        <div className="detail-kicker"><span className="category-pill blue">{notice.board_category || '공지'}</span>{notice.category && <span>{notice.category}</span>}<i /><span>{formatDate(notice.date)}</span><Deadline value={notice.deadline} /></div>
        <h1>{notice.title}</h1>
        <div className="detail-actions">
          <button className={`button button-outline ${isSaved ? 'saved-action' : ''}`} aria-pressed={isSaved} disabled={saveDisabled(notice.id)} onClick={save}>{isSaved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}{isSaved ? '저장됨' : '공지 저장'}</button>
          <button className="button button-outline" onClick={share}><span>↗</span> 링크 공유</button>
        </div>
        <div className="detail-divider" />
        <section className="ai-summary">
          <div className="summary-heading"><span className="summary-sparkle"><Sparkles size={17} /></span><div><b>AI 핵심 요약</b></div></div>
          <p>{summaryText(notice)}</p>
          {(notice.target || notice.application_period) && <div className="summary-points">
            {notice.target && <div><span>신청 대상</span><b>{notice.target}</b></div>}
            {notice.application_period && <div><span>신청 기간</span><b>{notice.application_period}</b></div>}
          </div>}
        </section>
        <section className="original-notice">
          <div className="original-heading"><h2>공지 원문</h2></div>
          <p className="notice-content">{notice.content || (original ? '원문 게시판에서 내용을 확인해 주세요.' : '등록된 본문이 없어요.')}</p>
          {images.map((url, index) => <NoticeImage key={`${notice.id}:${url}:${index}`} src={url} index={index} original={original} />)}
          {notice.attachments?.length > 0 && <><h3>첨부파일</h3><ul>{notice.attachments.map((name, index) => <li key={index}>{name}</li>)}</ul>{original && <p>첨부파일은 원문 게시판에서 받을 수 있어요.</p>}</>}
          {notice.documents?.length > 0 && <><h3>제출 서류</h3><ul>{notice.documents.map((name, index) => <li key={index}>{name}</li>)}</ul></>}
          {original && <div className="notice-source-card"><span className="source-logo"><GraduationCap size={19} /></span><span><b>{notice.board_category || '학교 공지사항'}</b><small>학교 공식 공지사항</small></span><a href={original} target="_blank" rel="noreferrer">원문 게시판 방문 <ChevronRight size={14} /></a></div>}
        </section>
        <div className="detail-bottom"><Link to="/notices" className="button button-outline"><ChevronLeft size={15} /> 목록으로</Link><button className={`button ${isSaved ? 'button-outline saved-action' : 'button-primary'}`} disabled={saveDisabled(notice.id)} aria-pressed={isSaved} onClick={save}>{isSaved ? '관심 공지에 저장됨' : '관심 공지로 저장'} {isSaved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}</button></div>
      </div>
      <aside className="detail-aside"><div className="aside-card"><Eyebrow>NOTICE INFO</Eyebrow><h3>공지 정보</h3><dl><div><dt>기본 분류</dt><dd>{notice.board_category || '미분류'}</dd></div><div><dt>세부 분류</dt><dd>{notice.category || '미분류'}</dd></div><div><dt>게시일</dt><dd>{formatDate(notice.date)}</dd></div></dl></div></aside>
    </article>
  </div>;
}

function LoginPage() {
  const { setUser, notify, session } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showSignup, setShowSignup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) {
      setError('비밀번호를 8자 이상 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = { email: email.trim().toLowerCase(), password };
      if (showSignup) body.name = name.trim();
      const user = await api(showSignup ? '/auth/signup' : '/auth/login', { method: 'POST', body });
      setUser(user);
      notify(`${user.name}님, 반가워요!`);
      navigate(location.state?.from || '/settings', { replace: true });
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 409) setShowSignup(false);
    } finally { setBusy(false); }
  };
  return <div className="login-page"><div className="login-art"><div className="login-art-content"><Link to="/" className="brand login-brand"><span className="brand-mark"><GraduationCap size={22} /></span><span>모아봄<span className="brand-dot">.</span></span></Link><div className="login-quote"><span>“</span><h1>중요한 학교 소식,<br />놓치지 않도록.</h1><p>나에게 필요한 공지만 모아<br />편하게 받아보세요.</p></div><div className="login-illustration"><div className="ill-sun" /><div className="ill-paper"><span /><span /><span /><span /></div><div className="ill-book"><i /><i /><i /></div><div className="ill-flower">✳</div></div><div className="art-caption">학교 생활의 좋은 소식, 모아봄과 함께</div></div></div><div className="login-form-side"><div className="login-form-wrap"><div className="mobile-login-brand"><Link to="/" className="brand"><span className="brand-mark"><GraduationCap size={22} /></span><span>모아봄<span className="brand-dot">.</span></span></Link></div><Eyebrow>{showSignup ? 'JOIN MOABOM' : 'WELCOME BACK'}</Eyebrow><h2>{showSignup ? '모아봄 시작하기' : '다시 만났네요!'}</h2><p className="form-intro">{showSignup ? '간단한 정보로 계정을 만들고 소식을 모아보세요.' : '로그인하고 나에게 필요한 학교 소식을 확인해요.'}</p><form onSubmit={submit} className="auth-form">{showSignup && <label>이름<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="이름을 입력해 주세요" /></label>}<label>이메일 주소<div className="input-with-icon"><span>✉</span><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@university.ac.kr" autoComplete="email" /></div></label><label>비밀번호<div className="input-with-icon"><span>⌑</span><input required minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="비밀번호를 입력해 주세요" autoComplete={showSignup ? 'new-password' : 'current-password'} /></div></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary auth-submit" type="submit" disabled={busy || session.loading}>{showSignup ? '계정 만들기' : '로그인'} <ChevronRight size={16} /></button></form><div className="auth-switch"><span>{showSignup ? '이미 계정이 있으신가요?' : '아직 계정이 없으신가요?'}</span><button disabled={busy} onClick={() => { setShowSignup(!showSignup); setError(''); }}>{showSignup ? '로그인' : '회원가입'}</button></div><div className="login-note"><span><Check size={13} /></span>가입하면 맞춤 공지 알림을 설정할 수 있어요.</div></div></div></div>;
}

function SettingsPage() {
  const { user, session } = useStore();
  if (session.loading || session.error) return <div className="page-wrap"><RequestStatus request={session} /></div>;
  if (!user) return <LoginRedirect />;
  return <SettingsForm key={user.id} user={user} />;
}

function SettingsForm({ user }) {
  const { setUser, updateUser, localPrefs, setLocalPrefs, notify, logout, loggingOut } = useStore();
  const navigate = useNavigate();
  const subscriptions = useRequest(user.id, (signal) => api('/me/categories', { signal }));
  const [keywordDraft, setKeywordDraft] = useState('');
  const [keywords, setKeywords] = useState(user.keywords ?? []);
  const [chosenCategories, setChosenCategories] = useState(null);
  const [emailNotify, setEmailNotify] = useState(Boolean(user.notify_on));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedCategories = chosenCategories ?? subscriptions.data?.categories ?? [];
  const channels = ['앱', '이메일', '문자'];

  const addKeyword = (value) => {
    const keyword = value.trim().replace(/,$/, '');
    if (!keyword) return;
    if (keyword.length > 30 || (keywords.length >= 30 && !hasKeyword(keyword))) {
      setError('키워드는 최대 30개까지 등록할 수 있고, 한 개는 30자 이하여야 해요.');
      return;
    }
    if (!hasKeyword(keyword)) setKeywords((items) => [...items, keyword]);
    setKeywordDraft('');
    setError('');
  };
  const hasKeyword = (keyword) => keywords.some((item) => item.toLowerCase() === keyword.toLowerCase());
  const toggle = (items, value) => items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
  const toggleChannel = (channel) => {
    if (channel === '이메일') setEmailNotify((value) => !value);
    else setLocalPrefs((prefs) => ({ ...prefs, channels: toggle(prefs.channels, channel) }));
  };
  const handleError = (failure) => {
    if (failure.status === 401) setUser(null);
    else setError(failure.message);
  };
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const updates = [
      api('/me/keywords', { method: 'PUT', body: { keywords } }).then((data) => {
        setKeywords(data.keywords);
        updateUser({ keywords: data.keywords });
      }),
      api('/me', { method: 'PATCH', body: { notify_on: emailNotify } }).then((data) => {
        setEmailNotify(Boolean(data.notify_on));
        updateUser({ notify_on: data.notify_on });
      }),
    ];
    if (chosenCategories) {
      updates.push(api('/me/categories', { method: 'PUT', body: { categories: chosenCategories } })
        .then((data) => {
          setChosenCategories(data.categories);
          updateUser({ categories: data.categories });
        }));
    }
    const results = await Promise.allSettled(updates);
    const failed = results.filter((result) => result.status === 'rejected');
    setBusy(false);
    if (failed.length) handleError(failed.find((result) => result.reason.status === 401)?.reason ?? failed[0].reason);
    else notify('알림 설정을 저장했어요.');
  };

  return <div className="page-wrap settings-page">
    <div className="page-intro"><h1>알림 설정</h1><p>필요한 소식만 골라 편하게 받아보세요.</p></div>
    <div className="settings-layout">
      <aside className="settings-profile"><div className="profile-avatar">{user.name?.slice(0, 1) || '원'}</div><strong>{user.name}님</strong><span>{user.email}</span><div className="profile-divider" /><button className="logout-button" disabled={busy || loggingOut} onClick={async () => { if (await logout()) navigate('/'); }}><LogOut size={15} /> 로그아웃</button></aside>
      <form className="settings-form" onSubmit={save}>
        <fieldset className="settings-fields" disabled={busy}>
          <div className="setting-card">
            <div className="setting-card-title"><span className="setting-icon"><Bell size={18} /></span><div><h2>알림 채널</h2><p>새 공지를 받아볼 방법을 선택해 주세요.</p></div></div>
            <div className="channel-options">{channels.map((channel, index) => <label className="channel-row" key={channel}>
              <span className={`channel-symbol channel-${index}`}>{index === 0 ? <Monitor size={17} /> : index === 1 ? '✉' : '▯'}</span>
              <span className="channel-copy"><b>{channel === '앱' ? '웹 알림' : channel === '이메일' ? '이메일 알림' : '문자 알림'}</b><small>{channel === '앱' ? '이 브라우저에 설정을 저장해요' : channel === '이메일' ? user.email : '문자 알림은 추후 지원 예정이에요'}</small></span>
              <input type="checkbox" checked={channel === '이메일' ? emailNotify : localPrefs.channels.includes(channel)} onChange={() => toggleChannel(channel)} /><i className="custom-check"><Check size={12} /></i>
            </label>)}</div>
          </div>
          <div className="setting-card">
            <div className="setting-card-title"><span className="setting-icon keyword-icon"><Search size={18} /></span><div><h2>관심 키워드</h2><p>키워드가 포함된 공지가 올라오면 알려드려요.</p></div></div>
            <div className="keyword-label">
              <div className="keyword-tag-editor">
                <div className="keyword-tags">
                  {keywords.map((keyword) => <span className="keyword-tag" key={keyword}>{keyword}<button type="button" aria-label={`${keyword} 삭제`} onClick={() => setKeywords((items) => toggle(items, keyword))}><X size={14} /></button></span>)}
                  <input aria-label="알림 받을 키워드" className="keyword-tag-input" value={keywordDraft} onChange={(e) => setKeywordDraft(e.target.value)} onKeyDown={(e) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); addKeyword(keywordDraft); } }} placeholder="키워드를 입력하고 Enter를 누르세요" />
                </div>
                <button type="button" className="keyword-clear-button" disabled={!keywords.length} onClick={() => setKeywords([])}>전체 삭제</button>
              </div>
            </div>
            <div className="keyword-suggestions"><span>추천 키워드</span>{['장학금', '인턴', 'AI', '공모전'].map((keyword) => <button type="button" className={hasKeyword(keyword) ? 'selected' : ''} key={keyword} onClick={() => addKeyword(keyword)}>{keyword}{hasKeyword(keyword) && <Check size={11} />}</button>)}</div>
          </div>
          <div className="setting-card">
            <div className="setting-card-title"><span className="setting-icon"><Bell size={18} /></span><div><h2>구독 분류</h2><p>이메일로 받아볼 공지 분류를 선택해 주세요.</p></div></div>
            <RequestStatus request={subscriptions} />
            <div className="keyword-suggestions" role="group" aria-label="구독 분류">
              {subscriptions.data?.available.map((name) => <button type="button" key={name} aria-pressed={selectedCategories.includes(name)} className={selectedCategories.includes(name) ? 'selected' : ''} onClick={() => setChosenCategories(toggle(selectedCategories, name))}>{name}</button>)}
            </div>
          </div>
          <div className="setting-card deadline-setting">
            <div className="setting-card-title"><span className="setting-icon deadline-setting-icon"><Clock3 size={18} /></span><div><h2>마감 알림</h2><p>마감 알림 설정은 이 기기에 저장돼요.</p></div></div>
            <label className="switch-row"><span><b>마감 임박 알림 받기</b></span><input type="checkbox" checked={localPrefs.deadline} onChange={(event) => setLocalPrefs((prefs) => ({ ...prefs, deadline: event.target.checked }))} /><i className="switch-control" /></label>
          </div>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="settings-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? '저장 중…' : '설정 저장하기'} <Check size={15} /></button></div>
      </form>
    </div>
  </div>;
}

function LoginRedirect() { const location = useLocation(); const navigate = useNavigate(); useEffect(() => { navigate('/login', { replace: true, state: { from: location.pathname } }); }, []); return <div className="loading-route">로그인 페이지로 이동하고 있어요...</div>; }
function NotFoundPage() { return <div className="not-found"><span>404</span><h1>페이지를 찾을 수 없어요</h1><p>주소를 다시 확인하거나 홈으로 돌아가 주세요.</p><Link to="/" className="button button-primary">홈으로 돌아가기 <ChevronRight size={16} /></Link></div>; }

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
