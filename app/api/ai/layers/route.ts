import { imageCostKrw } from '@/lib/pricing';
import { aiBlock, aiMe } from '@/lib/ai-access';
import { err, isRes } from '@/lib/api';
import { aiGate, logUsage, usageCtx } from '@/lib/quota';
import { AiError, geminiLayers } from '@/lib/ai';

export const maxDuration = 300;

/** 컷 그림을 배경 · 인물 레이어로 나눠요 — 레이어 수만큼 그림 사용량이 쓰여요 */
export async function POST(req: Request) {
  const me = await aiMe();
  if (isRes(me)) return me;
  const blocked = aiBlock(me);
  if (blocked) return blocked;
  const b = await req.json().catch(() => ({}));
  const img = b.image;
  if (!img || !/^image\//.test(img.mime || '') || typeof img.data !== 'string' || img.data.length > 12_000_000) return err('bad_request', '나눌 그림이 없어요');
  const names = (Array.isArray(b.names) ? b.names : []).map((x: unknown) => String(x || '').slice(0, 40)).filter(Boolean);
  const g = await aiGate(me.profile, me.isAdmin, 'image');
  if (g.block) return err(...g.block);
  const mode = b.mode === 'cut' ? 'cut' : 'layers', res = b.res === '2K' ? '2K' : '1K';
  if (!me.isAdmin && mode === 'layers' && g.quota.image.limit - g.quota.image.used < 2) return err('image_quota', '레이어로 나누려면 AI 이미지가 2장 이상 남아 있어야 해요', 402);
  try {
    const r = await geminiLayers({ mime: img.mime, data: img.data }, names, +b.width || 768, +b.height || 1024, { res, mode });
    const n = r.layers.length;
    await logUsage(me.profile, { kind: 'image', model: r.model, units: n, cost_krw: (imageCostKrw(r.model, r.res) ?? g.settings.cost.image) * n }, usageCtx(b.ctx, 'image', (mode === 'cut' ? '인물만 떼기 · ' : '레이어 나누기 · ') + r.res + ' · ' + names.join(', ')));
    const quota = { ...g.quota, image: { ...g.quota.image, used: g.quota.image.used + n } };
    // 2K PNG 여러 장은 4.5MB 응답 한도를 넘을 수 있어서, 흘려 보내요
    const bytes = new TextEncoder().encode(JSON.stringify({ model: r.model, layers: r.layers, quota })), CH = 256 * 1024;
    let off = 0;
    const body = new ReadableStream<Uint8Array>({ pull(c) { if (off >= bytes.length) { c.close(); return; } c.enqueue(bytes.subarray(off, off + CH)); off += CH; } });
    return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  } catch (e) {
    const a = e instanceof AiError ? e : new AiError('upstream_error', String(e));
    return err(a.code, a.message, a.status);
  }
}
