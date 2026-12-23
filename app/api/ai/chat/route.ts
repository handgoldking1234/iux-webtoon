import { aiBlock, aiMe } from '@/lib/ai-access';
import { err, isRes } from '@/lib/api';
import { textCostKrw } from '@/lib/pricing';
import { logUsage, usageCtx } from '@/lib/quota';
import { AiError, claudeChat } from '@/lib/ai';

export const maxDuration = 60;

const OPS = new Set(['text', 'style', 'move', 'add', 'delete', 'relayout', 'image', 'go', 'place', 'newcut', 'make', 'draw', 'frame']);
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** 채팅으로 고치기 — 말을 편집 동작으로 바꿔요. 사용 횟수는 줄지 않아요 (테스트 기간 · 비용은 기록) */
export async function POST(req: Request) {
  const me = await aiMe();
  if (isRes(me)) return me;
  const blocked = aiBlock(me);
  if (blocked) return blocked;
  const b = await req.json().catch(() => ({}));
  const message = String(b.message || '').trim();
  if (!message) return err('bad_request', '무엇을 고칠지 적어 주세요');
  const history = (Array.isArray(b.history) ? b.history : [])
    .filter((h: { role?: string; text?: unknown }) => (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
    .map((h: { role: 'user' | 'assistant'; text: string }) => ({ role: h.role, text: h.text }));
  try {
    const images = (Array.isArray(b.images) ? b.images : [])
      .filter((im: { mime?: string; data?: unknown }) => im && MIMES.has(String(im.mime)) && typeof im.data === 'string' && im.data.length < 1_500_000)
      .slice(0, 6)
      .map((im: { mime: string; data: string; label?: unknown }) => ({ mime: im.mime, data: im.data, label: String(im.label || 'picture').slice(0, 60) }));
    const r = await claudeChat(b.state || {}, message, history, images);
    await logUsage(me.profile, { kind: 'text', model: r.model, units: 0, in_tokens: r.inTokens, out_tokens: r.outTokens, cost_krw: textCostKrw(r.model, r.inTokens, r.outTokens) ?? 0 }, usageCtx(b.ctx, 'text', '채팅으로 고치기'));
    const d = (r.data || {}) as { reply?: unknown; actions?: unknown };
    const actions = (Array.isArray(d.actions) ? d.actions : []).filter((a: { op?: string }) => a && OPS.has(String(a.op))).slice(0, 40);
    return Response.json({ reply: String(d.reply || '').slice(0, 500), actions });
  } catch (e) {
    const a = e instanceof AiError ? e : new AiError('upstream_error', String(e));
    return err(a.code, a.message, a.status);
  }
}
