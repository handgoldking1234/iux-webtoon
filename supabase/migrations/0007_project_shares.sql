-- 작품 공유 링크 — 링크를 아는 사람은 로그인 없이 작품을 읽기만 할 수 있어요 (role 'edit'은 나중에 초대 편집용)
create table if not exists webtoon.project_shares (
  token       text primary key,                -- 주소에 들어가는 긴 무작위 글자
  project_id  text not null references webtoon.projects(id) on delete cascade,
  owner_id    uuid not null references webtoon.profiles(id) on delete cascade,
  role        text not null default 'view' check (role in ('view', 'edit')),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz                      -- 링크를 끈 시각
);
create index if not exists project_shares_project_idx on webtoon.project_shares(project_id);
-- 서버(관리자 키)만 읽고 써요 — 브라우저에서 바로 읽을 수 없게 규칙 없이 잠가 둬요
alter table webtoon.project_shares enable row level security;
revoke all on webtoon.project_shares from anon, authenticated;
