'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Logo } from '@/components';

/* ───────── 아이디어 하나 ───────── */
type Char = { name: string; role?: string; pers?: string; look?: string };
type Body = {
  line?: string; genre?: string; hook?: string;
  logline?: string; chars?: Char[]; twist?: string; story?: string; n?: number;
  hist?: Omit<Body, 'hist'>[]; made?: number;
};
type Idea = { id: string; title: string; body: Body; star: boolean; grp: string; sort: number; work_id?: string | null; created_at?: string; updated_at?: string };
type Rec = { title: string; line: string; genre: string; hook: string };

const LS = 'wcs-ideas';
const HANDOFF = 'wcs-idea-handoff';
const GROUPS = ['후보', '보류'];
const SIZES = [4, 8, 16, 24];
const ASKS = ['빈 곳 채우기', '더 재밌게', '반전 넣기', '더 다이나믹하게', '더 짧게', '더 찡하게'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const scenesOf = (n: number) => (n <= 4 ? n : n <= 10 ? Math.max(4, Math.round(n * 0.7)) : Math.min(18, Math.round(n / 2.2)));
const readLocal = (): Idea[] => { try { const v = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeLocal = (v: Idea[]) => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch { /* 저장 공간 없음 */ } };

/* ───────── 글 AI ───────── */
class AiFail extends Error { login = false; }
async function askAi(prompt: string): Promise<unknown> {
  const r = await fetch('/api/ai/text', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, ctx: { task: '아이디어' } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new AiFail(r.status === 401 ? '로그인하면 AI 추천과 키우기를 쓸 수 있어요' : j.message || 'AI가 답하지 못했어요 · 잠시 뒤 다시 해 주세요'); e.login = r.status === 401; throw e; }
  return j.data;
}

const recPrompt = (topic: string, genre: string, avoid: string[]) => `You are a veteran Korean webtoon planner. Suggest 10 fresh webtoon story ideas in Korean${topic ? ` built around this theme: "${topic}"` : ''}${genre ? ` in this genre: ${genre}` : ''}.
Each idea must differ clearly from the others in setting, protagonist and hook. Avoid clichés and anything that copies a well-known work (for example 전천당 · 불편한 편의점 style "mysterious shop grants a wish").
Make them work as short vertical webtoons a beginner can draw: few characters, one or two places, a hook you can show in the first panel, and room for a twist.
${avoid.length ? `The creator already has these, so do not repeat them: ${avoid.slice(0, 40).join(', ')}.` : ''}
For each idea: title (2-14 characters), line (one or two sentences: who, what unusual situation, what is at stake — end on something the reader wants to know), genre (1-2 words separated by ·), hook (one short sentence on why it works as a webtoon).
Answer JSON only: {"ideas":[{"title":"","line":"","genre":"","hook":""}]}`;

function growPrompt(it: Idea, n: number, ask: string) {
  const b = it.body, s = scenesOf(n), L = Math.max(4, Math.round(n * 1.6));
  const cur = [
    `Title: ${it.title || '(none)'}`, `Idea: ${b.line || ''}`, b.genre && `Genre: ${b.genre}`, b.hook && `Hook: ${b.hook}`,
    b.logline && `Logline so far: ${b.logline}`,
    b.chars?.length && `Characters so far:\n${b.chars.map((c) => `- ${c.name}${c.role ? ` (${c.role})` : ''}${c.pers ? ` · ${c.pers}` : ''}${c.look ? ` · look: ${c.look}` : ''}`).join('\n')}`,
    b.twist && `Twist so far: ${b.twist}`, b.story && `Story so far:\n${b.story}`,
  ].filter(Boolean).join('\n');
  return `You are a veteran Korean webtoon writer. Develop the creator's idea below into the plan and story of ONE short webtoon episode, in Korean.
${cur}
${ask && ask !== '빈 곳 채우기' ? `The creator asks: "${ask}". Rewrite to do exactly that. Keep the names, setting and anything the request does not ask to change.` : 'Keep what is already written, fill in what is missing and make it sharper.'}
Craft: one clear protagonist who wants something; every scene changes the situation; plant a visible clue early and pay it off at the end; comedy escalates and ends on a punchline, drama ends on a feeling, thriller ends on a chill. Dialogue is short natural spoken Korean, one sentence per line, no exposition dumps, no stage directions inside dialogue.
The episode is drawn in exactly ${n} panels: write exactly ${s} numbered scenes, at most ${L} lines in total and at most 4 lines in one scene.
Story format, plain text: each scene starts with "N. " and one or two sentences of what we see (place, who, one main action, emotion). Under it one line each: dialogue "- 이름: 대사"; inner voice "- 이름(속마음): …"; narration "- (나레이션) …"; place · time caption "- (자막) …"; first appearance "- (소개) 이름 / 역할"; sound "- (효과음) 쿵". The first scene has a (자막) line; each main character gets one (소개) line where they first appear.
Characters: 1-4, each with a concrete look an image AI can draw (hair, face, body, outfit).
Answer JSON only: {"title":"(2-14자)","logline":"(한 문장)","genre":"(1-2개, · 로 구분)","chars":[{"name":"","role":"(역할 · 나이)","pers":"(성격 한 줄)","look":"(외모 · 옷)"}],"twist":"(반전 한 줄, 없으면 빈칸)","story":"1. …\\n- 이름: 대사\\n\\n2. …"}`;
}

/* ───────── 화면 ───────── */
export default function NotesClient() {
  const [mode, setMode] = useState<'loading' | 'cloud' | 'local'>('loading');
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [msg, setMsg] = useState('');
  const [line, setLine] = useState('');
  const [topic, setTopic] = useState('');
  const [recs, setRecs] = useState<Rec[]>([]);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const dirty = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const ideasRef = useRef(ideas);
  ideasRef.current = ideas;

  const toastT = useRef<number | undefined>(undefined);
  const say = useCallback((m: string) => { setMsg(m); window.clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setMsg(''), 3800); }, []);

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
          const add = local.filter((x) => !list.some((y) => y.id === x.id));
          if (add.length) {
            const up = await fetch('/api/ideas', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ideas: add }) });
            if (up.ok) { list = [...list, ...add]; localStorage.removeItem(LS); }
          }
          setIdeas(list.sort((a, b) => a.sort - b.sort)); setMode('cloud'); return;
        }
      } catch { /* 계정 쪽을 못 읽으면 이 브라우저 것으로 */ }
      setIdeas(local.sort((a, b) => a.sort - b.sort)); setMode('local');
    })();
  }, []);

  /* 저장 — 바뀐 것만 모아 0.7초 뒤에 */
  const flush = useCallback(async () => {
    if (modeRef.current !== 'cloud') { writeLocal(ideasRef.current); dirty.current.clear(); return; }
    const ids = [...dirty.current]; dirty.current.clear();
    const rows = ideasRef.current.filter((x) => ids.includes(x.id));
    if (!rows.length) return;
    const r = await fetch('/api/ideas', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ideas: rows }) }).catch(() => null);
    if (!r || !r.ok) { ids.forEach((i) => dirty.current.add(i)); say('저장하지 못했어요 · 연결을 확인해 주세요'); }
  }, [say]);
  const touch = useCallback((ids: string[]) => { ids.forEach((i) => dirty.current.add(i)); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 700); }, [flush]);
  useEffect(() => { const f = () => { if (dirty.current.size) flush(); }; window.addEventListener('pagehide', f); return () => window.removeEventListener('pagehide', f); }, [flush]);

  const patch = useCallback((id: string, fn: (x: Idea) => Idea) => {
    setIdeas((L) => L.map((x) => (x.id === id ? fn(x) : x)));
    touch([id]);
  }, [touch]);

  const add = (items: { title: string; body: Body }[]) => {
    const top = ideasRef.current.reduce((m, x) => Math.min(m, x.sort), 0);
    const made = items.map((x, i) => ({ id: uid(), title: x.title, body: x.body, star: false, grp: '', sort: top - items.length + i, created_at: new Date().toISOString() }));
    setIdeas((L) => [...made, ...L]);
    touch(made.map((x) => x.id));
    return made;
  };

  const addLine = () => {
    const t = line.trim();
    if (!t) return;
    const title = t.split(/[.!?,\n]/)[0].slice(0, 20).trim();
    add([{ title, body: { line: t } }]); setLine(''); say('노트에 담았어요');
  };

  const recommend = async () => {
    setBusy('rec');
    try {
      const d = (await askAi(recPrompt(topic.trim(), '', ideas.map((x) => x.title).filter(Boolean)))) as { ideas?: Rec[] };
      const list = (d?.ideas || []).filter((x) => x && x.title && x.line).slice(0, 10);
      if (!list.length) throw new AiFail('추천을 받지 못했어요 · 다시 해 주세요');
      setRecs(list);
    } catch (e) { say((e as Error).message); } finally { setBusy(''); }
  };
  const keep = (r: Rec[]) => { add(r.map((x) => ({ title: x.title, body: { line: x.line, genre: x.genre, hook: x.hook } }))); setRecs((L) => L.filter((x) => !r.includes(x))); say(r.length > 1 ? `${r.length}개를 담았어요` : '노트에 담았어요'); };

  const remove = async (id: string) => {
    const it = ideas.find((x) => x.id === id);
    if (!it || !window.confirm(`「${it.title || '제목 없음'}」을 지울까요?`)) return;
    setIdeas((L) => L.filter((x) => x.id !== id)); dirty.current.delete(id);
    if (mode === 'cloud') await fetch(`/api/ideas?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
    else writeLocal(ideasRef.current.filter((x) => x.id !== id));
    if (open === id) setOpen(null);
  };

  /* 순서 — 위 · 아래 버튼과 끌어 놓기 */
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return ideas.filter((x) => (tab === 'all' ? true : tab === 'star' ? x.star : tab === 'made' ? !!x.body.made : x.grp === tab))
      .filter((x) => !k || [x.title, x.body.line, x.body.genre, x.body.logline].join(' ').toLowerCase().includes(k));
  }, [ideas, tab, q]);
  const move = (id: string, to: number) => {
    const L = [...ideas], i = L.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [x] = L.splice(i, 1); const j = Math.max(0, Math.min(L.length, to)); L.splice(j, 0, x);
    const re = L.map((y, k) => ({ ...y, sort: k }));
    setIdeas(re); touch(re.map((y) => y.id));
  };
  const step = (id: string, d: number) => {
    const vis = shown.map((x) => x.id), i = vis.indexOf(id), other = vis[i + d];
    if (!other) return;
    move(id, ideas.findIndex((x) => x.id === other));
  };
  const drag = useRef<string | null>(null);

  const counts = useMemo(() => ({ all: ideas.length, star: ideas.filter((x) => x.star).length, made: ideas.filter((x) => x.body.made).length, ...Object.fromEntries(GROUPS.map((g) => [g, ideas.filter((x) => x.grp === g).length])) } as Record<string, number>), [ideas]);
  const cur = ideas.find((x) => x.id === open) || null;

  return (
    <div className="nt-page">
      <header className="nt-top">
        <a href="/" className="nt-brand" aria-label="바로웹툰 처음으로"><i><Logo size={18} /></i>바로웹툰</a>
        <h1>아이디어 노트</h1>
        <a className="nt-btn" href="/studio">작업실로</a>
      </header>

      <main className="nt-wrap">
        {mode === 'local' && <p className="nt-info">로그인하지 않아 이 브라우저에만 저장돼요. <a href="/login?next=/notes">로그인</a>하면 휴대폰과 PC에서 같은 노트를 보고, AI 추천도 쓸 수 있어요.</p>}

        <section className="nt-card nt-new" aria-labelledby="ntNew">
          <h2 id="ntNew">떠오른 이야기</h2>
          <div className="nt-row">
            <textarea value={line} onChange={(e) => setLine(e.target.value)} rows={2} placeholder="한두 줄이면 충분해요. 예) 강아지와 AI로 생각을 주고받게 된 날, 강아지가 술주정을 한다" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) addLine(); }} aria-label="새 아이디어" />
            <button className="nt-btn pri" onClick={addLine} disabled={!line.trim()}>담기</button>
          </div>
          <div className="nt-ai">
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="주제나 장르 (선택) 예) 편의점 스릴러, 반려견 코미디" aria-label="추천 주제" onKeyDown={(e) => { if (e.key === 'Enter') recommend(); }} />
            <button className="nt-btn" onClick={recommend} disabled={busy === 'rec'}>{busy === 'rec' ? <><span className="nt-spin" aria-hidden />추천 받는 중</> : 'AI 추천 10개'}</button>
            <small>글 AI 1회</small>
          </div>
        </section>

        {recs.length > 0 && (
          <section className="nt-card nt-recs" aria-labelledby="ntRec">
            <div className="nt-hd"><h2 id="ntRec">AI 추천 {recs.length}개</h2><span className="nt-sp" /><button className="nt-btn sm" onClick={() => keep(recs)}>모두 담기</button><button className="nt-btn sm ghost" onClick={() => setRecs([])}>닫기</button></div>
            <p className="nt-sub">마음에 드는 것만 담으세요. 담은 건 아래 노트에 쌓여요.</p>
            <ul>{recs.map((r, i) => (
              <li key={i}><div><b>{r.title}</b>{r.genre && <span className="nt-pill">{r.genre}</span>}<p>{r.line}</p>{r.hook && <small>{r.hook}</small>}</div><button className="nt-btn sm pri" onClick={() => keep([r])}>담기</button></li>
            ))}</ul>
          </section>
        )}

        <nav className="nt-tabs" aria-label="노트 보기">
          {[['all', '전체'], ['star', '★ 별표'], ...GROUPS.map((g) => [g, g]), ['made', '웹툰으로 만든 것']].map(([k, l]) => (
            <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}<i>{counts[k] || 0}</i></button>
          ))}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기" aria-label="노트에서 찾기" />
        </nav>

        {mode === 'loading' ? <p className="nt-empty"><span className="nt-spin" aria-hidden />노트를 불러오는 중</p>
          : !shown.length ? <p className="nt-empty">{ideas.length ? '여기에 맞는 아이디어가 없어요' : '아직 담은 아이디어가 없어요. 한 줄 적거나 AI 추천을 받아 보세요.'}</p>
          : (
            <ol className="nt-list">
              {shown.map((x, i) => (
                <li key={x.id} className="nt-idea" draggable onDragStart={() => { drag.current = x.id; }} onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { const from = drag.current; drag.current = null; if (from && from !== x.id) move(from, ideas.findIndex((y) => y.id === x.id)); }}>
                  <div className="nt-ih">
                    <button className={`nt-star${x.star ? ' on' : ''}`} aria-pressed={x.star} aria-label={x.star ? '별표 빼기' : '별표'} onClick={() => patch(x.id, (y) => ({ ...y, star: !y.star }))}>★</button>
                    <button className="nt-title" onClick={() => setOpen(x.id)}>{x.title || '제목 없음'}</button>
                    {x.body.genre && <span className="nt-pill">{x.body.genre}</span>}
                    {x.body.made && <span className="nt-pill ok">웹툰으로 만듦</span>}
                  </div>
                  <p className="nt-line">{x.body.logline || x.body.line}</p>
                  {x.body.story && <small className="nt-meta">{(x.body.story.match(/^\s*\d+\.\s/gm) || []).length}장면 스토리 · 인물 {(x.body.chars || []).length}명</small>}
                  <div className="nt-ia">
                    <select value={x.grp} onChange={(e) => patch(x.id, (y) => ({ ...y, grp: e.target.value }))} aria-label="묶음">
                      <option value="">묶음 없음</option>{GROUPS.map((g) => <option key={g}>{g}</option>)}
                    </select>
                    <button className="nt-btn sm ghost" onClick={() => step(x.id, -1)} disabled={i === 0} aria-label="위로">↑</button>
                    <button className="nt-btn sm ghost" onClick={() => step(x.id, 1)} disabled={i === shown.length - 1} aria-label="아래로">↓</button>
                    <span className="nt-sp" />
                    <button className="nt-btn sm ghost" onClick={() => remove(x.id)}>지우기</button>
                    <button className="nt-btn sm pri" onClick={() => setOpen(x.id)}>키우기</button>
                  </div>
                </li>
              ))}
            </ol>
          )}
      </main>

      {cur && <Grow it={cur} onClose={() => setOpen(null)} onPatch={(fn) => patch(cur.id, fn)} say={say} flush={flush} />}
      {msg && <div className="nt-toast" role="status">{msg}</div>}
    </div>
  );
}

/* ───────── 키우기 ───────── */
function Grow({ it, onClose, onPatch, say, flush }: { it: Idea; onClose: () => void; onPatch: (fn: (x: Idea) => Idea) => void; say: (m: string) => void; flush: () => Promise<void> }) {
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState(false);
  const b = it.body, n = b.n || 8;
  const setB = (p: Partial<Body>) => onPatch((x) => ({ ...x, body: { ...x.body, ...p } }));
  const chars = b.chars || [];
  const setChar = (i: number, p: Partial<Char>) => setB({ chars: chars.map((c, k) => (k === i ? { ...c, ...p } : c)) });

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', k); document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose, busy]);

  const grow = async (a: string) => {
    if (!(b.line || '').trim() && !(b.story || '').trim()) { say('먼저 아이디어를 한 줄 적어 주세요'); return; }
    setBusy(true);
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
  const undo = () => onPatch((x) => { const [p, ...rest] = x.body.hist || []; return p ? { ...x, body: { ...p, hist: rest, n: x.body.n, made: x.body.made } } : x; });

  const toWebtoon = async () => {
    const story = (b.story || '').trim();
    const data = { id: it.id, at: Date.now(), title: it.title, idea: b.line || '', logline: b.logline || '', genre: b.genre || '', chars, twist: b.twist || '', story, n };
    try { localStorage.setItem(HANDOFF, JSON.stringify(data)); } catch { say('브라우저 저장 공간이 부족해요'); return; }
    onPatch((x) => ({ ...x, body: { ...x.body, made: Date.now() } }));
    await new Promise((r) => setTimeout(r, 80)); // 바뀐 내용이 화면에 반영된 뒤 저장
    await flush();
    location.href = '/studio?idea=1';
  };

  return (
    <div className="nt-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="nt-sheet" role="dialog" aria-modal="true" aria-labelledby="ntGrowT">
        <div className="nt-sh">
          <input id="ntGrowT" className="nt-tin" value={it.title} onChange={(e) => onPatch((x) => ({ ...x, title: e.target.value.slice(0, 40) }))} placeholder="제목" aria-label="제목" />
          <button className="nt-btn icon ghost" onClick={onClose} disabled={busy} aria-label="닫기">✕</button>
        </div>
        <div className="nt-sb">
          <label className="nt-f">아이디어<textarea rows={2} value={b.line || ''} onChange={(e) => setB({ line: e.target.value })} /></label>
          <div className="nt-2">
            <label className="nt-f">장르<input value={b.genre || ''} onChange={(e) => setB({ genre: e.target.value })} placeholder="예) 코미디 · 일상" /></label>
            <div className="nt-f">컷 수<div className="nt-seg" role="group" aria-label="컷 수">{SIZES.map((s) => <button key={s} aria-pressed={n === s} onClick={() => setB({ n: s })}>{s}컷</button>)}</div></div>
          </div>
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
            <textarea className="story" rows={12} value={b.story || ''} onChange={(e) => setB({ story: e.target.value })} spellCheck={false} placeholder={'1. 밤, 원룸 식탁 — 지영이 소주잔을 내려놓고 일어선다\n- (자막) 밤 11시 · 지영의 원룸\n- 지영: 몽아, 언니 화장실 갔다 올게'} />
          </label>
          <div className="nt-grow">
            <div className="nt-chips">{ASKS.map((a) => <button key={a} className="nt-chip" disabled={busy} onClick={() => grow(a)}>{a}</button>)}</div>
            <div className="nt-row">
              <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="어떻게 키울까요? 예) 고양이를 숨은 범인으로" aria-label="키울 방향" onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && ask.trim()) grow(ask.trim()); }} disabled={busy} />
              <button className="nt-btn pri" onClick={() => grow(ask.trim())} disabled={busy}>{busy ? <><span className="nt-spin" aria-hidden />키우는 중</> : 'AI로 키우기'}</button>
            </div>
            <small>한 번에 글 AI 1회 · {n}컷에 맞춰 장면 {scenesOf(n)}개로 써요</small>
            {(b.hist || []).length > 0 && <button className="nt-btn sm ghost" onClick={undo} disabled={busy}>이전으로 ({(b.hist || []).length})</button>}
          </div>
        </div>
        <div className="nt-sf">
          <small>{b.made ? '이미 웹툰으로 만든 아이디어예요 · 다시 누르면 새 작품이 하나 더 생겨요' : '새 작품이 생기고 제목 · 인물 · 스토리가 채워진 채 「화 만들기」가 열려요'}</small>
          <button className="nt-btn pri big" onClick={toWebtoon} disabled={busy || !((b.line || '').trim() || (b.story || '').trim())}>이 아이디어로 웹툰 만들기</button>
        </div>
      </div>
    </div>
  );
}
