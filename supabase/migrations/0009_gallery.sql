-- 갤러리 — AI로 만든 그림을 서로 보는 곳 (미드저니처럼)
--  · AI 그림을 만들면 자동으로 올라가요. 기본은 공개, 회원이 비공개로 바꿀 수 있어요.
--  · 그림 파일은 비공개 저장소({회원 id}/gallery/…)에 두고, 공개 그림만 서버가 잠깐 쓰는 주소로 보여 줘요.
--  · 서버(service role)만 읽고 써요 — RLS 켜고 정책은 두지 않아요.

alter table webtoon.profiles add column if not exists gallery_public boolean not null default true;  -- 새로 만드는 그림 기본 공개

create table if not exists webtoon.gallery (
  id            text primary key,
  owner_id      uuid not null references webtoon.profiles(id) on delete cascade,
  path          text not null,               -- 크게 보기 (jpg)
  thumb_path    text,                        -- 목록용 작은 그림
  width         int,
  height        int,
  prompt        text,                        -- 그림 설명 (공개 그림은 함께 보여요)
  model         text,
  task          text,                        -- 컷 · 캐릭터 시트 · 배경 …
  project_title text,                        -- 본인만 봐요
  public        boolean not null default true,
  hidden        boolean not null default false,  -- 관리자가 숨김
  likes         int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists gallery_pub_idx on webtoon.gallery(public, hidden, created_at desc);
create index if not exists gallery_top_idx on webtoon.gallery(public, hidden, likes desc, created_at desc);
create index if not exists gallery_owner_idx on webtoon.gallery(owner_id, created_at desc);

create table if not exists webtoon.gallery_likes (
  gallery_id text not null references webtoon.gallery(id) on delete cascade,
  user_id    uuid not null references webtoon.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (gallery_id, user_id)
);

alter table webtoon.gallery enable row level security;
alter table webtoon.gallery_likes enable row level security;
