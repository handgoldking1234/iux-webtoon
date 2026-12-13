/* 아이디어 노트 — 자료 모양과 글 AI 요청문 */
export type Char = { name: string; role?: string; pers?: string; look?: string };
export type Body = {
  line?: string; genre?: string; hook?: string;
  logline?: string; chars?: Char[]; twist?: string; story?: string; n?: number;
  hist?: Omit<Body, 'hist'>[]; made?: number;
  pin?: boolean; at?: number;          // 위에 고정 · 마지막으로 고친 때(ms)
  kind?: 'cats'; cats?: Cat[];          // 카테고리 목록을 담는 숨은 줄
};
export type Cat = { name: string; color: string };
export type Idea = { id: string; title: string; body: Body; star: boolean; grp: string; sort: number; work_id?: string | null; created_at?: string; updated_at?: string };
export type Rec = { title: string; line: string; genre: string; hook: string };

export const scenesOf = (n: number) => (n <= 4 ? n : n <= 10 ? Math.max(4, Math.round(n * 0.7)) : Math.min(18, Math.round(n / 2.2)));

export class AiFail extends Error { login = false; }
export async function askAi(prompt: string): Promise<unknown> {
  const r = await fetch('/api/ai/text', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, ctx: { task: '아이디어' } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new AiFail(r.status === 401 ? '로그인하면 AI 추천과 키우기를 쓸 수 있어요' : j.message || 'AI가 답하지 못했어요 · 잠시 뒤 다시 해 주세요'); e.login = r.status === 401; throw e; }
  return j.data;
}

export const recPrompt = (topic: string, genre: string, avoid: string[]) => `You are a veteran Korean webtoon planner. Suggest 10 fresh webtoon story ideas in Korean${genre ? ` in this genre: ${genre}` : ''}.
${topic ? `The creator's request: "${topic}"
This request is the most important rule. If it names a genre or setting (for example 무협 = martial-arts world of sects, swordsmen, inner energy and old East Asian towns; 로판 = romance fantasy; 회귀 = regression), EVERY one of the 10 ideas must clearly belong to it — its world, characters and conflicts — and its genre field must include it. Vary the ideas inside that genre instead of leaving it.
` : ''}Each idea must differ clearly from the others in setting, protagonist and hook. Avoid clichés and anything that copies a well-known work (for example 전천당 · 불편한 편의점 style "mysterious shop grants a wish").
Make them work as short vertical webtoons a beginner can draw: few characters, one or two places, a hook you can show in the first panel, and room for a twist.
${avoid.length ? `The creator already has these, so do not repeat them: ${avoid.slice(0, 40).join(', ')}.` : ''}
For each idea: title (2-14 characters), line (one or two sentences: who, what unusual situation, what is at stake — end on something the reader wants to know), genre (1-2 words separated by ·), hook (one short sentence on why it works as a webtoon).
Answer JSON only: {"ideas":[{"title":"","line":"","genre":"","hook":""}]}`;

export function growPrompt(it: Idea, n: number, ask: string) {
  const b = it.body, s = scenesOf(n), L = Math.max(4, Math.round(n * 1.6));
  const cur = [
    `Title: ${it.title || '(none)'}`, `Idea: ${b.line || ''}`, b.genre && `Genre: ${b.genre}`, b.hook && `Hook: ${b.hook}`,
    b.logline && `Logline so far: ${b.logline}`,
    b.chars?.length && `Characters so far:\n${b.chars.map((c) => `- ${c.name}${c.role ? ` (${c.role})` : ''}${c.pers ? ` · ${c.pers}` : ''}${c.look ? ` · look: ${c.look}` : ''}`).join('\n')}`,
    b.twist && `Twist so far: ${b.twist}`, b.story && `Story so far:\n${b.story}`,
  ].filter(Boolean).join('\n');
  return `You are a veteran Korean webtoon writer. Develop the creator's idea below into the plan and story of ONE short webtoon episode, in Korean.
${cur}
${ask && ask !== '빈 곳 채우기' ? `The creator asks: "${ask}". Rewrite to do exactly that. Keep the names, setting and anything the request does not ask to change.` : 'Keep what is already written, fill in what is missing and make it sharper.'}
Craft: one clear protagonist who wants something; every scene changes the situation; plant a visible clue early and pay it off at the end; comedy escalates and ends on a punchline, drama ends on a feeling, thriller ends on a chill. Dialogue is short natural spoken Korean, one sentence per line, no exposition dumps, no stage directions inside dialogue.
The episode is drawn in exactly ${n} panels: write exactly ${s} numbered scenes, at most ${L} lines in total and at most 4 lines in one scene.
Story format, plain text: each scene starts with "N. " and one or two sentences of what we see (place, who, one main action, emotion). Under it one line each: dialogue "- 이름: 대사"; inner voice "- 이름(속마음): …"; narration "- (나레이션) …"; place · time caption "- (자막) …"; first appearance "- (소개) 이름 / 역할"; sound "- (효과음) 쿵". The first scene has a (자막) line; each main character gets one (소개) line where they first appear.
Characters: 1-4, each with a concrete look an image AI can draw (hair, face, body, outfit).
Answer JSON only: {"title":"(2-14자)","logline":"(한 문장)","genre":"(1-2개, · 로 구분)","chars":[{"name":"","role":"(역할 · 나이)","pers":"(성격 한 줄)","look":"(외모 · 옷)"}],"twist":"(반전 한 줄, 없으면 빈칸)","story":"1. …\\n- 이름: 대사\\n\\n2. …"}`;
}

