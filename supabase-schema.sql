-- cineping이 사용하는 Supabase 스키마 (2027-01-01 기준)
-- 컬럼·타입·기본값은 운영 DB의 API 스키마와 대조했다.
-- 새 프로젝트를 만들 때 사용하는 파일이며, 운영 DB에 다시 실행하지 않는다.

-- ── 테이블 ───────────────────────────────────────────────────────

create table movies (
  id uuid default gen_random_uuid() primary key,
  title text not null unique,
  "englishTitle" text not null default '',
  "sourceId" text default '',           -- 네이버 영화 코드 / KOFA ID / 에무시네마는 임의 숫자
  source text,                          -- NAVER | KOFA | EMUCINE
  poster text default '',
  "releaseDate" text default '',        -- NAVER: YYYY.MM.DD 또는 YYYY.MM / KOFA·EMUCINE: YYYY-MM-DD
  "createdAt" timestamptz default now() -- KST 시각을 UTC로 표기해 저장
);

create table schedules (
  id uuid default gen_random_uuid() primary key,
  "movieId" uuid references movies(id) on delete cascade,
  chain text,                           -- CGV | 롯데시네마 | 메가박스 | 독립
  theater text,
  date text,                            -- YYYY-MM-DD
  "startTime" text,                     -- HH:MM
  "endTime" text,
  "screenType" text,
  "bookingUrl" text,
  "hasEnglishSubtitle" boolean not null default false,
  "lastUpdatedAt" timestamptz           -- KST 시각을 UTC로 표기해 저장
);

-- 에무시네마 상영시간표 이미지의 Gemini 분석 결과 캐시
create table emucine_image_cache (
  "imageHash" text primary key,         -- 이미지 SHA-256
  "imageUrl" text not null,
  schedules jsonb not null,
  "cachedAt" timestamptz not null default now()
);

-- ── 뷰 ───────────────────────────────────────────────────────────

-- 영화별 스케줄 수. 운영 DB의 뷰 정의는 API로 조회할 수 없어 결과가 같도록 작성했다
create view schedule_counts as
select "movieId", count(*) as count
from schedules
group by "movieId";

-- ── 인덱스 ───────────────────────────────────────────────────────

create index schedules_movie_id_idx on schedules ("movieId");
create index schedules_date_idx on schedules (date);

-- ── RLS 비활성화 (내부 관리 툴) ──────────────────────────────────

alter table movies disable row level security;
alter table schedules disable row level security;
