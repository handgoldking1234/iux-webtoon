import type { Metadata } from 'next';
import { getMe } from '@/lib/auth';
import { GALLERY_NOTICE } from '@/lib/gallery';
import Gallery from '../_ui/Gallery';
import { k } from '../_ui/k';

export const metadata: Metadata = { title: '갤러리', description: '바로웹툰으로 만든 AI 그림을 구경하는 곳' };
export const dynamic = 'force-dynamic';

export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams, me = await getMe();
  const signedIn = !!me && me.mode === 'cloud';
  return (
    <div className={k('wrap')}>
      <section className={k('gl-head')}>
        <div>
          <h1>갤러리</h1>
          <p className={k('muted')}>바로웹툰으로 만든 그림을 구경해요. AI로 그림을 만들면 여기에 자동으로 올라가요.</p>
        </div>
        <a className={k('btn go')} href="/studio">그림 만들러 가기</a>
      </section>
      <Gallery signedIn={signedIn} admin={!!me?.isAdmin} initialTab={sp.tab === 'mine' && signedIn ? 'mine' : 'all'} notice={GALLERY_NOTICE} />
    </div>
  );
}
