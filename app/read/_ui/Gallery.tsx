'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call, toast } from './client';
import { Ic } from './Icons';
import { k } from './k';

type Item = {
  id: string; w: number; h: number; prompt: string; model: string; task: string; name: string; at: string;
  likes: number; liked: boolean; mine: boolean; public: boolean; hidden: boolean; project?: string; src: string; full: string;
};
type List = { items: Item[]; more: boolean; total: number; counts?: { all: number; public: number }; defaultPublic?: boolean };

const day = (s: string) => { const d = new Date(s); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };

export default function Gallery({ signedIn, admin, initialTab, notice }: { signedIn: boolean; admin: boolean; initialTab: 'all' | 'mine'; notice: string }) {
  const [tab, setTab] = useState<'all' | 'mine'>(initialTab);
  const [sort, setSort] = useState<'new' | 'top'>('new');
  const [q, setQ] = useState(''), [qIn, setQIn] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [page, setPage] = useState(0), [more, setMore] = useState(false), [busy, setBusy] = useState(true);
  const [counts, setCounts] = useState<{ all: number; public: number } | null>(null);
  const [defPub, setDefPub] = useState(true);
  const [open, setOpen] = useState<Item | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (p: number) => {
    const my = ++seq.current;
    setBusy(true);
    const u = new URLSearchParams({ tab, sort, page: String(p), q });
    const r = await fetch('/read/api/gallery?' + u, { credentials: 'same-origin', cache: 'no-store' }).then((x) => x.json()).catch(() => null) as List | null;
    if (my !== seq.current) return;
    setBusy(false);
    if (!r || !Array.isArray(r.items)) { toast('갤러리를 불러오지 못했어요'); return; }
    setItems((old) => (p === 0 ? r.items : old.concat(r.items)));
    setMore(r.more); setPage(p);
    if (r.counts) setCounts(r.counts);
    if (typeof r.defaultPublic === 'boolean') setDefPub(r.defaultPublic);
  }, [tab, sort, q]);
  useEffect(() => { load(0); }, [load]);
  useEffect(() => { const u = new URL(location.href); if (tab === 'mine') u.searchParams.set('tab', 'mine'); else u.searchParams.delete('tab'); history.replaceState(null, '', u); }, [tab]);
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    addEventListener('keydown', f); document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', f); document.body.style.overflow = ''; };
  }, [open]);

  const patch = (id: string, p: Partial<Item>) => { setItems((L) => L.map((x) => (x.id === id ? { ...x, ...p } : x))); setOpen((o) => (o && o.id === id ? { ...o, ...p } : o)); };
  const like = async (it: Item) => {
    if (!signedIn) { toast('로그인하면 좋아요를 누를 수 있어요'); return; }
    const r = await call<{ liked: boolean; likes: number }>('gallery', { act: 'like', id: it.id });
    if (r) patch(it.id, { liked: r.liked, likes: r.likes });
  };
  const setPub = async (it: Item, on: boolean) => {
    if (await call('gallery', { act: 'public', id: it.id, on })) {
      patch(it.id, { public: on });
      setCounts((c) => (c ? { ...c, public: c.public + (on ? 1 : -1) } : c));
      toast(on ? '공개했어요 · 갤러리에 보여요' : '비공개로 바꿨어요 · 나만 볼 수 있어요');
    }
  };
  const setAll = async (on: boolean) => {
    if (!confirm(on ? '내 그림을 모두 공개할까요?' : '내 그림을 모두 비공개로 바꿀까요?\n갤러리에서 사라지고 홍보에도 쓰지 않아요.')) return;
    const r = await call<{ changed: number }>('gallery', { act: 'all', on });
    if (r) { setItems((L) => L.map((x) => ({ ...x, public: on }))); setCounts((c) => (c ? { ...c, public: on ? c.all : 0 } : c)); toast(`${r.changed}장을 ${on ? '공개' : '비공개로'} 했어요`); }
  };
  const setDefault = async (on: boolean) => {
    if (await call('gallery', { act: 'default', on })) { setDefPub(on); toast(on ? '앞으로 만드는 그림은 공개로 올라가요' : '앞으로 만드는 그림은 비공개로 저장돼요'); }
  };
  const del = async (it: Item) => {
    if (!confirm('이 그림을 갤러리에서 지울까요?\n작업실의 그림은 지워지지 않아요.')) return;
    if (await call('gallery', { act: 'delete', id: it.id })) { setItems((L) => L.filter((x) => x.id !== it.id)); setOpen(null); toast('지웠어요'); }
  };
  const hide = async (it: Item, on: boolean) => { if (await call('gallery', { act: 'hide', id: it.id, on })) { patch(it.id, { hidden: on }); toast(on ? '갤러리에서 숨겼어요' : '다시 보이게 했어요'); } };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); toast('그림 설명을 복사했어요'); } catch { toast('복사하지 못했어요'); } };

  return (
    <div className={k('gl')}>
      <div className={k('gl-notice')} role="note"><Ic n="info" /><p><b>안내</b> · {notice}</p></div>

      <div className={k('gl-bar')}>
        <div className={k('gl-tabs')} role="tablist">
          <button role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? k('on') : undefined} onClick={() => setTab('all')}>모두의 그림</button>
          <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? k('on') : undefined} onClick={() => { if (!signedIn) { location.href = '/login?next=' + encodeURIComponent('/read/gallery?tab=mine'); return; } setTab('mine'); }}>내 그림</button>
        </div>
        <div className={k('gl-sort')}>
          <button className={sort === 'new' ? k('on') : undefined} onClick={() => setSort('new')}>최신</button>
          <button className={sort === 'top' ? k('on') : undefined} onClick={() => setSort('top')}>인기</button>
        </div>
        <form className={k('gl-q')} onSubmit={(e) => { e.preventDefault(); setQ(qIn.trim()); }} role="search">
          <Ic n="search" /><input value={qIn} onChange={(e) => setQIn(e.target.value)} placeholder="그림 설명으로 찾기" aria-label="그림 설명으로 찾기" maxLength={40} />
          {q && <button type="button" aria-label="검색 지우기" onClick={() => { setQIn(''); setQ(''); }}><Ic n="x" /></button>}
        </form>
      </div>

      {tab === 'mine' && (
        <div className={k('gl-mine')}>
          <div>
            <b>내 그림 {counts ? counts.all : '…'}장</b>
            <span className={k('muted')}> · 공개 {counts ? counts.public : '…'} · 비공개 {counts ? counts.all - counts.public : '…'}</span>
          </div>
          <label className={k('gl-sw')}>
            <input type="checkbox" checked={defPub} onChange={(e) => setDefault(e.target.checked)} />
            <span aria-hidden="true" /> 새로 만드는 그림 <b>{defPub ? '공개' : '비공개'}</b>
          </label>
          <div className={k('gl-acts')}>
            <button className={k('btn')} onClick={() => setAll(false)}><Ic n="lock" />모두 비공개</button>
            <button className={k('btn')} onClick={() => setAll(true)}><Ic n="globe" />모두 공개</button>
          </div>
        </div>
      )}

      {items.length ? (
        <div className={k('gl-grid')}>
          {items.map((it) => (
            <figure key={it.id} className={k('gl-card') + (it.public ? '' : ' ' + k('priv')) + (it.hidden ? ' ' + k('hid') : '')}>
              <button className={k('gl-img')} onClick={() => setOpen(it)} aria-label="크게 보기" style={{ aspectRatio: `${it.w} / ${it.h}` }}>
                <img src={it.src} alt={it.prompt ? it.prompt.slice(0, 80) : 'AI 그림'} loading="lazy" decoding="async" />
              </button>
              {it.mine && tab === 'mine' && <span className={k('gl-badge')}>{it.public ? <><Ic n="globe" />공개</> : <><Ic n="lock" />비공개</>}</span>}
              {it.hidden && <span className={k('gl-badge') + ' ' + k('warn')}><Ic n="eyeoff" />숨김</span>}
              <figcaption>
                <span className={k('gl-name')}>{tab === 'mine' ? (it.project || it.task || day(it.at)) : it.name}</span>
                {tab === 'mine'
                  ? <button className={k('gl-mini')} onClick={() => setPub(it, !it.public)} title={it.public ? '비공개로 바꾸기' : '공개하기'}>{it.public ? <Ic n="lock" /> : <Ic n="globe" />}{it.public ? '비공개로' : '공개'}</button>
                  : <button className={k('gl-like') + (it.liked ? ' ' + k('on') : '')} onClick={() => like(it)} aria-pressed={it.liked} aria-label="좋아요"><Ic n="heart" />{it.likes || ''}</button>}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className={k('gl-empty')}>
          {busy ? '불러오는 중…' : q ? `"${q}"로 찾은 그림이 없어요.` : tab === 'mine' ? <>아직 만든 그림이 없어요.<br />작업실에서 AI로 그림을 만들면 여기에 모여요.<br /><a className={k('btn go')} href="/studio" style={{ marginTop: 14 }}>작업실로 가기</a></> : '아직 공개된 그림이 없어요.'}
        </div>
      )}
      {more && <div className={k('gl-more')}><button className={k('btn')} disabled={busy} onClick={() => load(page + 1)}>{busy ? '불러오는 중…' : '더 보기'}</button></div>}

      {open && (
        <div className={k('gl-lb')} role="dialog" aria-modal="true" aria-label="그림 크게 보기" onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
          <button className={k('gl-x')} onClick={() => setOpen(null)} aria-label="닫기"><Ic n="x" /></button>
          <div className={k('gl-lb-in')}>
            <div className={k('gl-lb-img')}><img src={open.full || open.src} alt={open.prompt ? open.prompt.slice(0, 80) : 'AI 그림'} /></div>
            <aside>
              <div className={k('gl-who')}><b>{open.mine ? '내 그림' : open.name}</b><span className={k('muted')}>{day(open.at)}{open.task ? ' · ' + open.task : ''}</span></div>
              {open.mine && open.project ? <p className={k('muted')} style={{ fontSize: 13 }}>작품: {open.project} <small>(나만 보여요)</small></p> : null}
              <div className={k('gl-row')}>
                <button className={k('btn') + (open.liked ? ' ' + k('go') : '')} onClick={() => like(open)}><Ic n="heart" />좋아요 {open.likes || ''}</button>
                {open.prompt && <button className={k('btn')} onClick={() => copy(open.prompt)}><Ic n="copy" />설명 복사</button>}
              </div>
              {open.prompt ? <div className={k('gl-prompt')}><small>그림 설명 (프롬프트)</small><p>{open.prompt}</p></div> : null}
              {open.model && <p className={k('muted')} style={{ fontSize: 12 }}>모델 · {open.model}</p>}
              {open.mine && (
                <div className={k('gl-own')}>
                  <label className={k('gl-sw')}>
                    <input type="checkbox" checked={open.public} onChange={(e) => setPub(open, e.target.checked)} />
                    <span aria-hidden="true" /> {open.public ? '공개 중 · 갤러리에 보여요' : '비공개 · 나만 봐요'}
                  </label>
                  <button className={k('btn')} onClick={() => del(open)}><Ic n="trash" />갤러리에서 지우기</button>
                </div>
              )}
              {admin && !open.mine && <div className={k('gl-own')}><button className={k('btn')} onClick={() => hide(open, !open.hidden)}><Ic n="eyeoff" />{open.hidden ? '다시 보이기' : '숨기기 (관리자)'}</button><button className={k('btn')} onClick={() => del(open)}><Ic n="trash" />지우기 (관리자)</button></div>}
              {open.mine && open.public && <p className={k('gl-fine')}>{notice}</p>}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
