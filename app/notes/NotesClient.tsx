'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Logo } from '@/components';
import { AiFail, askAi, growPrompt, recPrompt, scenesOf, type Body, type Cat, type Char, type Idea, type Rec } from './ai';

const LS = 'wcs-ideas';
const HANDOFF = 'wcs-idea-handoff';
const VIEW = 'wcs-notes-view';
const SIZES = [4, 8, 16, 24];
const ASKS = ['빈 곳 채우기', '더 재밌게', '반전 넣기', '더 다이나믹하게', '더 짧게', '더 찡하게'];
const COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#64748b'];
const SORTS: [string, string][] = [['upd', '수정일 최신순'], ['new', '만든 날 최신순'], ['title', '제목순'], ['manual', '직접 정렬']];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const readLocal = (): Idea[] => { try { const v = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeLocal = (v: Idea[]) => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch { /* 저장 공간 없음 */ } };
const isCats = (x: Idea) => x.body?.kind === 'cats';
const atOf = (x: Idea) => x.body.at || Date.parse(x.updated_at || x.created_at || '') || 0;
const madeOf = (x: Idea) => Date.parse(x.created_at || '') || x.body.at || 0;
const when = (t: number) => { if (!t) return ''; const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : `${d.getFullYear() !== n.getFullYear() ? `${d.getFullYear()}. ` : ''}${d.getMonth() + 1}. ${d.getDate()}.`; };
const bodyText = (b: Body) => [b.line, b.logline && b.logline !== b.line ? b.logline : ''].filter(Boolean).join('\n');


/* 아이콘 — Lucide 모양 그대로 */
const PATHS: Record<string, string> = {
  pin: '<line x1="12" x2="12" y1="17" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
  max: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
  min: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  read: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
};
function Ic({ n, size = 16, fill = false }: { n: string; size?: number; fill?: boolean }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: PATHS[n] }} />;
}

type Filter = 'all' | 'star' | 'made' | 'none' | `cat:${string}`;

/* ───────── 화면 ───────── */
export default function NotesClient() {
  const [mode, setMode] = useState<'loading' | 'cloud' | 'local'>('loading');
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [msg, setMsg] = useState('');
  const [line, setLine] = useState('');
  const [topic, setTopic] = useState('');
  const [recs, setRecs] = useState<Rec[]>([]);
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('upd');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [open, setOpen] = useState<string | null>(null);   // 그리드: 띄운 창 · 리스트: 오른쪽에 보이는 것
  const [newCat, setNewCat] = useState<string | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [saving, setSaving] = useState<'' | 'wait' | 'ok' | 'bad'>('');
  const dirty = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const ideasRef = useRef(ideas); ideasRef.current = ideas;
  const toastT = useRef<number | undefined>(undefined);
  const say = useCallback((m: string) => { setMsg(m); window.clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setMsg(''), 3800); }, []);

  useEffect(() => {
    try { const v = localStorage.getItem(VIEW); if (v) { const o = JSON.parse(v); if (o.view) setView(o.view); if (o.sort) setSort(o.sort); } } catch { /* 처음 */ }
    const m = window.matchMedia('(max-width: 760px)'); const f = () => setNarrow(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f);
  }, []);
  useEffect(() => { try { localStorage.setItem(VIEW, JSON.stringify({ view, sort })); } catch { /* 무시 */ } }, [view, sort]);

  /* 불러오기 — 로그인했으면 계정에서, 아니면 이 브라우저에서. 로그인 전에 적어 둔 건 로그인하면 계정으로 올려요 */
  useEffect(() => {
    (async () => {
      const local = readLocal();
      try {
        const me = await fetch('/api/me', { cache: 'no-store' });
        const mj = me.ok ? await me.json() : null;
        if (mj?.mode === 'cloud') {
          const r = await fetch('/api/ideas', { cache: 'no-store' });
          const j = await r.json();
          if (!r.ok) throw new Error(j.message);
          let list: Idea[] = j.ideas || [];
          const add = local.filter((x) => !list.some((y) => y.id === x.id) && !(isCats(x) && list.some(isCats)));
          if (add.length) {
            const up = await fetch('/api/ideas', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ideas: add }) });
            if (up.ok) { list = [...list, ...add]; localStorage.removeItem(LS); }
          }
          setIdeas(list); setMode('cloud'); return;
        }
      } catch { /* 계정 쪽을 못 읽으면 이 브라우저 것으로 */ }
      setIdeas(local); setMode('local');
    })();
  }, []);

  /* 저장 — 바뀐 것만 모아 0.7초 뒤에 */
  const flush = useCallback(async () => {
    if (modeRef.current !== 'cloud') { writeLocal(ideasRef.current); dirty.current.clear(); setSaving('ok'); return; }
    const ids = [...dirty.current]; dirty.current.clear();
    const rows = ideasRef.current.filter((x) => ids.includes(x.id));
    if (!rows.length) { setSaving('ok'); return; }
    const r = await fetch('/api/ideas', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ideas: rows }) }).catch(() => null);
    if (!r || !r.ok) { ids.forEach((i) => dirty.current.add(i)); setSaving('bad'); say('저장하지 못했어요 · 연결을 확인해 주세요'); } else setSaving('ok');
  }, [say]);
  const touch = useCallback((ids: string[]) => { ids.forEach((i) => dirty.current.add(i)); setSaving('wait'); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 700); }, [flush]);
  useEffect(() => { const f = () => { if (dirty.current.size) flush(); }; window.addEventListener('pagehide', f); return () => window.removeEventListener('pagehide', f); }, [flush]);

  const patch = useCallback((id: string, fn: (x: Idea) => Idea, keepTime = false) => {
    setIdeas((L) => L.map((x) => { if (x.id !== id) return x; const y = fn(x); return keepTime ? y : { ...y, body: { ...y.body, at: Date.now() } }; }));
    touch([id]);
  }, [touch]);

  /* 카테고리 — 숨은 줄 하나에 목록을 담아 같이 저장해요 */
  const catRow = ideas.find(isCats);
  const cats: Cat[] = catRow?.body.cats || [];
  const setCats = (fn: (c: Cat[]) => Cat[]) => {
    if (catRow) patch(catRow.id, (x) => ({ ...x, body: { ...x.body, cats: fn(x.body.cats || []) } }), true);
    else { const row: Idea = { id: 'cats-' + uid(), title: '', body: { kind: 'cats', cats: fn([]) }, star: false, grp: '', sort: -1e9 }; setIdeas((L) => [row, ...L]); touch([row.id]); }
  };
  const catColor = (name: string) => cats.find((c) => c.name === name)?.color || '#94a3b8';
  const addCat = (name: string) => {
    const n = name.trim().slice(0, 20);
    if (!n) return; if (cats.some((c) => c.name === n)) { say('같은 이름의 카테고리가 있어요'); return; }
    setCats((c) => [...c, { name: n, color: COLORS[c.length % COLORS.length] }]); setFilter(`cat:${n}`);
  };
  const renameCat = (old: string) => {
    const n = (window.prompt('카테고리 이름을 바꿔요', old) || '').trim().slice(0, 20);
    if (!n || n === old) return; if (cats.some((c) => c.name === n)) { say('같은 이름의 카테고리가 있어요'); return; }
    setCats((c) => c.map((x) => (x.name === old ? { ...x, name: n } : x)));
    const ids = ideas.filter((x) => x.grp === old).map((x) => x.id);
    setIdeas((L) => L.map((x) => (x.grp === old ? { ...x, grp: n } : x))); touch(ids);
    if (filter === `cat:${old}`) setFilter(`cat:${n}`);
  };
  const removeCat = (name: string) => {
    const n = ideas.filter((x) => x.grp === name).length;
    if (!window.confirm(`「${name}」 카테고리를 지울까요?${n ? `\n안에 있던 아이디어 ${n}개는 지워지지 않고 「카테고리 없음」으로 옮겨져요.` : ''}`)) return;
    setCats((c) => c.filter((x) => x.name !== name));
    const ids = ideas.filter((x) => x.grp === name).map((x) => x.id);
    setIdeas((L) => L.map((x) => (x.grp === name ? { ...x, grp: '' } : x))); touch(ids);
    if (filter === `cat:${name}`) setFilter('all');
  };
  const curCat = filter.startsWith('cat:') ? filter.slice(4) : '';

  const add = (items: { title: string; body: Body }[]) => {
    const top = ideasRef.current.reduce((m, x) => (isCats(x) ? m : Math.min(m, x.sort)), 0);
    const now = Date.now();
    const made: Idea[] = items.map((x, i) => ({ id: uid(), title: x.title, body: { ...x.body, at: now }, star: false, grp: curCat, sort: top - items.length + i, created_at: new Date(now).toISOString() }));
    setIdeas((L) => [...made, ...L]);
    touch(made.map((x) => x.id));
    return made;
  };
  const addLine = () => {
    const t = line.trim();
    if (!t) return;
    add([{ title: t.split(/[.!?,\n]/)[0].slice(0, 20).trim(), body: { line: t } }]); setLine(''); say('노트에 담았어요');
  };
  const blank = () => { const [x] = add([{ title: '', body: { line: '' } }]); setOpen(x.id); };

  const recommend = async () => {
    setBusy('rec');
    try {
      // 주제 칸이 비어 있으면 위 「떠오른 이야기」 칸에 적은 말(예: 무협으로 만들어줘)을 주제로 써요
      const t = topic.trim() || line.trim();
      const d = (await askAi(recPrompt(t, '', ideas.filter((x) => !isCats(x)).map((x) => x.title).filter(Boolean)))) as { ideas?: Rec[] };
      const list = (d?.ideas || []).filter((x) => x && x.title && x.line).slice(0, 10);
      if (!list.length) throw new AiFail('추천을 받지 못했어요 · 다시 해 주세요');
      setRecs(list);
    } catch (e) { say((e as Error).message); } finally { setBusy(''); }
  };
  const keep = (r: Rec[]) => { add(r.map((x) => ({ title: x.title, body: { line: x.line, genre: x.genre, hook: x.hook } }))); setRecs((L) => L.filter((x) => !r.includes(x))); say(`${r.length > 1 ? `${r.length}개를` : '하나를'} 담았어요${curCat ? ` · 「${curCat}」` : ''}`); };

  const remove = async (id: string) => {
    const it = ideas.find((x) => x.id === id);
    if (!it || !window.confirm(`「${it.title || '제목 없음'}」을 지울까요?`)) return;
    setIdeas((L) => L.filter((x) => x.id !== id)); dirty.current.delete(id);
    if (mode === 'cloud') await fetch(`/api/ideas?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    else writeLocal(ideasRef.current.filter((x) => x.id !== id));
    if (open === id) setOpen(null);
  };

  /* 보이는 목록 — 고정한 것이 먼저, 그다음 고른 정렬 */
  const real = useMemo(() => ideas.filter((x) => !isCats(x)), [ideas]);
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    const L = real.filter((x) => (filter === 'all' ? true : filter === 'star' ? x.star : filter === 'made' ? !!x.body.made : filter === 'none' ? !x.grp : x.grp === filter.slice(4)))
      .filter((x) => !k || [x.title, x.body.line, x.body.genre, x.body.logline, x.body.story, x.grp].join(' ').toLowerCase().includes(k));
    const by = sort === 'title' ? (a: Idea, b: Idea) => (a.title || '').localeCompare(b.title || '', 'ko')
      : sort === 'new' ? (a: Idea, b: Idea) => madeOf(b) - madeOf(a)
      : sort === 'manual' ? (a: Idea, b: Idea) => a.sort - b.sort
      : (a: Idea, b: Idea) => atOf(b) - atOf(a);
    return L.sort((a, b) => (Number(!!b.body.pin) - Number(!!a.body.pin)) || by(a, b));
  }, [real, filter, q, sort]);
  const move = (id: string, beforeId: string) => {
    const L = real.slice().sort((a, b) => a.sort - b.sort), i = L.findIndex((x) => x.id === id);
    if (i < 0) return; const [x] = L.splice(i, 1); const j = L.findIndex((y) => y.id === beforeId); L.splice(j < 0 ? L.length : j, 0, x);
    const re = new Map(L.map((y, k) => [y.id, k]));
    setIdeas((A) => A.map((y) => (re.has(y.id) ? { ...y, sort: re.get(y.id)! } : y))); touch(L.map((y) => y.id));
    if (sort !== 'manual') { setSort('manual'); say('「직접 정렬」로 바꿨어요'); }
  };
  const drag = useRef<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: real.length, star: real.filter((x) => x.star).length, made: real.filter((x) => x.body.made).length, none: real.filter((x) => !x.grp).length };
    real.forEach((x) => { if (x.grp) c[`cat:${x.grp}`] = (c[`cat:${x.grp}`] || 0) + 1; });
    return c;
  }, [real]);

  /* 리스트 보기에서는 고른 것이 없으면 맨 위 것을 오른쪽에 보여 줘요 */
  const listMode = view === 'list' && !narrow;
  const sel = listMode ? (shown.find((x) => x.id === open) || shown[0] || null) : (real.find((x) => x.id === open) || null);
  const filterName = filter === 'all' ? '전체' : filter === 'star' ? '중요' : filter === 'made' ? '웹툰으로 만든 것' : filter === 'none' ? '카테고리 없음' : filter.slice(4);

  const navItems: [Filter, string][] = [['all', '전체'], ['star', '중요'], ['made', '웹툰으로 만든 것']];
  const editor = sel && (
    <Editor key={sel.id} it={sel} cats={cats} modal={!listMode} saving={saving}
      onClose={() => setOpen(null)} onPatch={(fn) => patch(sel.id, fn)} onRemove={() => remove(sel.id)} onAddCat={addCat} say={say} flush={flush} />
  );

  return (
    <div className="nt-page">
      <header className="nt-top">
        <a href="/" className="nt-brand" aria-label="바로웹툰 처음으로"><i><Logo size={18} /></i>바로웹툰</a>
        <h1>아이디어 노트</h1>
        <a className="nt-btn" href="/studio">작업실로</a>
      </header>

      <div className="nt-body">
        {/* 왼쪽 — 새 아이디어 · 모아 보기 · 카테고리 */}
        <aside className="nt-side" aria-label="메뉴">
          {/* 작업실(작품 목록)과 같은 왼쪽 메뉴 */}
          <a href="/" className="nt-sbrand" title="바로웹툰 소개 · 요금제"><i><Logo size={18} /></i>바로웹툰</a>
          <nav className="nt-nav nt-app" aria-label="바로웹툰">
            <a href="/studio"><span className="nt-ni"><Ic n="book" size={16} /></span>모든 작품</a>
            <a href="/notes" aria-current="page"><span className="nt-ni"><Ic n="bulb" size={16} /></span>아이디어 노트</a>
          </nav>
          <div className="nt-sdiv" />
          <button className="nt-btn pri nt-write" onClick={blank}>+ 새 아이디어</button>
          <nav className="nt-nav">
            {navItems.map(([k, l]) => (
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}><span className="nt-ni"><Ic n={k === 'all' ? 'list' : k === 'star' ? 'star' : 'check'} size={15} /></span>{l}<i>{counts[k] || 0}</i></button>
            ))}
          </nav>
          <div className="nt-cath"><b>카테고리</b><button className="nt-mini" onClick={() => setNewCat('')} aria-label="카테고리 추가" title="카테고리 추가"><Ic n="plus" size={15} /></button></div>
          <nav className="nt-nav">
            {cats.map((c) => (
              <div key={c.name} className="nt-catrow">
                <button aria-pressed={filter === `cat:${c.name}`} onClick={() => setFilter(`cat:${c.name}`)}><span className="nt-dot" style={{ background: c.color }} />{c.name}<i>{counts[`cat:${c.name}`] || 0}</i></button>
                <span className="nt-catact"><button className="nt-mini" onClick={() => renameCat(c.name)} aria-label={`${c.name} 이름 바꾸기`} title="이름 바꾸기"><Ic n="pencil" size={13} /></button><button className="nt-mini" onClick={() => removeCat(c.name)} aria-label={`${c.name} 지우기`} title="지우기"><Ic n="x" size={14} /></button></span>
              </div>
            ))}
            {newCat !== null && (
              <form className="nt-catnew" onSubmit={(e) => { e.preventDefault(); addCat(newCat); setNewCat(null); }}>
                <input autoFocus value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="카테고리 이름" aria-label="새 카테고리 이름" onBlur={() => { if (newCat.trim()) addCat(newCat); setNewCat(null); }} onKeyDown={(e) => { if (e.key === 'Escape') setNewCat(null); }} />
              </form>
            )}
            <button aria-pressed={filter === 'none'} onClick={() => setFilter('none')}><span className="nt-dot none" />카테고리 없음<i>{counts.none || 0}</i></button>
          </nav>
          <div className="nt-sfoot">
            <div className="nt-cath"><b>바로웹툰</b></div>
            <nav className="nt-nav nt-app">
              <a href="/read"><span className="nt-ni"><Ic n="read" size={16} /></span>연재관 둘러보기</a>
              <a href="/"><span className="nt-ni"><Ic n="home" size={16} /></span>소개 · 요금제</a>
            </nav>
          </div>
        </aside>

        <main className="nt-main">
          {mode === 'local' && <p className="nt-info">로그인하지 않아 이 브라우저에만 저장돼요. <a href="/login?next=/notes">로그인</a>하면 휴대폰과 PC에서 같은 노트를 보고, AI 추천도 쓸 수 있어요.</p>}

          <section className="nt-card nt-new" aria-labelledby="ntNew">
            <h2 id="ntNew">떠오른 이야기{curCat && <small> · 「{curCat}」에 담겨요</small>}</h2>
            <div className="nt-row">
              <textarea value={line} onChange={(e) => setLine(e.target.value)} rows={2} placeholder="한두 줄이면 충분해요. 예) 강아지와 AI로 생각을 주고받게 된 날, 강아지가 술주정을 한다" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addLine(); }} aria-label="새 아이디어" />
              <button className="nt-btn pri" onClick={addLine} disabled={!line.trim()}>담기</button>
            </div>
            <div className="nt-ai">
              <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="주제나 장르 예) 무협, 편의점 스릴러, 반려견 코미디 · 비우면 위 칸 내용으로" aria-label="추천 주제" onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) recommend(); }} />
              <button className="nt-btn" onClick={recommend} disabled={busy === 'rec'} title="글 AI 1회를 써요">{busy === 'rec' ? <><span className="nt-spin" aria-hidden />추천 중</> : 'AI 추천 10개'}</button>
            </div>
            <small className="nt-aihint">AI 추천은 한 번에 글 AI 1회를 써요</small>
          </section>

          {recs.length > 0 && (
            <section className="nt-card nt-recs" aria-labelledby="ntRec">
              <div className="nt-hd"><h2 id="ntRec">AI 추천 {recs.length}개</h2><span className="nt-sp" /><button className="nt-btn sm" onClick={() => keep(recs)}>모두 담기</button><button className="nt-btn sm ghost" onClick={() => setRecs([])}>닫기</button></div>
              <p className="nt-sub">마음에 드는 것만 담으세요{curCat ? ` · 「${curCat}」 카테고리에 담겨요` : ''}.</p>
              <ul>{recs.map((r, i) => (
                <li key={i}><div><b>{r.title}</b>{r.genre && <span className="nt-pill">{r.genre}</span>}<p>{r.line}</p>{r.hook && <small>{r.hook}</small>}</div><button className="nt-btn sm pri" onClick={() => keep([r])}>담기</button></li>
              ))}</ul>
            </section>
          )}

          {/* 휴대폰 — 왼쪽 메뉴 대신 가로 칩 */}
          <nav className="nt-chips-m" aria-label="아이디어 분류">
            {navItems.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} <i>{counts[k] || 0}</i></button>)}
            {cats.map((c) => <button key={c.name} aria-pressed={filter === `cat:${c.name}`} onClick={() => setFilter(`cat:${c.name}`)}><span className="nt-dot" style={{ background: c.color }} />{c.name} <i>{counts[`cat:${c.name}`] || 0}</i></button>)}
            <button onClick={() => { const n = window.prompt('새 카테고리 이름'); if (n) addCat(n); }}>+ 카테고리</button>
            <button onClick={blank}>+ 새 아이디어</button>
          </nav>

          <div className="nt-bar">
            <h2>{filterName} <i>{shown.length}</i></h2>
            <span className="nt-sp" />
            <input className="nt-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="아이디어 찾기" aria-label="아이디어 찾기" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="정렬">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <div className="nt-seg" role="group" aria-label="보기 방식">
              <button aria-pressed={view === 'grid'} onClick={() => setView('grid')} title="그리드로 보기" aria-label="그리드로 보기"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="2" width="5" height="5" rx="1" /><rect x="2" y="9" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /></svg></button>
              <button aria-pressed={view === 'list'} onClick={() => setView('list')} title="리스트로 보기" aria-label="리스트로 보기"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg></button>
            </div>
          </div>

          {mode === 'loading' ? <p className="nt-empty"><span className="nt-spin" aria-hidden />노트를 불러오는 중</p>
            : !shown.length ? <p className="nt-empty">{real.length ? '여기에 맞는 아이디어가 없어요' : '아직 담은 아이디어가 없어요. 한 줄 적거나 AI 추천을 받아 보세요.'}</p>
            : (
              <div className={listMode ? 'nt-split' : ''}>
                <ol className={view === 'list' ? 'nt-rows' : 'nt-grid'}>
                  {shown.map((x) => {
                    const on = listMode && sel?.id === x.id;
                    return (
                      <li key={x.id} className={`nt-item${on ? ' on' : ''}`} draggable onDragStart={() => { drag.current = x.id; }} onDragOver={(e) => e.preventDefault()}
                        onDrop={() => { const from = drag.current; drag.current = null; if (from && from !== x.id) move(from, x.id); }}>
                        <button className="nt-open" onClick={() => setOpen(x.id)} aria-label={`${x.title || '제목 없음'} 열기`}>
                          <b className="nt-t">{x.body.pin && <span className="nt-pin" aria-label="고정" title="맨 위에 고정"><Ic n="pin" size={13} /></span>}{x.title || '제목 없음'}</b>
                          <span className="nt-x">{bodyText(x.body) || (x.body.story ? x.body.story.slice(0, 300) : '내용 없음')}</span>
                          <span className="nt-f">{x.grp && <><span className="nt-dot" style={{ background: catColor(x.grp) }} />{x.grp} · </>}{when(atOf(x))}{x.body.story ? ' · 스토리 있음' : ''}{x.body.made ? ' · 웹툰으로 만듦' : ''}</span>
                        </button>
                        <button className={`nt-star${x.star ? ' on' : ''}`} aria-pressed={x.star} aria-label={x.star ? '중요 빼기' : '중요 표시'} onClick={() => patch(x.id, (y) => ({ ...y, star: !y.star }), true)}><Ic n="star" size={16} fill={x.star} /></button>
                        <div className="nt-acts">
                          <button className={`nt-ab${x.body.pin ? ' on' : ''}`} aria-pressed={!!x.body.pin} aria-label={x.body.pin ? '고정 풀기' : '맨 위에 고정'} title={x.body.pin ? '고정 풀기' : '맨 위에 고정'} onClick={() => patch(x.id, (y) => ({ ...y, body: { ...y.body, pin: !y.body.pin } }), true)}><Ic n="pin" size={15} fill={!!x.body.pin} /></button>
                          <button className="nt-ab del" aria-label="지우기" title="지우기" onClick={() => remove(x.id)}><Ic n="trash" size={15} /></button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {listMode && <div className="nt-pane">{editor}</div>}
              </div>
            )}
        </main>
      </div>

      {!listMode && editor}
      {msg && <div className="nt-toast" role="status">{msg}</div>}
    </div>
  );
}

/* ───────── 아이디어 하나 보기 · 고치기 (네이버 메모처럼 바로 고치고 자동 저장) ───────── */
function Editor({ it, cats, modal, saving, onClose, onPatch, onRemove, onAddCat, say, flush }: {
  it: Idea; cats: Cat[]; modal: boolean; saving: string;
  onClose: () => void; onPatch: (fn: (x: Idea) => Idea) => void; onRemove: () => void; onAddCat: (n: string) => void; say: (m: string) => void; flush: () => Promise<void>;
}) {
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState(false);
  const [big, setBig] = useState(false);
  const b = it.body, n = b.n || 8, chars = b.chars || [];
  const setB = (p: Partial<Body>) => onPatch((x) => ({ ...x, body: { ...x.body, ...p } }));
  const setChar = (i: number, p: Partial<Char>) => setB({ chars: chars.map((c, k) => (k === i ? { ...c, ...p } : c)) });
  const grown = !!(b.logline || b.story || chars.length || b.twist);
  const [growOpen, setGrowOpen] = useState(grown);
  const titleRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fit = () => { const t = textRef.current; if (t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; } };
  useEffect(fit, [b.line]);

  useEffect(() => {
    if (!modal) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', k); document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [modal, onClose, busy]);
  useEffect(() => { if (!it.title && !(it.body.line || '').trim()) setTimeout(() => titleRef.current?.focus(), 30); }, [it.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const grow = async (a: string) => {
    if (!(b.line || '').trim() && !(b.story || '').trim() && !it.title.trim()) { say('먼저 아이디어를 한 줄 적어 주세요'); return; }
    setBusy(true); setGrowOpen(true);
    try {
      const d = (await askAi(growPrompt(it, n, a))) as { title?: string; logline?: string; genre?: string; chars?: Char[]; twist?: string; story?: string };
      if (!d || !String(d.story || '').trim()) throw new AiFail('스토리를 받지 못했어요 · 다시 해 주세요');
      onPatch((x) => {
        const { hist, ...prev } = x.body;
        return {
          ...x, title: String(d.title || x.title).slice(0, 40),
          body: {
            ...x.body, hist: [prev, ...(hist || [])].slice(0, 5),
            logline: String(d.logline || x.body.logline || ''), genre: String(d.genre || x.body.genre || ''),
            chars: Array.isArray(d.chars) ? d.chars.filter((c) => c && c.name).slice(0, 6).map((c) => ({ name: String(c.name), role: String(c.role || ''), pers: String(c.pers || ''), look: String(c.look || '') })) : x.body.chars,
            twist: String(d.twist || ''), story: String(d.story).trim(),
          },
        };
      });
      setAsk(''); say('이야기를 키웠어요 · 마음에 안 들면 「이전으로」');
    } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  };
  const undo = () => onPatch((x) => { const [p, ...rest] = x.body.hist || []; return p ? { ...x, body: { ...p, hist: rest, n: x.body.n, made: x.body.made, pin: x.body.pin } } : x; });

  const toWebtoon = async () => {
    const data = { id: it.id, at: Date.now(), title: it.title, idea: b.line || '', logline: b.logline || '', genre: b.genre || '', chars, twist: b.twist || '', story: (b.story || '').trim(), n };
    try { localStorage.setItem(HANDOFF, JSON.stringify(data)); } catch { say('브라우저 저장 공간이 부족해요'); return; }
    onPatch((x) => ({ ...x, body: { ...x.body, made: Date.now() } }));
    await new Promise((r) => setTimeout(r, 80)); // 바뀐 내용이 화면에 반영된 뒤 저장
    await flush();
    location.href = '/studio?idea=1';
  };
  const pickCat = (v: string) => {
    if (v === '__new') { const nm = (window.prompt('새 카테고리 이름') || '').trim().slice(0, 20); if (!nm) return; onAddCat(nm); onPatch((x) => ({ ...x, grp: nm })); return; }
    onPatch((x) => ({ ...x, grp: v }));
  };
  const catColor = cats.find((c) => c.name === it.grp)?.color;

  const sheet = (
    <div className={`nt-ed${modal ? ' nt-sheet' : ''}${big ? ' big' : ''}`} role={modal ? 'dialog' : 'region'} aria-modal={modal || undefined} aria-label="아이디어 보기 · 고치기">
      <div className="nt-edbar">
        {modal && <button className="nt-ib" onClick={() => setBig(!big)} aria-label={big ? '창 줄이기' : '창 크게'} title={big ? '창 줄이기' : '창 크게'}><Ic n={big ? 'min' : 'max'} /></button>}
        <span className="nt-sp" />
        <button className={`nt-ib${it.star ? ' on star' : ''}`} onClick={() => onPatch((x) => ({ ...x, star: !x.star }))} aria-pressed={it.star} title="중요" aria-label="중요"><Ic n="star" size={17} fill={it.star} /></button>
        <button className={`nt-ib${b.pin ? ' on' : ''}`} onClick={() => setB({ pin: !b.pin })} aria-pressed={!!b.pin} title="맨 위에 고정" aria-label="맨 위에 고정"><Ic n="pin" size={17} fill={!!b.pin} /></button>
        <select className="nt-edcat" value={it.grp} onChange={(e) => pickCat(e.target.value)} aria-label="카테고리">
          <option value="">카테고리 없음</option>{cats.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}<option value="__new">+ 새 카테고리</option>
        </select>
        <button className="nt-ib" onClick={onRemove} title="지우기" aria-label="지우기"><Ic n="trash" size={17} /></button>
        {modal && <button className="nt-ib" onClick={onClose} disabled={busy} title="닫기" aria-label="닫기"><Ic n="x" size={18} /></button>}
      </div>
      <div className="nt-edbody">
        <div className="nt-edmeta">
          {it.grp ? <><span className="nt-dot" style={{ background: catColor }} />{it.grp}</> : '카테고리 없음'}
          <span className="nt-edgenre"><label>장르 <input value={b.genre || ''} onChange={(e) => setB({ genre: e.target.value })} placeholder="예) 코미디 · 일상" /></label></span>
          <span className="nt-sp" />
          <span>{saving === 'wait' ? '저장 중…' : saving === 'bad' ? '저장 못 함' : '저장됨'} · 수정 {when(atOf(it))}</span>
        </div>
        <input ref={titleRef} className="nt-edtitle" value={it.title} onChange={(e) => onPatch((x) => ({ ...x, title: e.target.value.slice(0, 60) }))} placeholder="제목" aria-label="제목" />
        <textarea ref={textRef} className="nt-edtext" value={b.line || ''} onChange={(e) => setB({ line: e.target.value })} placeholder="떠오른 이야기를 자유롭게 적어요. 누가, 어떤 상황에서, 무슨 일이 생기는지." aria-label="아이디어 내용" />
        {b.hook && <small className="nt-hook">{b.hook}</small>}

        <details className="nt-growbox" open={growOpen} onToggle={(e) => { const d = e.currentTarget as HTMLDetailsElement; setGrowOpen(d.open); if (d.open) setTimeout(() => d.scrollIntoView({ block: 'start', behavior: 'smooth' }), 30); }}>
          <summary>이야기 키우기 <small>{grown ? `인물 ${chars.length}명 · ${b.story ? `${(b.story.match(/^\s*\d+\.\s/gm) || []).length}장면 스토리` : '스토리 없음'}` : '로그라인 · 인물 · 반전 · 1화 스토리를 AI와 함께 채워요'}</small></summary>
          <div className="nt-grow">
            <div className="nt-chips">{ASKS.map((a) => <button key={a} className="nt-chip" disabled={busy} onClick={() => grow(a)}>{a}</button>)}</div>
            <div className="nt-row">
              <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="어떻게 키울까요? 예) 고양이를 숨은 범인으로" aria-label="키울 방향" onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && ask.trim()) grow(ask.trim()); }} disabled={busy} />
              <button className="nt-btn pri" onClick={() => grow(ask.trim())} disabled={busy}>{busy ? <><span className="nt-spin" aria-hidden />키우는 중</> : 'AI로 키우기'}</button>
            </div>
            <div className="nt-growfoot"><small>한 번에 글 AI 1회 · {n}컷에 맞춰 장면 {scenesOf(n)}개로 써요</small>{(b.hist || []).length > 0 && <button className="nt-btn sm ghost" onClick={undo} disabled={busy}>이전으로 ({(b.hist || []).length})</button>}</div>
          </div>
          <div className="nt-f">컷 수<div className="nt-seg" role="group" aria-label="컷 수">{SIZES.map((s) => <button key={s} aria-pressed={n === s} onClick={() => setB({ n: s })}>{s}컷</button>)}</div></div>
          <label className="nt-f">로그라인<textarea rows={2} value={b.logline || ''} onChange={(e) => setB({ logline: e.target.value })} placeholder="누가, 어떤 상황에서, 무엇을 걸고 — 한 문장" /></label>
          <div className="nt-f">인물
            {chars.map((c, i) => (
              <div key={i} className="nt-char">
                <input value={c.name} onChange={(e) => setChar(i, { name: e.target.value })} placeholder="이름" aria-label="인물 이름" />
                <input value={c.role || ''} onChange={(e) => setChar(i, { role: e.target.value })} placeholder="역할 · 나이" aria-label="역할" />
                <input className="w" value={c.look || ''} onChange={(e) => setChar(i, { look: e.target.value })} placeholder="생김새 · 옷 (그림 AI가 그대로 그려요)" aria-label="생김새" />
                <button className="nt-btn sm ghost" onClick={() => setB({ chars: chars.filter((_, k) => k !== i) })} aria-label={`${c.name || '인물'} 빼기`}>빼기</button>
              </div>
            ))}
            <button className="nt-btn sm" onClick={() => setB({ chars: [...chars, { name: '' }] })}>+ 인물 추가</button>
          </div>
          <label className="nt-f">반전<input value={b.twist || ''} onChange={(e) => setB({ twist: e.target.value })} placeholder="마지막에 뒤집히는 것 (없어도 돼요)" /></label>
          <label className="nt-f">1화 스토리 <small>장면마다 「1. 장면 설명」 아래에 「- 이름: 대사」</small>
            <textarea className="story" rows={10} value={b.story || ''} onChange={(e) => setB({ story: e.target.value })} spellCheck={false} placeholder={'1. 밤, 원룸 식탁 — 혜인이 소주잔을 내려놓고 일어선다\n- (자막) 밤 11시 · 혜인의 원룸\n- 혜인: 콩아, 언니 화장실 갔다 올게'} />
          </label>
        </details>
      </div>
      <div className="nt-sf">
        <small>{b.made ? '이미 웹툰으로 만든 아이디어예요 · 다시 누르면 새 작품이 하나 더 생겨요' : '새 작품이 생기고 제목 · 인물 · 스토리가 채워진 채 「화 만들기」가 열려요'}</small>
        <button className="nt-btn pri big" onClick={toWebtoon} disabled={busy || !((b.line || '').trim() || (b.story || '').trim())}>이 아이디어로 웹툰 만들기</button>
      </div>
    </div>
  );
  if (!modal) return sheet;
  return <div className="nt-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>{sheet}</div>;
}
