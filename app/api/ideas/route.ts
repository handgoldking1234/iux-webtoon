import { NextResponse } from 'next/server';
import { apiMe, err, isRes, safeKey } from '@/lib/api';
import { supabaseServer } from '@/lib/supabase/server';

const COLS = 'id,title,body,star,grp,sort,work_id,created_at,updated_at';

/** 내 아이디어 노트 (지운 것 빼고) */
export async function GET() {
  const me = await apiMe();
  if (isRes(me)) return me;
  if (me.mode !== 'cloud') return NextResponse.json({ ideas: [], local: true });
  const sb = await supabaseServer();
  const { data, error } = await sb.from('ideas').select(COLS).is('deleted_at', null).order('sort', { ascending: true }).limit(1000);
  if (error) return err('db', error.message, 500);
  return NextResponse.json({ ideas: data });
}

type In = { id?: unknown; title?: unknown; body?: unknown; star?: unknown; grp?: unknown; sort?: unknown; work_id?: unknown };

/** 저장 — 한 번에 여러 개(최대 100개)를 넣거나 고쳐요 */
export async function PUT(req: Request) {
  const me = await apiMe();
  if (isRes(me)) return me;
  if (me.mode !== 'cloud') return NextResponse.json({ ok: true, local: true });
  const b = await req.json().catch(() => ({}));
  const list: In[] = Array.isArray(b.ideas) ? b.ideas.slice(0, 100) : [];
  const rows = [];
  for (const x of list) {
    const id = String(x.id || '');
    if (!safeKey(id)) return err('bad_id', '아이디어 id가 올바르지 않아요');
    const body = x.body && typeof x.body === 'object' ? x.body : {};
    if (JSON.stringify(body).length > 60_000) return err('too_large', '아이디어 하나가 너무 길어요', 413);
    rows.push({
      id, owner_id: me.profile.id,
      title: String(x.title || '').slice(0, 120), body,
      star: !!x.star, grp: String(x.grp || '').slice(0, 30),
      sort: Number.isFinite(+(x.sort as number)) ? +(x.sort as number) : 0,
      work_id: typeof x.work_id === 'string' && safeKey(x.work_id) ? x.work_id : null,
      deleted_at: null, updated_at: new Date().toISOString(),
    });
  }
  if (!rows.length) return NextResponse.json({ ok: true });
  const sb = await supabaseServer();
  const { error } = await sb.from('ideas').upsert(rows);
  if (error) return err('db', error.message, 500);
  return NextResponse.json({ ok: true });
}

/** 지우기 — ?id=… */
export async function DELETE(req: Request) {
  const me = await apiMe();
  if (isRes(me)) return me;
  const id = new URL(req.url).searchParams.get('id') || '';
  if (!safeKey(id) || me.mode !== 'cloud') return NextResponse.json({ ok: true });
  const sb = await supabaseServer();
  const { error } = await sb.from('ideas').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  if (error) return err('db', error.message, 500);
  return NextResponse.json({ ok: true });
}
