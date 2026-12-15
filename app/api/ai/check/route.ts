import { aiBlock, aiMe } from '@/lib/ai-access';
import { err, isRes } from '@/lib/api';
import { textCostKrw } from '@/lib/pricing';
import { logUsage, usageCtx } from '@/lib/quota';
import { AiError, claudeCheck } from '@/lib/ai';

export const maxDuration = 60;

type Img = { mime?: string; data?: string };
const okImg = (i: Img) => !!i && /^image\/(jpeg|png|webp)$/.test(i.mime || '') && typeof i.data === 'string' && i.data.length < 2_000_000;

/** 그린 뒤 자동 점검 — 컷 그림에서 옷 · 규칙 · 글자 같은 눈에 띄는 오류를 찾아요. 사용 횟수는 줄지 않아요 (비용은 기록) */
export async function POST(req: Request) {
  const me = await aiMe();
  if (isRes(me)) return me;
  const blocked = aiBlock(me);
  if (blocked) return blocked;
  const b = await req.json().catch(() => ({}));
  const imgs: Img[] = [b.image, ...(Array.isArray(b.refs) ? b.refs : [])].filter(okImg).slice(0, 4);
  if (!okImg(b.image)) return err('bad_request', '볼 그림이 없어요');
  const brief = String(b.brief || '').slice(0, 4000);
  try {
    const r = await claudeCheck(imgs as { mime: string; data: string }[], brief);
    await logUsage(me.profile, { kind: 'text', model: r.model, units: 0, in_tokens: r.inTokens, out_tokens: r.outTokens, cost_krw: textCostKrw(r.model, r.inTokens, r.outTokens) ?? 0 }, usageCtx(b.ctx, 'text', '그림 자동 점검'));
    const d = (r.data || {}) as { issues?: { what?: unknown; fix?: unknown }[] };
    const issues = (Array.isArray(d.issues) ? d.issues : []).slice(0, 3).map((x) => ({ what: String(x.what || '').trim().slice(0, 160), fix: String(x.fix || '').trim().slice(0, 400) })).filter((x) => x.what && x.fix);
    return Response.json({ issues });
  } catch (e) {
    const a = e instanceof AiError ? e : new AiError('upstream_error', String(e));
    return err(a.code, a.message, a.status);
  }
}
