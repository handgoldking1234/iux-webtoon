import { NextResponse } from 'next/server';
import { getMe } from '@/lib/auth';
import { galleryImageUrl } from '@/lib/gallery';

export const dynamic = 'force-dynamic';

/** 갤러리 그림 — 공개 그림(또는 본인 그림)만 잠깐 쓰는 주소로 넘겨요. ?s=1이면 작은 그림 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, u = new URL(req.url);
  const me = await getMe().catch(() => null);
  const url = await galleryImageUrl(id, u.searchParams.get('s') === '1', me && me.mode === 'cloud' ? me.profile.id : null, !!me?.isAdmin).catch(() => null);
  if (!url) return new NextResponse('not found', { status: 404 });
  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'private, max-age=1800' } });
}
