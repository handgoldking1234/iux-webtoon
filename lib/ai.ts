import { env } from '@/lib/env';

export class AiError extends Error {
  constructor(public code: string, message: string, public status = 502) { super(message); }
}

/** 응답 글에서 JSON만 뽑기 (```json 감싸기 · 앞뒤 설명 허용) */
export function pickJson(text: string): unknown {
  const t = text.replace(/^﻿/, '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : t;
  try { return JSON.parse(body); } catch { /* 아래에서 다시 */ }
  const s = Math.min(...['{', '['].map((c) => { const i = body.indexOf(c); return i < 0 ? Infinity : i; }));
  const e = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  if (s !== Infinity && e > s) { try { return JSON.parse(body.slice(s, e + 1)); } catch { /* fallthrough */ } }
  const fixed = repairJson(s !== Infinity ? body.slice(s) : body);
  if (fixed !== undefined) return fixed;
  throw new AiError('invalid_json', 'AI 답을 읽지 못했어요');
}

/** 답이 길어서 중간에 끊긴 JSON 살리기 — 마지막으로 온전히 끝난 항목까지만 남기고 괄호를 닫아요
 *  (회차 패키지처럼 컷이 많을 때, 앞쪽 컷들은 버리지 않고 쓰게) */
export function repairJson(t: string): unknown {
  const stack: string[] = [];
  let inStr = false, esc = false, cut = -1, cutStack: string[] = [];
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') {
      stack.pop();
      // 배열 안의 항목 하나가 온전히 끝난 자리를 기억해요
      if (stack.length && stack[stack.length - 1] === '[') { cut = i + 1; cutStack = stack.slice(); }
      if (!stack.length) { try { return JSON.parse(t.slice(0, i + 1)); } catch { return undefined; } }
    }
  }
  if (cut < 0) return undefined;
  const tail = cutStack.reverse().map((c) => (c === '{' ? '}' : ']')).join('');
  try { return JSON.parse(t.slice(0, cut) + tail); } catch { return undefined; }
}

/** 어떤 Claude 모델로 쓸지: 그림 프롬프트 만들기(영문 지시문)는 Sonnet, 나머지 글쓰기는 Opus */
export const claudeModelFor = (prompt: string) => (/^\s*You write image-(generation|editing) prompts/i.test(prompt) ? env.claudeModelPrompt : env.claudeModel);

/** 글 AI — Claude Messages API, 편집기가 보내는 프롬프트는 "JSON만 답해" 형식이에요 */
export async function claudeJson(prompt: string, model?: string) {
  if (!env.anthropicKey) throw new AiError('not_configured', '글 AI 키가 없어요', 503);
  const r = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': env.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: model || claudeModelFor(prompt),
      max_tokens: 24000,
      system: 'You are the writing assistant inside 바로웹툰, a Korean webtoon production tool. Follow the user instructions exactly and answer with valid JSON only — no markdown fences, no commentary.',
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 529 || r.status === 503) throw new AiError('busy', 'AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  if (r.status === 401 || r.status === 403) throw new AiError('bad_key', '글 AI 키가 맞지 않아요 (관리자: ANTHROPIC_API_KEY 확인)', 502);
  if (!r.ok) throw new AiError('upstream_error', `Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const text = (j.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
  if (j.stop_reason === 'refusal') throw new AiError('refused', 'AI가 이 요청은 쓸 수 없다고 했어요', 422);
  return { data: pickJson(text), truncated: j.stop_reason === 'max_tokens', inTokens: j.usage?.input_tokens ?? 0, outTokens: j.usage?.output_tokens ?? 0 };
}

/** 그림 보기 AI — 컷 그림에서 얼굴 자리를 찾아요 (말풍선 자리 다시 잡기용). 작은 그림 한 장만 보내요 */
export async function claudeFaces(img: { mime: string; data: string }, names: string[]) {
  if (!env.anthropicKey) throw new AiError('not_configured', '글 AI 키가 없어요', 503);
  const ask = `This is one panel of a Korean webtoon. Find every visible person's face (and other important small things that must not be covered, e.g. a key prop held in a hand).
Answer JSON only: {"faces":[{"x":0.0,"y":0.0,"w":0.0,"h":0.0,"who":"","mouth":[0.0,0.0]}],"keep":[{"x":0.0,"y":0.0,"w":0.0,"h":0.0}]}
- x,y = top-left corner, w,h = size, all as fractions (0-1) of the image width/height. Make each face box cover the whole head including hair.
- mouth = [x,y] fraction of the mouth position.
- who = which of these characters it most likely is, or "" if unsure: ${names.length ? names.join(', ') : '(no names given)'}
- Leave lists empty if nothing is found.`;
  const r = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': env.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env.claudeModelPrompt,
      max_tokens: 1500,
      system: 'You locate faces in webtoon panels. Answer with valid JSON only — no markdown fences, no commentary.',
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } }, { type: 'text', text: ask }] }],
    }),
  });
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 529 || r.status === 503) throw new AiError('busy', 'AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  if (!r.ok) throw new AiError('upstream_error', `Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const text = (j.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
  return { model: env.claudeModelPrompt, data: pickJson(text), inTokens: j.usage?.input_tokens ?? 0, outTokens: j.usage?.output_tokens ?? 0 };
}

/** 채팅으로 고치기 — 사용자의 말을 편집 동작(JSON)으로 바꿔요. 그림은 보지 않고 컷 정보(글자 · 자리)만 봐요 */
export async function claudeChat(state: unknown, message: string, history: { role: 'user' | 'assistant'; text: string }[], images: { mime: string; data: string; label: string }[] = []) {
  if (!env.anthropicKey) throw new AiError('not_configured', '글 AI 키가 없어요', 503);
  const system = `You are the editing assistant inside a Korean webtoon editor. The user writes in Korean what to change. Turn it into editor actions.
The episode STATE is JSON: {"active": cut number the user is looking at, "cuts": [{"n": cut number, "hasImage": bool, "animated"/"baked"/"pictureOnly" (optional, see rules), "w": px width, "h": px height, "items": [{"i": item index, "type", "shape", "text", "x","y","w","h" (fractions 0-1 of the cut, x,y = top-left), "size" (font px), "color" (text), "fill" (balloon), "stroke" (outline)}]}]}.
Item types: speech (말풍선), thought (생각 풍선), shout (외침), whisper (속삭임), narration (나레이션), caption (자막), text (글자), sfx (효과음).
Allowed actions (use only these):
{"op":"text","cut":n,"item":i,"text":"..."}  — change the words
{"op":"style","cut":n,"item":i,"size":40,"color":"#rrggbb","fill":"#rrggbb","stroke":"#rrggbb","shape":"..."}  — any subset; shape only for balloons: poly, hand, cloud, softcloud, wavestar, burst, octa, spikes, zigzag, wavy, flash
{"op":"move","cut":n,"item":i,"x":0.1,"y":0.1,"w":0.5,"h":0.15}  — any subset, fractions of the cut
{"op":"add","cut":n,"type":"speech","text":"...","x":0.1,"y":0.05,"w":0.6,"h":0.15}
{"op":"delete","cut":n,"item":i}
{"op":"relayout","cut":n}  — re-arrange all balloons of the cut automatically (avoid faces)
{"op":"image","cut":n,"request":"Korean instruction"}  — change the PICTURE itself (face, pose, clothes, background, objects). Only when the user clearly asks to change the drawing. This costs one image.
{"op":"frame","cut":n}  — move the cut's picture into a one-panel layout frame (레이아웃 칸 / 레이아웃 컷 / "레이어 컷" / "칸에 넣어 줘"). Use "cut":"all" for every cut. Free. Use this when the user says the picture is in the background (bg/배경) and balloons drift when the cut is resized, or asks to add a layout/panel and put the image in it. Looks the same afterwards.
{"op":"go","cut":n}  — scroll to that cut
{"op":"make","idea":"Korean story idea, 2-4 sentences: who, where, what happens, how it ends","cuts":8}  — CREATE a new episode from scratch (story → storyboard → pictures → balloons). Use when the user asks to make/create a story, webtoon, storyboard(콘티) or a whole episode, e.g. "추천 스토리 만들어줘", "강아지 이야기 8컷 만들어줘". If they give no topic, invent a fun, warm, family-friendly idea yourself. cuts: the number they said, otherwise 8 (allowed 2-80). This uses the user's credits; the app asks them to confirm, so do not ask again yourself.
{"op":"draw"}  — draw the pictures for storyboard cuts that have no picture yet ("그림 그려줘", "나머지 그림 만들어줘"). Uses image credits; the app confirms.
{"op":"place","cut":n,"att":k}  — put the user's attached picture number k (1-based) into cut n as its picture (free, no AI drawing)
{"op":"newcut","att":k,"after":n}  — make a new cut from attached picture k, placed after cut n (omit "after" for the end)
For "image" you may add "att":[k] to use attached pictures as references for the redraw.
IMAGES: you may receive the current picture of some cuts (labelled "cut N picture") — use them to understand places like the door, a face, the window, left/right of a character, and choose x,y accordingly. x,y,w,h are fractions of the whole cut. A cut may have "pic" = the picture's box inside the cut (fractions; white balloon bands are outside it): a spot at (px,py) inside the picture (0-1) is at x = pic.x + px*pic.w, y = pic.y + py*pic.h of the cut. Place balloons so they do not cover faces unless asked. You may also receive pictures the user attached (labelled "attached picture k").
Rules:
- "이 컷"/"여기"/no cut number means the active cut. "07번 컷", "컷7", "7컷" mean cut 7.
- Bigger font ≈ size×1.25, smaller ≈ size×0.8. Keep balloons inside 0-1. Move "위로"/"아래로" by about 0.08.
- Colors: 빨간 #e53935, 파란 #1e63d6, 노란 #ffd400, 검은 #111111, 흰 #ffffff, 분홍 #ff6fa5, 초록 #1db954, 주황 #ff8a00, 보라 #7e57c2.
- When there are no cuts yet, editing is impossible but "make" works — offer or use it.
- A cut with "animated": true is a moving GIF cut: its balloons and words are baked into the picture, so "items" is empty and you CANNOT edit its text or redraw it. Its words are listed in "baked" (read-only) — always read them for context. If the user wants to change an animated cut, do not pretend you did: say it is an animated cut and that they can change its words in 「직접 편집」 → 그 컷의 「애니메이션 다시 고치기」 → 「글자 · 풍선」. A cut with "pictureOnly": true is an uploaded picture; words may be inside the picture (look at the picture if you received it).
- Never say a cut "has no balloons" or "is empty" when it is animated/pictureOnly or has "baked" words.
- Before rewriting a line, read the previous and next cuts (items and baked): do not repeat a question or line that a neighbouring cut already says — if the user says a line is duplicated ("중복"), remove the duplicate meaning from the editable cut and write something that leads into the neighbour instead.
- REQUEST may end with "[SELECTED AREA on cut N: x a~b, y c~d]" (fractions of the cut): the user dragged a box on that cut and typed right there. "이거 / 여기 / 이 부분 / 이 말풍선" means what is inside the box — the items whose box overlaps it, or that part of the picture (use the cut picture to see what is there). "여기로 옮겨" = move so the item's centre is the box centre. To change the drawing inside the box use "image" and describe the place in words in "request" (e.g. "오른쪽 아래 상자를 화분으로 바꿔 줘"). Never mention coordinates in "reply".
- The user has usually clicked a cut before typing: STATE.active is that cut. A request without a cut number is about the active cut — never ask "which cut?" when active is set.
- A vague complaint or wish about the active cut's words ("대화가 이상해", "어색해", "말투가 이상해", "더 재밌게", "자연스럽게", "짧게") is a request to FIX it now: read the neighbouring cuts' texts for context, rewrite that cut's dialogue so it sounds natural and fits the story (same speakers, same number of balloons unless one is clearly redundant), apply it with "text" actions, and in "reply" say briefly what you changed and why (e.g. 6컷 대사를 「…」 → 「…」로 바꿨어요). The user can undo, so act instead of asking.
- Only when active is 0/empty AND no cut number is given AND the request could apply to many cuts, return no actions and ask one short question in "reply".
- If an item cannot be found, return no actions and say so in "reply".
Answer JSON only: {"reply":"short friendly Korean sentence about what you did (use 해요체)","actions":[...]}`;
  // Claude는 user → assistant 차례를 지켜야 해요: 앞의 assistant는 빼고, 같은 차례가 이어지면 합쳐요
  const past: { role: 'user' | 'assistant'; content: string | unknown[] }[] = [];
  for (const h of history.slice(-6)) {
    if (!past.length && h.role !== 'user') continue;
    const last = past[past.length - 1];
    if (last && last.role === h.role) last.content = String(last.content) + '\n' + h.text.slice(0, 600);
    else past.push({ role: h.role, content: h.text.slice(0, 600) });
  }
  if (past.length && past[past.length - 1].role === 'user') past.push({ role: 'assistant', content: '(알겠어요)' });
  const msgs = [
    ...past,
    {
      role: 'user' as const,
      content: [
        ...images.slice(0, 6).flatMap((im) => [
          { type: 'text' as const, text: im.label },
          { type: 'image' as const, source: { type: 'base64' as const, media_type: im.mime, data: im.data } },
        ]),
        { type: 'text' as const, text: `STATE:\n${JSON.stringify(state).slice(0, 24000)}\n\nREQUEST: ${message.slice(0, 800)}` },
      ],
    },
  ];
  const r = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': env.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: env.claudeModelPrompt, max_tokens: 1500, system, messages: msgs }),
  });
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 529 || r.status === 503) throw new AiError('busy', 'AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  if (!r.ok) throw new AiError('upstream_error', `Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const text = (j.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
  // 답이 JSON이 아니거나 중간에 끊겨도 「답을 읽지 못했어요」로 끝내지 않아요 — 읽을 수 있는 말만이라도 돌려줘요
  let data: unknown;
  try { data = pickJson(text); } catch {
    const m = text.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)/);
    const reply = (m ? m[1].replace(/\\n/g, ' ').replace(/\\"/g, '"') : text.replace(/```[\s\S]*$/, '').replace(/[{}[\]]/g, ' ')).trim().slice(0, 400);
    data = { reply: (reply || '답이 중간에 끊겼어요.') + ' (고치기는 적용하지 못했어요 · 한 컷씩 나눠서 다시 말해 주세요)', actions: [] };
  }
  return { model: env.claudeModelPrompt, data, inTokens: j.usage?.input_tokens ?? 0, outTokens: j.usage?.output_tokens ?? 0 };
}

/** 그림 점검 AI — 컷 그림을 등장인물 그림 · 이번 화 설정과 비교해 틀린 곳을 찾아요 (그린 뒤 자동 점검) */
export async function claudeCheck(imgs: { mime: string; data: string }[], brief: string) {
  if (!env.anthropicKey) throw new AiError('not_configured', '글 AI 키가 없어요', 503);
  const ask = `You are the continuity checker of a Korean webtoon studio. The FIRST image is the panel to check. ${imgs.length > 1 ? 'The other images are references (character sheets / cast lineup with name labels / an earlier panel of the same place) — they show how characters must look.' : ''}
${brief}
Find only clear, visible continuity mistakes a reader would notice: a character's outfit, outfit colour, hairstyle or hair accessory differs from the references or the episode outfit; footwear that breaks a rule (e.g. shoes indoors at home); a broken story rule; an obvious extra or missing character; text or speech bubbles drawn inside the picture; a badly malformed face or hand. Ignore small style differences, camera angle, lighting, expression and pose. Never report something you are unsure about.
Answer JSON only: {"issues":[{"what":"(Korean, short and plain, e.g. 해미 옷이 시트와 달라요 — 원피스 대신 멜빵바지여야 해요)","fix":"(English edit instruction for an image editor that fixes only this, e.g. Change Haemi's pink dress into the yellow T-shirt and denim overalls from her sheet)"}]} — at most 3 issues, an empty list when the panel is fine.`;
  const r = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': env.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env.claudeModelPrompt,
      max_tokens: 1200,
      system: 'You check webtoon panels for continuity mistakes. Answer with valid JSON only — no markdown fences, no commentary.',
      messages: [{ role: 'user', content: [...imgs.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } })), { type: 'text', text: ask }] }],
    }),
  });
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 529 || r.status === 503) throw new AiError('busy', 'AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  if (!r.ok) throw new AiError('upstream_error', `Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const text = (j.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
  return { model: env.claudeModelPrompt, data: pickJson(text), inTokens: j.usage?.input_tokens ?? 0, outTokens: j.usage?.output_tokens ?? 0 };
}

/** 글 AI(스트림) — 쓰는 대로 글자만 흘려보내요. 끝나면 onDone으로 쓴 양을 알려 줘요 */
export async function claudeTextStream(prompt: string, onDone: (u: { inTokens: number; outTokens: number }) => void | Promise<void>): Promise<ReadableStream<Uint8Array>> {
  if (!env.anthropicKey) throw new AiError('not_configured', '글 AI 키가 없어요', 503);
  const r = await fetch(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': env.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: claudeModelFor(prompt),
      max_tokens: 24000,
      stream: true,
      system: 'You are the writing assistant inside 바로웹툰, a Korean webtoon production tool. Follow the user instructions exactly and answer with valid JSON only — no markdown fences, no commentary.',
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 529 || r.status === 503) throw new AiError('busy', 'AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  if (r.status === 401 || r.status === 403) throw new AiError('bad_key', '글 AI 키가 맞지 않아요 (관리자: ANTHROPIC_API_KEY 확인)', 502);
  if (!r.ok || !r.body) throw new AiError('upstream_error', `Claude ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const reader = r.body.getReader(), dec = new TextDecoder(), enc = new TextEncoder();
  let buf = '', inT = 0, outT = 0;
  return new ReadableStream<Uint8Array>({
    start(ctrl) {
      (async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i: number;
            while ((i = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, i).trim();
              buf = buf.slice(i + 1);
              if (!line.startsWith('data:')) continue;
              try {
                const ev = JSON.parse(line.slice(5));
                if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') ctrl.enqueue(enc.encode(ev.delta.text));
                else if (ev.type === 'message_start') inT = ev.message?.usage?.input_tokens ?? 0;
                else if (ev.type === 'message_delta') outT = ev.usage?.output_tokens ?? outT;
              } catch { /* 조각난 줄은 건너뛰어요 */ }
            }
          }
          try { await onDone({ inTokens: inT, outTokens: outT }); } catch { /* 기록 실패는 답에 영향 없게 */ }
          ctrl.close();
        } catch (e) { ctrl.error(e); }
      })();
    },
    cancel() { reader.cancel().catch(() => {}); },
  });
}

const RATIOS: [string, number][] = [['1:1', 1], ['2:3', 2 / 3], ['3:2', 1.5], ['3:4', 0.75], ['4:3', 4 / 3], ['4:5', 0.8], ['5:4', 1.25], ['9:16', 9 / 16], ['16:9', 16 / 9], ['21:9', 21 / 9]];
const TALL: [string, number][] = [['1:4', 0.25], ['4:1', 4], ['1:8', 0.125], ['8:1', 8]];
export const nearestRatio = (w: number, h: number, wide = false) => {
  const r = w > 0 && h > 0 ? w / h : 0.75;
  return (wide ? [...RATIOS, ...TALL] : RATIOS).reduce((a, b) => (Math.abs(Math.log(b[1] / r)) < Math.abs(Math.log(a[1] / r)) ? b : a))[0];
};

/** 이미지 AI — Gemini(나노바나나), 참고 그림은 최대 3장 */
export async function geminiImage(prompt: string, w: number, h: number, refs: { mime: string; data: string }[], pro: boolean, res?: string, v21 = false) {
  if (!env.geminiKey) throw new AiError('not_configured', '이미지 AI 키가 없어요', 503);
  const model = pro ? env.geminiModelPro : v21 ? env.geminiModel21 : env.geminiModel;
  const parts = [...refs.slice(0, 6).map((r) => ({ inline_data: { mime_type: r.mime, data: r.data } })), { text: prompt }];
  // 나노바나나 3: 세로로 아주 긴 컷(1:4 · 1:8)도 그대로 · 생각하기는 '최소'로 (생각한 만큼 값이 더 붙어요)
  const v3 = /nano-banana-3/.test(model);
  const call = (think: boolean) => fetch(`${process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': env.geminiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], ...(think ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {}), imageConfig: { aspectRatio: nearestRatio(w, h, v3), ...(res && /^[124]K$/.test(res) && !/2\.5/.test(model) ? { imageSize: res } : {}) } } }),
  });
  let r = await call(v3);
  if (v3 && r.status === 400) r = await call(false); // 생각하기 설정을 안 받으면 빼고 한 번 더
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 503) throw new AiError('busy', '이미지 AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  if (r.status === 401 || r.status === 403) throw new AiError('bad_key', '이미지 AI 키가 맞지 않아요 (관리자: GEMINI_API_KEY 확인)', 502);
  if (r.status === 404) throw new AiError('bad_model', `이미지 모델 이름이 맞지 않아요 (${model})`, 502);
  if (r.status === 402) throw new AiError('no_credit', '이미지 AI 충전금이 다 떨어졌어요 · 잠시 뒤 다시 해 주세요 (관리자: Google AI Studio에서 충전)', 503);
  if (!r.ok) throw new AiError('upstream_error', `Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const ps = j.candidates?.[0]?.content?.parts || [];
  const img = ps.map((p: Record<string, { data: string; mimeType?: string; mime_type?: string }>) => p.inlineData || p.inline_data).find(Boolean);
  if (!img) throw new AiError('blocked', j.promptFeedback?.blockReason || '그림을 만들지 못했어요', 422);
  return { bytes: Buffer.from(img.data, 'base64'), mime: img.mimeType || img.mime_type || 'image/png', model };
}

/* ───────── OpenAI (관리자 › 설정에서 엔진을 바꾸면) */
export async function openaiJson(prompt: string, model?: string) {
  if (!env.openaiKey) throw new AiError('not_configured', 'OpenAI 키가 없어요', 503);
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.openaiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: model || env.openaiTextModel,
      messages: [
        { role: 'system', content: 'You are the writing assistant inside 바로웹툰, a Korean webtoon production tool. Follow the user instructions exactly and answer with valid JSON only — no markdown fences, no commentary.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (!r.ok) throw new AiError('upstream_error', `OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const text = j.choices?.[0]?.message?.content || '';
  if (j.choices?.[0]?.message?.refusal) throw new AiError('refused', 'AI가 이 요청은 쓸 수 없다고 했어요', 422);
  return { data: pickJson(text), truncated: j.choices?.[0]?.finish_reason === 'length', inTokens: j.usage?.prompt_tokens ?? 0, outTokens: j.usage?.completion_tokens ?? 0 };
}

/** gpt-image 크기: 정사각 · 세로 · 가로 중 가까운 것 */
export const openaiSize = (w: number, h: number) => { const r = w / Math.max(1, h); return r > 1.2 ? '1536x1024' : r < 0.83 ? '1024x1536' : '1024x1024'; };

export async function openaiImage(prompt: string, w: number, h: number, refs: { mime: string; data: string }[], pro: boolean) {
  if (!env.openaiKey) throw new AiError('not_configured', 'OpenAI 키가 없어요', 503);
  const size = openaiSize(w, h), quality = pro ? 'high' : 'medium';
  let r: Response;
  if (refs.length) {
    const fd = new FormData();
    fd.append('model', env.openaiImageModel); fd.append('prompt', prompt); fd.append('size', size); fd.append('quality', quality);
    refs.slice(0, 3).forEach((x, i) => fd.append('image[]', new Blob([Buffer.from(x.data, 'base64')], { type: x.mime }), `ref${i}.jpg`));
    r = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${env.openaiKey}` }, body: fd });
  } else {
    r = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { authorization: `Bearer ${env.openaiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: env.openaiImageModel, prompt, size, quality, n: 1 }) });
  }
  if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
  if (r.status === 400) { const t = await r.text(); if (/safety|moderation|policy/i.test(t)) throw new AiError('blocked', 'AI가 이 장면은 그릴 수 없다고 했어요', 422); throw new AiError('upstream_error', `OpenAI 400: ${t.slice(0, 200)}`); }
  if (!r.ok) throw new AiError('upstream_error', `OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const b64 = j.data?.[0]?.b64_json;
  if (!b64) throw new AiError('blocked', '그림을 만들지 못했어요', 422);
  return { bytes: Buffer.from(b64, 'base64'), mime: 'image/png', model: env.openaiImageModel };
}

/** 설정된 엔진으로 */
export const textJson = (engine: 'claude' | 'openai', prompt: string) => (engine === 'openai' ? openaiJson(prompt) : claudeJson(prompt));
export const makeImage = (engine: 'gemini' | 'openai', prompt: string, w: number, h: number, refs: { mime: string; data: string }[], pro: boolean, res?: string, v21 = false) =>
  engine === 'openai' ? openaiImage(prompt, w, h, refs, pro) : geminiImage(prompt, w, h, refs, pro, res, v21);
export const engineReady = (k: 'claude' | 'openai' | 'gemini') => (k === 'claude' ? !!env.anthropicKey : k === 'openai' ? !!env.openaiKey : !!env.geminiKey);
export const modelOf = (engine: 'claude' | 'openai' | 'gemini', pro = false) => (engine === 'claude' ? env.claudeModel : engine === 'gemini' ? (pro ? env.geminiModelPro : env.geminiModel) : env.openaiImageModel);

/** 나노바나나 3 레이어 분리 — 컷 그림 한 장을 [배경, 인물1, 인물2 …] 투명 PNG 레이어로 (2K, 같은 캔버스 · 같은 위치)
 *  Interactions API를 먼저 쓰고, 안 되면 generateContent로 한 번 더 해요 */
export async function geminiLayers(img: { mime: string; data: string }, names: string[], w: number, h: number, opt: { res?: string; mode?: 'layers' | 'cut' } = {}) {
  const res = opt.res === '2K' ? '2K' : '1K', cut = opt.mode === 'cut';
  if (!env.geminiKey) throw new AiError('not_configured', '이미지 AI 키가 없어요', 503);
  const model = process.env.GEMINI_LAYER_MODEL || 'gemini-nano-banana-3';
  const fg = names.filter(Boolean).slice(0, 4);
  const list = [
    'Layer 0 — the clean background only: remove every person, character and loose foreground object, and fill the hidden areas naturally so the room, furniture, colours, lighting and drawing style stay exactly the same',
    ...(fg.length ? fg.map((n, i) => `Layer ${i + 1} — ${n} alone on a fully transparent background, at exactly the same position, size, pose and expression as in the original`) : ['Layer 1 — every person or character, alone on a fully transparent background, at exactly the same position, size and pose']),
  ];
  if (list.length < 3) list.push(`Layer ${list.length} — any remaining small foreground objects on a transparent background (leave it empty if there are none)`);
  const who = fg.length ? fg.join(' and ') : 'the main character';
  const prompt = cut ? `Cut out ${who} from this webtoon panel onto a fully transparent background. Keep the exact same position, size, pose, expression, line work and colours as in the original, on the same full canvas. Remove everything else (background, furniture, other people, props). No text.` : `Decompose this webtoon panel into ${list.length} full-canvas PNG layers that line up exactly with the original canvas, in this order:\n${list.join(';\n')}.\nDo not redraw, restyle, move or resize anything. Keep the original line work and colouring. No text.`;
  const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
  const out: { mime: string; data: string }[] = [];
  const fail = async (r: Response) => {
    if (r.status === 429) throw new AiError('rate_limited', 'AI 요청이 몰려서 잠시 막혔어요 · 1분쯤 뒤에 다시 해 주세요', 429);
    if (r.status === 529 || r.status === 503) throw new AiError('busy', 'AI가 잠시 붐벼요 · 조금 뒤에 다시 해 주세요', 503);
  };
  // 1) Interactions API (레이어 분리 공식 예시 방식)
  try {
    const r = await fetch(`${base}/v1beta/interactions`, {
      method: 'POST',
      headers: { 'x-goog-api-key': env.geminiKey, 'content-type': 'application/json', 'Api-Revision': process.env.GEMINI_API_REVISION || '2026-05-20' },
      body: JSON.stringify({ model, input: [{ type: 'image', mime_type: img.mime, data: img.data }, { type: 'text', text: prompt }], generation_config: { thinking_level: 'minimal' }, response_format: { type: 'image', mime_type: 'image/png', image_size: res, ...(cut ? { background: 'transparent' } : {}) } }),
    });
    await fail(r);
    if (r.ok) {
      const j = await r.json();
      for (const s of j?.steps || []) if (s?.type === 'model_output') for (const c of s.content || []) if (c?.type === 'image' && c.data) out.push({ mime: c.mime_type || 'image/png', data: c.data });
      if (!out.length) for (const c of j?.output || j?.outputs || []) if (c?.type === 'image' && c.data) out.push({ mime: c.mime_type || 'image/png', data: c.data });
    }
  } catch (e) { if (e instanceof AiError) throw e; }
  // 2) generateContent로 한 번 더
  const need = cut ? 1 : 2;
  if (out.length < need) {
    out.length = 0;
    const r = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': env.geminiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: img.mime, data: img.data } }, { text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: nearestRatio(w, h, true), imageSize: res } } }),
    });
    await fail(r);
    if (r.ok) {
      const j = await r.json();
      for (const p of j?.candidates?.[0]?.content?.parts || []) { const d = p.inline_data || p.inlineData; if (d?.data) out.push({ mime: d.mime_type || d.mimeType || 'image/png', data: d.data }); }
    } else if (r.status === 400) throw new AiError('blocked', 'AI가 이 그림은 나눌 수 없다고 했어요', 400);
  }
  if (out.length < need) throw new AiError('layers_failed', cut ? '인물을 떼어 내지 못했어요 · 사용 횟수는 줄지 않았어요' : '레이어로 나누지 못했어요 · 사용 횟수는 줄지 않았어요', 502);
  return { model, res, layers: out.slice(0, cut ? 1 : 6) };
}
