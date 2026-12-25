import 'server-only';
import { randomBytes } from 'node:crypto';
import { adminReady } from '@/lib/env';
import { supabaseAdmin } from '@/lib/supabase/server';
import { readPublicUrl, signReadUpload } from '@/lib/storage';
import { CUT_WIDTH, MAX_CUTS, RESERVED, readHref } from './config';
import { demo } from './demo';
import { avg, type Comment, type Cut, type Draft, type Episode, type Report, type Series } from './types';

/**
 * 연재관 데이터 — DB 연동 전에는 예시(demo.ts), 연동 후에는 Supabase(webtoon.read_*).
 * 화면 · API는 이 파일의 함수만 불러요. (떼어 낼 때 이 파일만 바꿔 끼우면 돼요)
 */
const live = () => adminReady();
const db = () => supabaseAdmin();
const nowIso = () => new Date().toISOString();
export const newId = (n = 8): string => {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  const b = randomBytes(n);
  for (let i = 0; i < n; i++) s += a[b[i] % a.length];
  return RESERVED.has(s) ? newId(n) : s;
};
/** 예약 공개는 시각이 되면 저절로 보여요 (숨김만 계속 안 보임) */
const visibleEp = (e: Episode) => e.status !== 'hidden' && !e.deleted_at && Date.parse(e.publish_at) <= Date.now();

/* ───────── 그림 주소 */
export function img(path: string | null | undefined): string | null {
  if (!path || path.startsWith('demo:')) return null;
  if (path.startsWith('mem:')) return readHref('api/img/' + encodeURIComponent(path.slice(4)));
  return readPublicUrl(path);
}
export const thumbOf = (s: Series) => img(s.thumb_path);

/* ───────── 목록 */
async function allSeries(): Promise<Series[]> {
  if (!live()) return demo().series.filter((s) => !s.hidden && !s.paused && !s.deleted_at && s.episodes > 0);
  const { data } = await db().from('read_series').select('*').eq('hidden', false).eq('paused', false).is('deleted_at', null).gt('episodes', 0).order('last_episode_at', { ascending: false, nullsFirst: false }).limit(500);
  return (data || []) as Series[];
}
export const rankScore = (s: Series) => avg(s) * Math.log10(s.follows + s.views / 50 + 10);

export async function homeData() {
  const all = await allSeries();
  const daily = all.filter((s) => s.kind === 'daily');
  const free = all.filter((s) => s.kind === 'free').sort((a, b) => Date.parse(b.last_episode_at || b.created_at) - Date.parse(a.last_episode_at || a.created_at));
  const ranking = all.slice().sort((a, b) => rankScore(b) - rankScore(a));
  const featured = ranking.find((s) => s.kind === 'daily') || ranking[0] || null;
  return { all, daily, done: all.filter((s) => s.kind === 'done'), free, ranking, featured };
}
export async function listByDay(day: string) {
  const all = await allSeries();
  if (day === 'done') return all.filter((s) => s.kind === 'done').sort((a, b) => avg(b) - avg(a));
  return all.filter((s) => s.kind === 'daily' && s.days.includes(day)).sort((a, b) => avg(b) - avg(a));
}
export async function listFree(sort: 'new' | 'rate') {
  const L = (await allSeries()).filter((s) => s.kind === 'free');
  return sort === 'rate' ? L.sort((a, b) => avg(b) - avg(a)) : L.sort((a, b) => Date.parse(b.last_episode_at || '') - Date.parse(a.last_episode_at || ''));
}
export async function ranking(limit = 30) {
  return (await allSeries()).sort((a, b) => rankScore(b) - rankScore(a)).slice(0, limit);
}

/* ───────── 작품 · 회차 */
export async function getSeries(id: string, viewer?: { id: string; isAdmin: boolean } | null) {
  let s: Series | null = null, eps: Episode[] = [], followed = false;
  if (!live()) {
    const M = demo();
    s = M.series.find((x) => x.id === id) || null;
    if (s) { eps = M.episodes.filter((e) => e.series_id === id && !e.deleted_at); followed = !!viewer && M.follows.has(`${id}:${viewer.id}`); }
  } else {
    // 작품 · 회차 목록 · 관심 여부를 한꺼번에 물어요 (차례로 물으면 그만큼 느려요)
    const [{ data }, { data: e }, f] = await Promise.all([
        db().from('read_series').select('*').eq('id', id).maybeSingle(),
        db().from('read_episodes').select('id,series_id,no,title,author_note,thumb_path,ai,status,publish_at,views,rating_sum,rating_count,comments,created_at,cuts').eq('series_id', id).is('deleted_at', null).order('no', { ascending: false }),
        viewer ? db().from('read_follows').select('series_id').eq('series_id', id).eq('user_id', viewer.id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
    s = data as Series | null;
    if (s) { eps = (e || []) as Episode[]; followed = !!f.data; }
  }
  if (!s) return null;
  const owner = !!viewer && (viewer.id === s.author_id || viewer.isAdmin);
  if (s.deleted_at) return null; // 휴지통에 있는 작품은 「내 연재」에서만 보여요
  if ((s.hidden || s.paused) && !owner) return null;
  eps = eps.filter((e) => owner || visibleEp(e)).sort((a, b) => b.no - a.no);
  return { series: s, episodes: eps, followed, owner };
}

export async function getEpisode(id: string, no: number, viewer?: { id: string; isAdmin: boolean } | null) {
  const got = await getSeries(id, viewer);
  if (!got) return null;
  const ep = got.episodes.find((e) => e.no === no);
  if (!ep) return null;
  const nos = got.episodes.map((e) => e.no).sort((a, b) => a - b), i = nos.indexOf(no);
  let full = ep, myRating = 0, comments: Comment[] = [];
  if (!live()) {
    const M = demo();
    myRating = viewer ? M.ratings.get(`${ep.id}:${viewer.id}`) || 0 : 0;
    comments = M.comments.filter((c) => c.episode_id === ep.id && !c.hidden).map((c) => ({ ...c, liked: !!viewer && M.likes.has(`${c.id}:${viewer.id}`), mine: !!viewer && c.user_id === viewer.id }));
  } else {
    const [{ data: e }, r, { data: c }] = await Promise.all([
      db().from('read_episodes').select('*').eq('id', ep.id).single(),
      viewer ? db().from('read_ratings').select('score').eq('episode_id', ep.id).eq('user_id', viewer.id).maybeSingle() : Promise.resolve({ data: null }),
      db().from('read_comments').select('*').eq('episode_id', ep.id).eq('hidden', false).order('created_at', { ascending: false }).limit(100),
    ]);
    full = (e || ep) as Episode;
    myRating = (r.data as { score: number } | null)?.score || 0;
    comments = (c || []) as Comment[];
    if (viewer && comments.length) {
      const { data: lk } = await db().from('read_comment_likes').select('comment_id').eq('user_id', viewer.id).in('comment_id', comments.map((x) => x.id));
      const set = new Set((lk || []).map((x: { comment_id: number }) => x.comment_id));
      comments = comments.map((x) => ({ ...x, liked: set.has(x.id), mine: x.user_id === viewer.id }));
    }
  }
  // 좋아요 10개 이상 중 상위 2개는 BEST로 위에
  const best = comments.filter((c) => c.likes >= 10).sort((a, b) => b.likes - a.likes).slice(0, 2).map((c) => ({ ...c, best: true }));
  const rest = comments.filter((c) => !best.some((b) => b.id === c.id)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return { ...got, episode: full, prev: i > 0 ? nos[i - 1] : null, next: i < nos.length - 1 ? nos[i + 1] : null, myRating, comments: [...best, ...rest] };
}

/* ───────── 독자 반응 */
export async function addView(epId: number) {
  if (!live()) { const M = demo(), e = M.episodes.find((x) => x.id === epId); if (e) { e.views++; const s = M.series.find((x) => x.id === e.series_id); if (s) s.views++; } return; }
  await db().rpc('read_add_view', { ep: epId });
}
export async function setFollow(uid: string, sid: string, on: boolean): Promise<number> {
  if (!live()) {
    const M = demo(), k = `${sid}:${uid}`, s = M.series.find((x) => x.id === sid);
    if (!s) throw new Error('not_found');
    if (on && !M.follows.has(k)) { M.follows.add(k); s.follows++; } else if (!on && M.follows.delete(k)) s.follows--;
    return s.follows;
  }
  const { data, error } = await db().rpc('read_follow', { sid, uid, on_: on });
  if (error) throw error;
  return data as number;
}
export async function rate(uid: string, epId: number, score: number) {
  if (!live()) {
    const M = demo(), k = `${epId}:${uid}`, prev = M.ratings.get(k), e = M.episodes.find((x) => x.id === epId);
    if (!e) throw new Error('not_found');
    const s = M.series.find((x) => x.id === e.series_id)!;
    M.ratings.set(k, score);
    for (const t of [e, s]) { t.rating_sum += score - (prev || 0); if (!prev) t.rating_count++; }
    return { avg: avg(e), count: e.rating_count };
  }
  const { error } = await db().rpc('read_rate', { ep: epId, uid, sc: score });
  if (error) throw error;
  const { data } = await db().from('read_episodes').select('rating_sum,rating_count').eq('id', epId).single();
  return { avg: data ? avg(data) : score, count: data?.rating_count || 1 };
}
export async function addComment(uid: string, nickname: string, epId: number, body: string): Promise<Comment> {
  const c: Comment = { id: 0, episode_id: epId, user_id: uid, nickname, body, likes: 0, hidden: false, created_at: nowIso(), mine: true };
  if (!live()) {
    const M = demo(), e = M.episodes.find((x) => x.id === epId);
    if (!e) throw new Error('not_found');
    c.id = ++M.seq; M.comments.push(c); e.comments++;
    return c;
  }
  const { data, error } = await db().rpc('read_add_comment', { ep: epId, uid, nick: nickname, txt: body });
  if (error) throw error;
  return { ...c, id: data as number };
}
export async function likeComment(uid: string, cid: number): Promise<number> {
  if (!live()) {
    const M = demo(), c = M.comments.find((x) => x.id === cid);
    if (!c) throw new Error('not_found');
    if (!M.likes.has(`${cid}:${uid}`)) { M.likes.add(`${cid}:${uid}`); c.likes++; }
    return c.likes;
  }
  const { data, error } = await db().rpc('read_like_comment', { cid, uid });
  if (error) throw error;
  return data as number;
}
export async function deleteComment(uid: string, cid: number, isAdmin: boolean) {
  if (!live()) { const c = demo().comments.find((x) => x.id === cid); if (c && (c.user_id === uid || isAdmin)) c.hidden = true; return; }
  const q = db().from('read_comments').update({ hidden: true }).eq('id', cid);
  await (isAdmin ? q : q.eq('user_id', uid));
}
export async function report(uid: string | null, type: Report['target_type'], targetId: string, reason: string) {
  const r: Report = { id: 0, target_type: type, target_id: targetId, user_id: uid, reason, status: 'open', created_at: nowIso() };
  if (!live()) { const M = demo(); r.id = ++M.seq; M.reports.unshift(r); return; }
  await db().from('read_reports').insert({ target_type: type, target_id: targetId, user_id: uid, reason });
}

/* ───────── 연재하기: 편집기 → 초안 → 공개 */
export type DraftIn = { source: Draft['source']; ai: boolean; cuts: { w: number; h: number; type: string; bytes: number }[]; art?: { sq?: boolean; vt?: boolean; ep?: boolean } };
/** 세로 대표 이미지 경로에서 정사각형 대표 이미지 경로를 찾아요 (같은 폴더 · art-sq.jpg) */
export const squareOf = (thumb: string | null | undefined) => (thumb && /\/art-vt\.jpg$/.test(thumb) ? thumb.replace(/art-vt\.jpg$/, 'art-sq.jpg') : null);
const extOf = (t: string) => (t === 'image/png' ? 'png' : t === 'image/gif' ? 'gif' : t === 'image/webp' ? 'webp' : 'jpg');

export async function createDraft(uid: string, d: DraftIn) {
  if (!d.cuts.length || d.cuts.length > MAX_CUTS) throw new Error('bad_cuts');
  const id = newId(12);
  const cuts: Cut[] = d.cuts.map((c, i) => ({ path: `${uid}/${id}/${String(i + 1).padStart(3, '0')}.${extOf(c.type)}`, w: Math.round(c.w) || CUT_WIDTH, h: Math.round(c.h) || 0 }));
  const keys = (['sq', 'vt', 'ep'] as const).filter((x) => d.art?.[x]);
  const art: Record<string, string> = {};
  keys.forEach((x) => { art[x] = `${uid}/${id}/art-${x}.jpg`; });
  const draft: Draft = { id, user_id: uid, source: { ...d.source, art }, cuts, ai: !!d.ai, ready: false, used: false, created_at: nowIso() };
  if (!live()) {
    demo().drafts.push({ ...draft, cuts: cuts.map((c) => ({ ...c, path: 'mem:' + c.path.replace(/\//g, '_') })) });
    return { id, uploads: cuts.map((_, i) => ({ url: readHref(`api/drafts/${id}/cut/${i}`), method: 'POST' as const })), art: {} as Record<string, { url: string; method: 'PUT' | 'POST' }> };
  }
  const { error } = await db().from('read_drafts').insert(draft);
  if (error) throw error;
  const uploads = await Promise.all(cuts.map(async (c) => ({ url: await signReadUpload(c.path), method: 'PUT' as const })));
  const artUp: Record<string, { url: string; method: 'PUT' | 'POST' }> = {};
  for (const x of keys) artUp[x] = { url: await signReadUpload(art[x]), method: 'PUT' };
  return { id, uploads, art: artUp };
}
/** 로컬 시연: 그림을 서버 메모리에 */
export function putMemImage(uid: string, draftId: string, i: number, type: string, data: Buffer) {
  const d = demo().drafts.find((x) => x.id === draftId && x.user_id === uid);
  if (!d || !d.cuts[i]) throw new Error('not_found');
  demo().images.set(d.cuts[i].path.slice(4), { type, data });
}
export const memImage = (key: string) => demo().images.get(key) || null;

export async function getDraft(uid: string, id: string): Promise<Draft | null> {
  if (!live()) return demo().drafts.find((x) => x.id === id && x.user_id === uid) || null;
  const { data } = await db().from('read_drafts').select('*').eq('id', id).eq('user_id', uid).maybeSingle();
  return data as Draft | null;
}
export async function markDraftReady(uid: string, id: string) {
  if (!live()) { const d = demo().drafts.find((x) => x.id === id && x.user_id === uid); if (!d) throw new Error('not_found'); d.ready = true; return; }
  const { error } = await db().from('read_drafts').update({ ready: true }).eq('id', id).eq('user_id', uid);
  if (error) throw error;
}
export async function mySeries(uid: string): Promise<Series[]> {
  if (!live()) return demo().series.filter((s) => s.author_id === uid && !s.deleted_at);
  const { data } = await db().from('read_series').select('*').eq('author_id', uid).is('deleted_at', null).order('updated_at', { ascending: false });
  return (data || []) as Series[];
}

export type PublishIn = {
  draftId: string;
  seriesId?: string; // 이어서 올릴 작품 — 없으면 새 작품
  series?: { title: string; description: string; genre: string; age: Series['age']; authorName: string; days: string[]; apply: boolean };
  episode: { title: string; authorNote: string; publishAt?: string | null };
  ai: boolean;
  replaceNo?: number; // 이미 올린 회차의 그림만 다시 올리기
};
/** 내 작품들의 회차 (연재하기 팝업 — 그림만 다시 올릴 회차 고르기) */
export async function myEpisodes(ids: string[]): Promise<Pick<Episode, 'series_id' | 'no' | 'title' | 'author_note' | 'ai' | 'thumb_path'>[]> {
  if (!ids.length) return [];
  if (!live()) return demo().episodes.filter((e) => ids.includes(e.series_id) && !e.deleted_at);
  const { data } = await db().from('read_episodes').select('series_id,no,title,author_note,ai,thumb_path').in('series_id', ids).is('deleted_at', null).order('no', { ascending: true });
  return (data || []) as Pick<Episode, 'series_id' | 'no' | 'title' | 'author_note' | 'ai' | 'thumb_path'>[];
}
export async function publish(uid: string, p: PublishIn): Promise<{ seriesId: string; no: number }> {
  const d = await getDraft(uid, p.draftId);
  if (!d) throw new Error('draft_not_found');
  if (d.used) throw new Error('draft_used');
  if (!d.ready) throw new Error('draft_not_ready');
  const when = p.episode.publishAt && Date.parse(p.episode.publishAt) > Date.now() ? new Date(p.episode.publishAt).toISOString() : nowIso();
  const status: Episode['status'] = Date.parse(when) > Date.now() + 60e3 ? 'scheduled' : 'public';
  let s: Series | null = null;
  if (p.seriesId) {
    s = (await mySeries(uid)).find((x) => x.id === p.seriesId) || null;
    if (!s) throw new Error('series_not_found');
  }
  const base = s ? null : p.series;
  if (!s && !base) throw new Error('series_required');
  const art = d.source.art || {};
  if (live()) {
    if (!art.ep && !p.replaceNo) throw new Error('art_ep_required');
    if ((!s || !squareOf(s.thumb_path)) && !(art.sq && art.vt)) throw new Error('art_cover_required');
  }
  const epThumb = art.ep || d.cuts[0]?.path || null;
  const cover = art.vt || null;
  if (p.replaceNo) {
    if (!s) throw new Error('series_not_found');
    const patch = { cuts: d.cuts, title: p.episode.title, author_note: p.episode.authorNote || null, ...(art.ep ? { thumb_path: art.ep } : {}) };
    if (!live()) {
      const e = demo().episodes.find((x) => x.series_id === s!.id && x.no === p.replaceNo);
      if (!e) throw new Error('episode_not_found');
      Object.assign(e, patch); d.used = true;
      return { seriesId: s.id, no: p.replaceNo };
    }
    const { data: hit, error: e0 } = await db().from('read_episodes').update(patch).eq('series_id', s.id).eq('no', p.replaceNo).select('no');
    if (e0) throw e0;
    if (!hit?.length) throw new Error('episode_not_found');
    await Promise.all([
      db().from('read_series').update({ ai: s.ai || p.ai, updated_at: nowIso(), ...(cover ? { thumb_path: cover } : {}) }).eq('id', s.id),
      db().from('read_drafts').update({ used: true }).eq('id', d.id),
    ]);
    return { seriesId: s.id, no: p.replaceNo };
  }

  if (!live()) {
    const M = demo();
    if (!s) {
      s = { id: newId(), author_id: uid, author_name: base!.authorName, title: base!.title, description: base!.description, genre: base!.genre, age: base!.age, ai: p.ai, kind: 'free', days: base!.days, review: base!.apply ? 'pending' : 'none', hidden: false, thumb_path: d.cuts[0]?.path || null, episodes: 0, follows: 0, views: 0, rating_sum: 0, rating_count: 0, last_episode_at: null, created_at: nowIso() };
      M.series.unshift(s);
    }
    const no = Math.max(0, ...M.episodes.filter((e) => e.series_id === s!.id && !e.deleted_at).map((e) => e.no)) + 1;
    M.episodes.push({ id: ++M.seq, series_id: s.id, no, title: p.episode.title, author_note: p.episode.authorNote || null, cuts: d.cuts, thumb_path: d.cuts[0]?.path || null, ai: p.ai, status, publish_at: when, views: 0, rating_sum: 0, rating_count: 0, comments: 0, created_at: nowIso() });
    s.episodes = no; s.last_episode_at = when; s.ai = s.ai || p.ai; d.used = true;
    return { seriesId: s.id, no };
  }

  const sb = db();
  if (!s) {
    const row = { id: newId(), author_id: uid, author_name: base!.authorName, title: base!.title, description: base!.description, genre: base!.genre, age: base!.age, ai: p.ai, kind: 'free', days: base!.days, review: base!.apply ? 'pending' : 'none', thumb_path: cover || d.cuts[0]?.path || null, source_project: d.source.project || null };
    const { data, error } = await sb.from('read_series').insert(row).select('*').single();
    if (error) throw error;
    s = data as Series;
  }
  const { data: last } = await sb.from('read_episodes').select('no').eq('series_id', s.id).is('deleted_at', null).order('no', { ascending: false }).limit(1).maybeSingle();
  const no = ((last as { no: number } | null)?.no || 0) + 1;
  const { error: e2 } = await sb.from('read_episodes').insert({ series_id: s.id, no, title: p.episode.title, author_note: p.episode.authorNote || null, cuts: d.cuts, thumb_path: epThumb, ai: p.ai, status, publish_at: when });
  if (e2) throw e2;
  await Promise.all([
    sb.from('read_series').update({ episodes: no, last_episode_at: when, ai: s.ai || p.ai, updated_at: nowIso(), ...(cover ? { thumb_path: cover } : {}) }).eq('id', s.id),
    sb.from('read_drafts').update({ used: true }).eq('id', d.id),
  ]);
  return { seriesId: s.id, no };
}

/* ───────── 작가가 올린 작품 · 회차 고치기 (본인 것만 — 관리자는 모두) */
export type SeriesPatch = Partial<Pick<Series, 'title' | 'description' | 'genre' | 'age' | 'author_name' | 'paused'>>;
export type EpisodePatch = { title?: string; author_note?: string | null; hidden?: boolean; publishAt?: string };
async function ownSeries(uid: string, isAdmin: boolean, id: string): Promise<Series> {
  const s = live() ? ((await db().from('read_series').select('*').eq('id', id).maybeSingle()).data as Series | null) : demo().series.find((x) => x.id === id) || null;
  if (!s || (s.author_id !== uid && !isAdmin)) throw new Error('not_found');
  return s;
}
export async function updateSeries(uid: string, isAdmin: boolean, id: string, patch: SeriesPatch) {
  const s = await ownSeries(uid, isAdmin, id);
  if (!live()) { Object.assign(s, patch); return; }
  const { error } = await db().from('read_series').update({ ...patch, updated_at: nowIso() }).eq('id', id);
  if (error) throw error;
}
export async function updateEpisode(uid: string, isAdmin: boolean, id: string, no: number, patch: EpisodePatch) {
  await ownSeries(uid, isAdmin, id);
  const row: Record<string, unknown> = {};
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.author_note !== undefined) row.author_note = patch.author_note;
  if (!live()) {
    const e = demo().episodes.find((x) => x.series_id === id && x.no === no);
    if (!e) throw new Error('not_found');
    Object.assign(e, row);
    if (patch.publishAt !== undefined) e.publish_at = patch.publishAt;
    if (patch.hidden !== undefined || patch.publishAt !== undefined) e.status = (patch.hidden ?? e.status === 'hidden') ? 'hidden' : Date.parse(e.publish_at) > Date.now() + 60e3 ? 'scheduled' : 'public';
    return;
  }
  if (patch.hidden !== undefined || patch.publishAt !== undefined) {
    const { data } = await db().from('read_episodes').select('publish_at,status').eq('series_id', id).eq('no', no).maybeSingle();
    if (!data) throw new Error('not_found');
    const cur = data as { publish_at: string; status: Episode['status'] };
    const at = patch.publishAt !== undefined ? patch.publishAt : cur.publish_at;
    if (patch.publishAt !== undefined) row.publish_at = at;
    const hide = patch.hidden !== undefined ? patch.hidden : cur.status === 'hidden';
    row.status = hide ? 'hidden' : Date.parse(at) > Date.now() + 60e3 ? 'scheduled' : 'public';
  }
  if (!Object.keys(row).length) return;
  const { error } = await db().from('read_episodes').update(row).eq('series_id', id).eq('no', no);
  if (error) throw error;
}

/* ───────── 휴지통 — 넣으면 독자에게 안 보이고, 30일 안에는 되살릴 수 있어요 */
export const TRASH_DAYS = 30;
const trashEdge = () => new Date(Date.now() - TRASH_DAYS * 864e5).toISOString();
export async function trashSeries(uid: string, isAdmin: boolean, id: string, on: boolean) {
  const s = await ownSeries(uid, isAdmin, id);
  if (!live()) { s.deleted_at = on ? nowIso() : null; return; }
  const { error } = await db().from('read_series').update({ deleted_at: on ? nowIso() : null, updated_at: nowIso() }).eq('id', id);
  if (error) throw error;
}
/** 회차 번호 다시 매기기 — 보이는 회차를 1화부터 빈 번호 없이. order가 있으면 그 순서대로(지금 번호들을 원하는 차례로 적은 것).
 *  휴지통의 회차는 9001번부터 뒤로 밀어 둬서 번호가 겹치지 않아요 */
const TRASH_NO = 9000;
export async function renumber(id: string, order?: number[]) {
  if (!live()) {
    const M = demo(), L = M.episodes.filter((e) => e.series_id === id);
    const liveL = L.filter((e) => !e.deleted_at).sort((a, b) => (order ? order.indexOf(a.no) - order.indexOf(b.no) : a.no - b.no));
    liveL.forEach((e, n) => { e.no = n + 1; });
    L.filter((e) => e.deleted_at).forEach((e, n) => { e.no = TRASH_NO + n + 1; });
    const s = M.series.find((x) => x.id === id); if (s) s.episodes = liveL.length;
    return;
  }
  const sb = db();
  const { data } = await sb.from('read_episodes').select('id,no,deleted_at,publish_at').eq('series_id', id).order('no', { ascending: true });
  const all = (data || []) as { id: number; no: number; deleted_at: string | null; publish_at: string }[];
  const liveL = all.filter((e) => !e.deleted_at), dead = all.filter((e) => e.deleted_at);
  if (order) {
    if (order.length !== liveL.length || liveL.some((e) => !order.includes(e.no))) throw new Error('bad_order');
    liveL.sort((a, b) => order.indexOf(a.no) - order.indexOf(b.no));
  }
  const want = new Map<number, number>();
  liveL.forEach((e, n) => want.set(e.id, n + 1));
  dead.forEach((e, n) => want.set(e.id, TRASH_NO + n + 1));
  const move = all.filter((e) => want.get(e.id) !== e.no);
  if (move.length) {
    // 번호가 겹치면 안 되니, 먼저 멀리 치워 두고 제자리에 놓아요
    for (const e of move) { const { error } = await sb.from('read_episodes').update({ no: 100000 + e.id }).eq('id', e.id); if (error) throw error; }
    for (const e of move) { const { error } = await sb.from('read_episodes').update({ no: want.get(e.id)! }).eq('id', e.id); if (error) throw error; }
  }
  const last = liveL.map((e) => e.publish_at).sort().pop() || null;
  await sb.from('read_series').update({ episodes: liveL.length, last_episode_at: last, updated_at: nowIso() }).eq('id', id);
}
/** 회차 순서 바꾸기 · 몇 화인지 바꾸기 */
export async function reorderEpisodes(uid: string, isAdmin: boolean, id: string, order: number[]) {
  await ownSeries(uid, isAdmin, id);
  await renumber(id, order);
}
export async function trashEpisode(uid: string, isAdmin: boolean, id: string, no: number, on: boolean) {
  await ownSeries(uid, isAdmin, id);
  if (!live()) { const e = demo().episodes.find((x) => x.series_id === id && x.no === no); if (!e) throw new Error('not_found'); e.deleted_at = on ? nowIso() : null; if (!on) e.no = 8999; await renumber(id); return; }
  // 되살리는 회차는 맨 뒤 번호로 들어가요 (8999 → 다시 매기면 마지막 화)
  const { data, error } = await db().from('read_episodes').update(on ? { deleted_at: nowIso() } : { deleted_at: null, no: 8999 }).eq('series_id', id).eq('no', no).select('no');
  if (error) throw error;
  if (!data?.length) throw new Error('not_found');
  await renumber(id); // 지우면 뒤 회차가 앞으로 당겨져요 (2화 → 1화)
}
/** 완전히 지우기 — 휴지통에 있는 것만 (되살릴 수 없어요) */
export async function purgeSeries(uid: string, isAdmin: boolean, id: string) {
  const s = await ownSeries(uid, isAdmin, id);
  if (!s.deleted_at) throw new Error('not_found');
  if (!live()) { const M = demo(); M.series = M.series.filter((x) => x.id !== id); M.episodes = M.episodes.filter((x) => x.series_id !== id); return; }
  const { error } = await db().from('read_series').delete().eq('id', id).not('deleted_at', 'is', null);
  if (error) throw error;
}
export async function purgeEpisode(uid: string, isAdmin: boolean, id: string, no: number) {
  await ownSeries(uid, isAdmin, id);
  if (!live()) { const M = demo(); M.episodes = M.episodes.filter((x) => !(x.series_id === id && x.no === no && x.deleted_at)); return; }
  const { error } = await db().from('read_episodes').delete().eq('series_id', id).eq('no', no).not('deleted_at', 'is', null);
  if (error) throw error;
}
/** 내 휴지통 — 여는 김에 30일 지난 것은 완전히 지워요 */
export async function myTrash(uid: string): Promise<{ series: Series[]; episodes: (Pick<Episode, 'series_id' | 'no' | 'title' | 'deleted_at'> & { series_title: string })[] }> {
  if (!live()) {
    const M = demo(), mine = M.series.filter((s) => s.author_id === uid);
    return { series: mine.filter((s) => s.deleted_at), episodes: M.episodes.filter((e) => e.deleted_at && mine.some((s) => s.id === e.series_id && !s.deleted_at)).map((e) => ({ series_id: e.series_id, no: e.no, title: e.title, deleted_at: e.deleted_at, series_title: mine.find((s) => s.id === e.series_id)?.title || '' })) };
  }
  const sb = db(), edge = trashEdge();
  const { data: all } = await sb.from('read_series').select('*').eq('author_id', uid);
  const mine = (all || []) as Series[], ids = mine.map((s) => s.id);
  const old = mine.filter((s) => s.deleted_at && s.deleted_at < edge).map((s) => s.id);
  await Promise.all([
    old.length ? sb.from('read_series').delete().in('id', old) : null,
    ids.length ? sb.from('read_episodes').delete().in('series_id', ids).lt('deleted_at', edge) : null,
  ]);
  const { data: eps } = ids.length ? await sb.from('read_episodes').select('series_id,no,title,deleted_at').in('series_id', ids).not('deleted_at', 'is', null).order('deleted_at', { ascending: false }) : { data: [] };
  const live2 = mine.filter((s) => !old.includes(s.id));
  return {
    series: live2.filter((s) => s.deleted_at),
    episodes: ((eps || []) as Pick<Episode, 'series_id' | 'no' | 'title' | 'deleted_at'>[]).filter((e) => live2.some((s) => s.id === e.series_id && !s.deleted_at)).map((e) => ({ ...e, series_title: live2.find((s) => s.id === e.series_id)?.title || '' })),
  };
}

/** 이미지 다시 올리기 — 올릴 주소 받기 (새 폴더에 올려서 예전 그림이 남아 보이지 않게) */
export async function signArt(uid: string, isAdmin: boolean, id: string, kind: 'cover' | 'ep') {
  const s = await ownSeries(uid, isAdmin, id);
  if (!live()) throw new Error('art_demo');
  const dir = `${s.author_id}/e${newId(10)}`;
  const names = kind === 'cover' ? (['vt', 'sq'] as const) : (['ep'] as const);
  const up: Record<string, { url: string; method: 'PUT' }> = {};
  for (const n of names) up[n] = { url: await signReadUpload(`${dir}/art-${n}.jpg`), method: 'PUT' };
  return { dir, up };
}
/** 올린 이미지를 작품 · 회차에 걸기 */
export async function setArt(uid: string, isAdmin: boolean, id: string, dir: string, epNo?: number) {
  const s = await ownSeries(uid, isAdmin, id);
  if (!live()) throw new Error('art_demo');
  if (!new RegExp(`^${s.author_id}/e[a-z0-9]{6,16}$`, 'i').test(dir)) throw new Error('not_found');
  if (epNo) { const { error } = await db().from('read_episodes').update({ thumb_path: `${dir}/art-ep.jpg` }).eq('series_id', id).eq('no', epNo); if (error) throw error; return; }
  const { error } = await db().from('read_series').update({ thumb_path: `${dir}/art-vt.jpg`, updated_at: nowIso() }).eq('id', id);
  if (error) throw error;
}

/* ───────── 관리자 */
export async function adminRead() {
  if (!live()) {
    const M = demo();
    const reports = M.reports.map((r) => withTarget(r, M.series, M.episodes, M.comments));
    return { reports, pending: M.series.filter((s) => s.review === 'pending'), hidden: M.series.filter((s) => s.hidden), stats: { series: M.series.length, episodes: M.episodes.length, comments: M.comments.length } };
  }
  const sb = db();
  const [{ data: r }, { data: p }, { data: h }, a, b, c] = await Promise.all([
    sb.from('read_reports').select('*').order('created_at', { ascending: false }).limit(100),
    sb.from('read_series').select('*').eq('review', 'pending').order('updated_at', { ascending: true }),
    sb.from('read_series').select('*').eq('hidden', true).limit(50),
    sb.from('read_series').select('id', { count: 'exact', head: true }),
    sb.from('read_episodes').select('id', { count: 'exact', head: true }),
    sb.from('read_comments').select('id', { count: 'exact', head: true }),
  ]);
  const reports = (r || []) as Report[];
  const cids = reports.filter((x) => x.target_type === 'comment').map((x) => +x.target_id), eids = reports.filter((x) => x.target_type === 'episode').map((x) => +x.target_id);
  const [{ data: cs }, { data: es }] = await Promise.all([
    cids.length ? sb.from('read_comments').select('id,episode_id,body,nickname,hidden').in('id', cids) : Promise.resolve({ data: [] }),
    eids.length ? sb.from('read_episodes').select('id,series_id,no,title,status').in('id', eids) : Promise.resolve({ data: [] }),
  ]);
  const epOfC = ((cs || []) as Comment[]).map((x) => x.episode_id);
  const { data: es2 } = epOfC.length ? await sb.from('read_episodes').select('id,series_id,no,title,status').in('id', epOfC) : { data: [] };
  const EPS = [...((es || []) as Episode[]), ...((es2 || []) as Episode[])];
  return { reports: reports.map((x) => withTarget(x, [], EPS, (cs || []) as Comment[])), pending: (p || []) as Series[], hidden: (h || []) as Series[], stats: { series: a.count || 0, episodes: b.count || 0, comments: c.count || 0 } };
}
function withTarget(r: Report, S: Series[], E: Episode[], C: Comment[]): Report {
  if (r.target_type === 'series') return { ...r, label: S.find((s) => s.id === r.target_id)?.title || `작품 ${r.target_id}`, href: readHref(r.target_id) };
  if (r.target_type === 'episode') { const e = E.find((x) => String(x.id) === r.target_id); return { ...r, label: e ? `${e.title}` : `회차 ${r.target_id}`, href: e ? readHref(`${e.series_id}/${e.no}`) : undefined }; }
  const c = C.find((x) => String(x.id) === r.target_id), e = c && E.find((x) => x.id === c.episode_id);
  return { ...r, label: c ? `「${c.body.slice(0, 40)}」 — ${c.nickname}${c.hidden ? ' (숨김)' : ''}` : `댓글 ${r.target_id}`, href: e ? readHref(`${e.series_id}/${e.no}`) : undefined };
}
export async function adminSetSeries(id: string, patch: Partial<Pick<Series, 'hidden' | 'kind' | 'review' | 'review_note' | 'days'>>) {
  if (!live()) { const s = demo().series.find((x) => x.id === id); if (s) Object.assign(s, patch); return; }
  await db().from('read_series').update({ ...patch, updated_at: nowIso() }).eq('id', id);
}
export async function adminHideComment(id: number) {
  if (!live()) { const c = demo().comments.find((x) => x.id === id); if (c) c.hidden = true; return; }
  await db().from('read_comments').update({ hidden: true }).eq('id', id);
}
export async function adminSetReport(id: number, status: Report['status']) {
  if (!live()) { const r = demo().reports.find((x) => x.id === id); if (r) r.status = status; return; }
  await db().from('read_reports').update({ status, handled_at: nowIso() }).eq('id', id);
}
