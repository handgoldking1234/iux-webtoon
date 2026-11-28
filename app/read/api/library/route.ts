import { safeKey } from '@/lib/api';
import { signDownload } from '@/lib/storage';
import { supabaseServer } from '@/lib/supabase/server';
import { body, err, ok, withMe } from '../_h';

const MAX = 400;

/** 내 라이브러리 — 편집기에서 만든 · 올린 그림을 작품별로 (연재관에서 썸네일 · 원고 그림으로 고를 때 써요)
 *  project 없이 부르면 작품 목록, project를 주면 그 작품에 쓰인 그림 키 목록 ('all' = 내 그림 전부) */
export async function POST(req: Request) {
  return withMe(async (me) => {
    if (me.mode !== 'cloud') return ok({ projects: [], keys: [] });
    const b = await body<{ project?: string }>(req);
    const sb = await supabaseServer();
    if (!b.project) {
      const { data } = await sb.from('projects').select('id,title').is('deleted_at', null).order('updated_at', { ascending: false });
      return ok({ projects: (data || []).map((p) => ({ id: p.id as string, title: (p.title as string) || '제목 없음' })) });
    }
    const { data: assets } = await sb.from('assets').select('key,mime').eq('owner_id', me.profile.id).limit(5000);
    let keys = ((assets || []) as { key: string; mime: string | null }[]).filter((a) => !a.mime || /^image\/|octet-stream/.test(a.mime)).map((a) => a.key);
    if (b.project !== 'all') {
      if (!safeKey(b.project)) return err('bad', '작품을 찾을 수 없어요');
      const { data: p } = await sb.from('projects').select('data_path').eq('id', b.project).maybeSingle();
      if (!p?.data_path || !String(p.data_path).startsWith(me.profile.id + '/')) return err('not_found', '작품을 찾을 수 없어요', 404);
      const url = await signDownload(p.data_path as string, 60);
      const txt = url ? await fetch(url).then((r) => (r.ok ? r.text() : '')).catch(() => '') : '';
      if (!txt) return err('not_found', '작품 파일을 열지 못했어요', 404);
      // 작품 파일 안에 나오는 순서대로 (앞 회차 · 앞 컷이 먼저)
      keys = keys.map((k) => [k, txt.indexOf(`"${k}"`)] as const).filter((x) => x[1] >= 0).sort((a, c) => a[1] - c[1]).map((x) => x[0]);
    }
    return ok({ keys: keys.slice(0, MAX), more: Math.max(0, keys.length - MAX) });
  });
}
