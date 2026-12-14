import { aiBlock, aiMe } from '@/lib/ai-access';
import { err, isRes } from '@/lib/api';
import { textCostKrw } from '@/lib/pricing';
import { logUsage, usageCtx } from '@/lib/quota';
import { AiError, claudeFaces } from '@/lib/ai';

export const maxDuration = 60;

const n01 = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0));
type Box = { x: number; y: number; w: number; h: number };
const box = (o: Record<string, unknown>): Box => ({ x: n01(o.x), y: n01(o.y), w: n01(o.w), h: n01(o.h) });

/** 말풍선 자리 다시 잡기 — 그림에서 얼굴 자리만 찾아 줘요. 사용 횟수는 줄지 않아요 (비용은 기록) */
export async function POST(req: Request) {
  const me = await aiMe();
  if (isRes(me)) return me;
  const blocked = aiBlock(me);
  if (blocked) return blocked;
  const b = await req.json().catch(() => ({}));
  const img = b.image;
  if (!img || !/^image\/(jpeg|png|webp)$/.test(img.mime || '') || typeof img.data !== 'string' || img.data.length > 3_000_000) return err('bad_request', '볼 그림이 없어요');
  const names = (Array.isArray(b.names) ? b.names : []).map((x: unknown) => String(x || '').slice(0, 30)).filter(Boolean).slice(0, 12);
  try {
    const r = await claudeFaces({ mime: img.mime, data: img.data }, names);
    await logUsage(me.profile, { kind: 'text', model: r.model, units: 0, in_tokens: r.inTokens, out_tokens: r.outTokens, cost_krw: textCostKrw(r.model, r.inTokens, r.outTokens) ?? 0 }, usageCtx(b.ctx, 'text', '말풍선 자리 다시 잡기'));
    const d = (r.data || {}) as { faces?: Record<string, unknown>[]; keep?: Record<string, unknown>[] };
    const faces = (Array.isArray(d.faces) ? d.faces : []).slice(0, 12).map((f) => ({ ...box(f), who: String(f.who || '').slice(0, 30), mouth: Array.isArray(f.mouth) ? [n01(f.mouth[0]), n01(f.mouth[1])] : null })).filter((f) => f.w > 0.01 && f.h > 0.01);
    const keep = (Array.isArray(d.keep) ? d.keep : []).slice(0, 8).map(box).filter((f) => f.w > 0.01 && f.h > 0.01);
    return Response.json({ faces, keep });
  } catch (e) {
    const a = e instanceof AiError ? e : new AiError('upstream_error', String(e));
    return err(a.code, a.message, a.status);
  }
}
