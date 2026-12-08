-- 아이디어 노트 — 웹툰이 되기 전의 이야기 씨앗을 모으고, 고르고, 키우는 곳
-- 지금은 나만 봐요. is_public은 나중에 「아이디어 광장」을 열 때 쓰려고 미리 둔 칸이에요
create table if not exists webtoon.ideas (
  id          text primary key,                          -- 브라우저에서 만든 id (오프라인에서 만들어도 겹치지 않게)
  owner_id    uuid not null references webtoon.profiles(id) on delete cascade,
  title       text not null default '',
  body        jsonb not null default '{}'::jsonb,        -- 한 줄 · 장르 · 태그 · 키운 내용(로그라인 · 인물 · 줄거리 …)
  star        boolean not null default false,
  grp         text not null default '',                  -- 묶음 (후보 · 보류 …)
  sort        double precision not null default 0,       -- 끌어서 바꾼 순서
  is_public   boolean not null default false,
  work_id     text,                                      -- 이 아이디어로 만든 작품
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists ideas_owner_idx on webtoon.ideas(owner_id, deleted_at, sort);

alter table webtoon.ideas enable row level security;
create policy "own ideas" on webtoon.ideas for all
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on webtoon.ideas to authenticated;
revoke all on webtoon.ideas from anon;
