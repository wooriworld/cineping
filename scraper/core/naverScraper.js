import {
  fetchMovieList,
  fetchMovieDetail,
  NaverBlockedError,
} from '../parsers/naverMovieApiParser.js';

const LOG = '[Naver 수집]';
const DETAIL_DELAY_MS = 2000; // 상세 페이지는 빠르게 요청하면 차단되므로 한 편씩 천천히 조회

/**
 * 네이버 영화 목록을 수집해 DB와 비교하고, 저장할 내용만 계산한다 (DB에 쓰지 않음).
 * @param {Array} existing - movies 테이블 레코드 (id, title, englishTitle, sourceId, source)
 */
export async function planNaverMovies(existing) {
  const listed = await fetchMovieList();
  console.log(`${LOG} 중복 제거 후 ${listed.length}개`);

  // 영어 제목과 영화 코드가 모두 있는 영화는 상세 조회 생략
  const existingByTitle = new Map(existing.map((m) => [m.title, m]));
  const targets = listed.filter((m) => {
    const ex = existingByTitle.get(m.title);
    return !ex?.englishTitle || !ex?.sourceId || ex.source === 'KOFA';
  });

  const details = new Map();
  for (const [i, movie] of targets.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, DETAIL_DELAY_MS));
    try {
      details.set(movie.os, await fetchMovieDetail(movie));
    } catch (err) {
      // 영어 제목·영화 코드가 빈 채로 저장되고, 다음 수집 때 다시 시도한다
      console.error(`  [상세 조회 실패] ${movie.title}: ${err.message}`);
      if (err instanceof NaverBlockedError) {
        console.error(`  상세 조회 중단 — 남은 ${targets.length - i}개는 다음 수집에서 이어서 조회`);
        break;
      }
    }
  }

  const naverIds = new Set(existing.filter((m) => m.source === 'NAVER').map((m) => m.sourceId));
  const insertTitles = new Set();
  const toInsert = [];
  const toUpdate = [];

  for (const movie of targets) {
    const { sourceId = '', englishTitle = '' } = details.get(movie.os) ?? {};
    const ex = existingByTitle.get(movie.title);

    if (ex) {
      const patch = {};
      if (!ex.englishTitle && englishTitle) patch.englishTitle = englishTitle;
      if (!ex.sourceId && sourceId) patch.sourceId = sourceId;
      // KOFA에서 먼저 등록된 영화가 일반 극장에 걸리면 네이버 스케줄도 받도록 전환
      if (ex.source === 'KOFA' && sourceId && !naverIds.has(sourceId)) {
        Object.assign(patch, { source: 'NAVER', sourceId, releaseDate: movie.releaseDate });
        if (movie.poster) patch.poster = movie.poster;
      }
      if (Object.keys(patch).length > 0) toUpdate.push({ id: ex.id, title: ex.title, patch });
      continue;
    }

    // 네이버에서 제목 표기만 바뀐 영화
    if (sourceId && naverIds.has(sourceId)) continue;
    // movies.title 은 unique라 제목이 같은 다른 영화는 함께 저장할 수 없음
    if (insertTitles.has(movie.title)) {
      console.warn(`  [건너뜀] 제목이 같은 다른 영화: ${movie.title} (os ${movie.os})`);
      continue;
    }
    insertTitles.add(movie.title);
    toInsert.push({
      title: movie.title,
      englishTitle,
      sourceId,
      poster: movie.poster,
      releaseDate: movie.releaseDate,
      source: 'NAVER',
    });
  }

  return { total: listed.length, toInsert, toUpdate };
}

/**
 * 네이버 현재상영·개봉예정 영화를 수집해 Supabase에 저장한다.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @returns {{ added: number, skipped: number, total: number }}
 */
export async function runNaverScrape(supabase) {
  const start = Date.now();
  console.log(`\n${LOG} 시작`);

  const { data: existing, error: fetchErr } = await supabase
    .from('movies')
    .select('id, title, englishTitle, sourceId, source');
  if (fetchErr) throw new Error(fetchErr.message);

  const { total, toInsert, toUpdate } = await planNaverMovies(existing ?? []);

  if (toInsert.length > 0) {
    const createdAt = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString();
    const { error } = await supabase
      .from('movies')
      .insert(toInsert.map((movie) => ({ ...movie, createdAt })));
    if (error) throw new Error(error.message);
  }

  for (const { id, patch } of toUpdate) {
    const { error } = await supabase.from('movies').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  const added = toInsert.length;
  const skipped = total - added;

  const elapsed = Date.now() - start;
  const m = Math.floor(elapsed / 60000);
  const s = Math.floor((elapsed % 60000) / 1000);
  console.log(`${LOG} 추가 ${added}개 / 보완 ${toUpdate.length}개 / 스킵 ${skipped}개`);
  console.log(`${LOG} 소요 ${m}분 ${s}초`);

  return { added, skipped, total };
}
