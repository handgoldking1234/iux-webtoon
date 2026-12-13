import { getMe } from '@/lib/auth';
import { galleryCounts, listGallery, removeItem, setAllPublic, setDefaultPublic, setHidden, setPublic, toggleLike } from '@/lib/gallery';
import { body, err, fail, ok, withMe } from '../_h';

export const dynamic = 'force-dynamic';

/** 갤러리 목록 — 공개 그림은 로그인 없이도, 내 그림은 로그인해야 */
export async function GET(req: Request) {
  try {
    const u = new URL(req.url), me = await getMe();
    const tab = u.searchParams.get('tab') === 'mine' ? 'mine' : 'all';
    if (tab === 'mine' && !me) return err('unauthorized', '로그인이 필요해요', 401);
    const meId = me && me.mode === 'cloud' ? me.profile.id : null;
    const r = await listGallery({ tab, sort: u.searchParams.get('sort') === 'top' ? 'top' : 'new', page: Math.max(0, +(u.searchParams.get('page') || 0) || 0), q: u.searchParams.get('q') || '', meId, admin: !!me?.isAdmin });
    const extra = tab === 'mine' && meId ? { counts: await galleryCounts(meId), defaultPublic: me!.profile.gallery_public !== false } : {};
    return ok({ ...r, ...extra, admin: !!me?.isAdmin, signedIn: !!meId });
  } catch (e) { return fail(e); }
}

type B = { act?: string; id?: string; on?: boolean };
/** 공개 · 비공개 · 기본값 · 좋아요 · 지우기 · (관리자) 숨기기 */
export async function POST(req: Request) {
  return withMe(async (me) => {
    if (me.mode !== 'cloud') return err('not_configured', '회원 기능이 연결된 뒤에 쓸 수 있어요', 503);
    const b = await body<B>(req), id = String(b.id || ''), on = b.on !== false, uid = me.profile.id;
    switch (b.act) {
      case 'public': await setPublic(uid, id, on); return ok({ ok: true });
      case 'all': return ok({ ok: true, changed: await setAllPublic(uid, on) });
      case 'default': await setDefaultPublic(uid, on); return ok({ ok: true });
      case 'like': return ok(await toggleLike(uid, id));
      case 'delete': await removeItem(uid, id, me.isAdmin); return ok({ ok: true });
      case 'hide': if (!me.isAdmin) return err('forbidden', '관리자만 할 수 있어요', 403); await setHidden(id, on); return ok({ ok: true });
      default: return err('bad_request', '알 수 없는 요청이에요');
    }
  });
}
