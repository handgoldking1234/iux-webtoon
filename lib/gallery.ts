import 'server-only';
import { randomBytes } from 'node:crypto';
import { adminReady } from '@/lib/env';
import type { Profile } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/server';
import { putPrivate, removePrivate, signPrivate } from '@/lib/storage';

/**
 * 갤러리 — AI로 만든 그림을 서로 보는 곳.
 * AI 그림을 만들면 자동으로 저장돼요 (기본 공개 · 회원 설정 gallery_public이 false면 비공개로).
 * 그림은 비공개 저장소({회원 id}/gallery/{id}.jpg)에 두고, 공개 그림(또는 본인 그림)만 /read/api/gallery/img/{id}로 보여 줘요.
 */
export const GALLERY_PAGE = 40;
export const GALLERY_NOTICE = '갤러리에 공개된 그림은 바로웹툰을 알리는 데(홈페이지 · SNS · 광고 · 소개 자료 등) 따로 동의를 받지 않고 쓰일 수 있어요. 원하지 않으면 「내 그림」에서 비공개로 바꿔 주세요. 비공개 그림은 다른 사람에게 보이지 않고 홍보에도 쓰지 않아요.';

const db = () => supabaseAdmin();
const newId = () => {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789', b = randomBytes(14);
  let s = '';
  for (let i = 0; i < 14; i++) s += a[b[i] % a.length];
  return s;
};

export type GalleryRow = {
  id: string; owner_id: string; path: string; thumb_path: string | null; width: number | null; height: number | null;
  prompt: string | null; model: string | null; task: string | null; project_title: string | null;
  public: boolean; hidden: boolean; likes: number; created_at: string; profiles?: { name: string | null } | null;
};
export type GalleryItem = {
  id: string; w: number; h: number; prompt: string; model: string; task: string; name: string; at: string;
  likes: number; liked: boolean; mine: boolean; public: boolean; hidden: boolean; project?: string;
  src: string; full: string;   // 1시간 쓰는 주소
};

/* 그림을 jpg로 줄여요 — sharp가 없으면 원본 그대로 */
async function shrink(bytes: Uint8Array, mime: string, max: number, q: number): Promise<{ data: Uint8Array; type: string; w: number; h: number }> {
  try {
    const sharp = (await import('sharp')).default;
    const img = sharp(Buffer.from(bytes)).rotate();
    const out = await img.resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: q, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(out.data), type: 'image/jpeg', w: out.info.width, h: out.info.height };
  } catch {
    return { data: bytes, type: mime || 'image/png', w: 0, h: 0 };
  }
}

/** AI 그림을 만든 직후 서버가 불러요 (응답을 보낸 뒤에 돌아서 기다리지 않아요) */
export async function saveToGallery(p: Profile, bytes: ArrayBuffer | Uint8Array, mime: string, info: { prompt: string; model: string; task?: string; project?: string; w: number; h: number }) {
  if (!adminReady() || !p?.id || p.id === 'guest' || p.id === 'local') return;
  const id = newId(), src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const big = await shrink(src, mime, 1600, 86), small = await shrink(src, mime, 520, 78);
  const ext = big.type === 'image/jpeg' ? 'jpg' : (mime.split('/')[1] || 'png');
  const path = `${p.id}/gallery/${id}.${ext}`, thumb = small.data === src ? path : `${p.id}/gallery/${id}_t.jpg`;
  await putPrivate(path, big.data, big.type);
  if (thumb !== path) await putPrivate(thumb, small.data, small.type);
  const isPublic = (p as Profile & { gallery_public?: boolean }).gallery_public !== false;
  const { error } = await db().from('gallery').insert({
    id, owner_id: p.id, path, thumb_path: thumb, width: big.w || info.w, height: big.h || info.h,
    prompt: (info.prompt || '').replace(/\s+\n/g, '\n').trim().slice(0, 4000), model: info.model.slice(0, 60), task: (info.task || '').slice(0, 24),
    project_title: (info.project || '').slice(0, 80), public: isPublic,
  });
  if (error) { await removePrivate(thumb !== path ? [path, thumb] : [path]); throw new Error(error.message); }
}

const TASK: Record<string, string> = { image: '그림', cut: '컷 그림', sb: '콘티 컷', sheet: '캐릭터 시트', ch: '캐릭터 시트', bg: '배경', scene: '장면' };
async function view(r: GalleryRow, meId: string | null, liked: Set<string>): Promise<GalleryItem> {
  const mine = !!meId && r.owner_id === meId;
  return {
    id: r.id, w: r.width || 768, h: r.height || 1024, prompt: r.prompt || '', model: r.model || '', task: TASK[r.task || ''] || r.task || '',
    name: r.profiles?.name?.trim() || '바로웹툰 작가', at: r.created_at, likes: r.likes, liked: liked.has(r.id), mine, public: r.public, hidden: r.hidden,
    ...(mine ? { project: r.project_title || '' } : {}),
    src: (await signPrivate(r.thumb_path || r.path, 3600)) || '', full: (await signPrivate(r.path, 3600)) || '',
  };
}

/** 목록 — tab: all(공개) · mine(내 그림) · sort: new · top */
export async function listGallery(o: { tab: 'all' | 'mine'; sort: 'new' | 'top'; page: number; q: string; meId: string | null; admin: boolean }) {
  if (!adminReady()) return { items: [] as GalleryItem[], more: false, total: 0 };
  let s = db().from('gallery').select('id,owner_id,path,thumb_path,width,height,prompt,model,task,project_title,public,hidden,likes,created_at,profiles(name)', { count: 'exact' });
  if (o.tab === 'mine') { if (!o.meId) return { items: [], more: false, total: 0 }; s = s.eq('owner_id', o.meId); }
  else s = s.eq('public', true).eq('hidden', false);
  const q = o.q.trim().replace(/[%_,()]/g, ' ').slice(0, 40);
  if (q) s = s.ilike('prompt', `%${q}%`);
  s = o.sort === 'top' ? s.order('likes', { ascending: false }).order('created_at', { ascending: false }) : s.order('created_at', { ascending: false });
  const from = Math.max(0, o.page) * GALLERY_PAGE;
  const { data, count, error } = await s.range(from, from + GALLERY_PAGE - 1);
  if (error) throw new Error(error.message);
  const rows = (data || []) as unknown as GalleryRow[];
  let liked = new Set<string>();
  if (o.meId && rows.length) {
    const { data: L } = await db().from('gallery_likes').select('gallery_id').eq('user_id', o.meId).in('gallery_id', rows.map((r) => r.id));
    liked = new Set((L || []).map((x: { gallery_id: string }) => x.gallery_id));
  }
  return { items: await Promise.all(rows.map((r) => view(r, o.meId, liked))), more: from + rows.length < (count || 0), total: count || 0 };
}

/** 그림 주소 — 공개 그림 · 본인 그림 · 관리자만 */
export async function galleryImageUrl(id: string, small: boolean, meId: string | null, admin: boolean): Promise<string | null> {
  if (!adminReady() || !/^[a-z0-9]{6,20}$/.test(id)) return null;
  const { data } = await db().from('gallery').select('owner_id,path,thumb_path,public,hidden').eq('id', id).maybeSingle();
  if (!data) return null;
  const ok = (data.public && !data.hidden) || (meId && data.owner_id === meId) || admin;
  if (!ok) return null;
  return signPrivate(small && data.thumb_path ? data.thumb_path : data.path, 3600);
}

async function own(id: string, meId: string) {
  const { data } = await db().from('gallery').select('id,owner_id,path,thumb_path').eq('id', id).maybeSingle();
  if (!data || data.owner_id !== meId) throw new Error('not_found');
  return data as { id: string; owner_id: string; path: string; thumb_path: string | null };
}
export async function setPublic(meId: string, id: string, on: boolean) { await own(id, meId); await db().from('gallery').update({ public: on }).eq('id', id); }
export async function setAllPublic(meId: string, on: boolean) { const { count } = await db().from('gallery').update({ public: on }, { count: 'exact' }).eq('owner_id', meId); return count || 0; }
export async function setDefaultPublic(meId: string, on: boolean) { await db().from('profiles').update({ gallery_public: on }).eq('id', meId); }
export async function removeItem(meId: string, id: string, admin: boolean) {
  const { data } = await db().from('gallery').select('id,owner_id,path,thumb_path').eq('id', id).maybeSingle();
  if (!data || (data.owner_id !== meId && !admin)) throw new Error('not_found');
  await db().from('gallery').delete().eq('id', id);
  await removePrivate([data.path, data.thumb_path].filter((x, i, a): x is string => !!x && a.indexOf(x) === i));
}
export async function setHidden(id: string, on: boolean) { await db().from('gallery').update({ hidden: on }).eq('id', id); }
export async function toggleLike(meId: string, id: string): Promise<{ liked: boolean; likes: number }> {
  const { data: g } = await db().from('gallery').select('id,public,hidden,owner_id').eq('id', id).maybeSingle();
  if (!g || ((!g.public || g.hidden) && g.owner_id !== meId)) throw new Error('not_found');
  const { data: had } = await db().from('gallery_likes').select('gallery_id').eq('gallery_id', id).eq('user_id', meId).maybeSingle();
  if (had) await db().from('gallery_likes').delete().eq('gallery_id', id).eq('user_id', meId);
  else await db().from('gallery_likes').insert({ gallery_id: id, user_id: meId });
  const { count } = await db().from('gallery_likes').select('gallery_id', { count: 'exact', head: true }).eq('gallery_id', id);
  await db().from('gallery').update({ likes: count || 0 }).eq('id', id);
  return { liked: !had, likes: count || 0 };
}
export async function galleryCounts(meId: string) {
  const [{ count: all }, { count: pub }] = await Promise.all([
    db().from('gallery').select('id', { count: 'exact', head: true }).eq('owner_id', meId),
    db().from('gallery').select('id', { count: 'exact', head: true }).eq('owner_id', meId).eq('public', true),
  ]);
  return { all: all || 0, public: pub || 0 };
}
