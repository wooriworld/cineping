import { scrapeKofa, fetchKofaPoster, kofaMovieUrl } from '../parsers/kofaMovieParser.js';
import { fetchMovieDetail, NaverBlockedError } from '../parsers/naverMovieApiParser.js';

const LOG = '[KOFA 수집]';
const KOFA_THEATER = 'KOFA 시네마테크';
const CHUNK = 100;
const NAVER_DELAY_MS = 2000; // 네이버 상세는 빠르게 요청하면 차단된다

const titleKey = (title) => title.replace(/\s/g, '').toLowerCase();
const scheduleKey = (s) => `${s.movieId}_${s.date}_${s.startTime}_${s.screenType}`;

/** 네이버가 제목만 같은 다른 영화를 찾는 경우가 있어, KOFA 영어 제목과 겹치는 단어가 있는지 본다 */
export function isSameEnglishTitle(a, b) {
  const words = (t) =>
    (t.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (w) => !['the', 'a', 'an', 'of', 'in', 'and'].includes(w),
    );
  const other = new Set(words(b));
  return words(a).some((w) => other.has(w));
}

/** 영어 제목·포스터는 네이버 우선, 없거나 다른 영화면 KOFA 값을 쓴다 */
async function fetchMovieInfo(movie, useNaver) {
  let naver = null;
  let blocked = false;
  if (useNaver) {
    try {
      // 연도까지 넣으면 네이버에서 검색되지 않는다
      naver = await fetchMovieDetail({ title: movie.title.replace(/\s*\(\d{4}\)/g, '') });
    } catch (err) {
      console.error(`  [네이버 조회 실패] ${movie.title}: ${err.message}`);
      blocked = err instanceof NaverBlockedError;
    }
  }
  const kofaTitle = movie.kofaEnglishTitle;
  const matched =
    Boolean(naver?.englishTitle) && (!kofaTitle || isSameEnglishTitle(naver.englishTitle, kofaTitle));
  return {
    englishTitle: matched ? naver.englishTitle : kofaTitle,
    naverPoster: matched ? naver.poster : '',
    blocked,
  };
}

/**
 * KOFA 상영 중·상영 예정 영화와 상영 스케줄을 수집해 Supabase에 저장한다.
 * - movies: 제목이 같은 영화가 있으면 추가하지 않고 그 영화에 회차만 연결
 * - schedules: 오늘 이후 모든 회차를 비교해 추가/수정/삭제, 영어자막 여부는 회차 뱃지 기준
 *   (7일 뒤 회차도 저장해야 상영 예정작에 ENG 뱃지가 붙는다)
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @returns {{ added: number, skipped: number, total: number, schedulesAdded: number, schedulesDeleted: number, errors: string[] }}
 */
export async function runKofaScrape(supabase) {
  const start = Date.now();
  console.log(`\n${LOG} 시작`);

  const nowKst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const todayStr = nowKst.toISOString().slice(0, 10);

  // ── 1. 영화 + 회차 파싱 ─────────────────────────────────────────
  const movies = await scrapeKofa();
  const errors = movies.filter((m) => m.error).map((m) => `${m.title}: ${m.error}`);
  errors.forEach((msg) => console.error(`  [KOFA 상세 오류] ${msg}`));
  console.log(`${LOG} 상영작 ${movies.length}개`);

  // ── 2. 영화 DB 저장 ──────────────────────────────────────────────
  const { data: existing, error: fetchErr } = await supabase
    .from('movies')
    .select('id, title, source, releaseDate');
  if (fetchErr) throw new Error(fetchErr.message);
  const existingByTitle = new Map((existing ?? []).map((m) => [titleKey(m.title), m]));
  const idByTitle = new Map((existing ?? []).map((m) => [titleKey(m.title), m.id]));

  let added = 0;
  let useNaver = true;
  for (const movie of movies) {
    if (!movie.screenings) continue;
    // KOFA는 몇 주 간격으로 상영하므로 개봉일 대신 다음 상영일을 저장한다 (내일 이후면 UPCOMING)
    const nextDate = movie.screenings
      .map((s) => s.date)
      .sort()
      .find((d) => d >= todayStr);
    if (!nextDate) continue; // 남은 상영이 없는 영화

    const ex = existingByTitle.get(titleKey(movie.title));
    if (ex?.source === 'KOFA' && ex.releaseDate !== nextDate) {
      const { error } = await supabase
        .from('movies')
        .update({ releaseDate: nextDate })
        .eq('id', ex.id);
      if (error) throw new Error(error.message);
    }
    if (idByTitle.has(titleKey(movie.title))) continue;

    if (added > 0 && useNaver) await new Promise((r) => setTimeout(r, NAVER_DELAY_MS));
    const info = await fetchMovieInfo(movie, useNaver);
    if (info.blocked) useNaver = false;

    const { data: inserted, error: insErr } = await supabase
      .from('movies')
      .insert({
        title: movie.title,
        englishTitle: info.englishTitle,
        sourceId: movie.kofaId,
        poster: info.naverPoster || (await fetchKofaPoster(movie, nextDate)),
        releaseDate: nextDate,
        source: 'KOFA',
        createdAt: nowKst.toISOString(),
      })
      .select('id')
      .single();
    if (insErr) throw new Error(insErr.message);
    idByTitle.set(titleKey(movie.title), inserted.id);
    added++;
  }

  // ── 3. 스케줄 비교 후 저장 ───────────────────────────────────────
  const scraped = new Map();
  const failedMovieIds = new Set();
  for (const movie of movies) {
    const movieId = idByTitle.get(titleKey(movie.title));
    if (!movieId) continue;
    if (!movie.screenings) {
      failedMovieIds.add(movieId);
      continue;
    }
    for (const s of movie.screenings) {
      if (s.date < todayStr) continue;
      const row = {
        movieId,
        chain: '독립',
        theater: KOFA_THEATER,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        screenType: s.screen,
        bookingUrl: kofaMovieUrl(movie),
        hasEnglishSubtitle: s.hasEnglishSubtitle,
        lastUpdatedAt: nowKst.toISOString(),
      };
      scraped.set(scheduleKey(row), row);
    }
  }

  const { data: saved, error: savedErr } = await supabase
    .from('schedules')
    .select('id, movieId, date, startTime, endTime, screenType, bookingUrl, hasEnglishSubtitle')
    .eq('theater', KOFA_THEATER)
    .gte('date', todayStr)
    .limit(10000);
  if (savedErr) throw new Error(savedErr.message);

  const savedKeys = new Set(saved.map(scheduleKey));
  const toAdd = [...scraped.values()].filter((s) => !savedKeys.has(scheduleKey(s)));
  // 상세 조회에 실패한 영화의 회차는 지우지 않는다
  const toDeleteIds = saved
    .filter((s) => !scraped.has(scheduleKey(s)) && !failedMovieIds.has(s.movieId))
    .map((s) => s.id);

  for (let i = 0; i < toDeleteIds.length; i += CHUNK) {
    const { error } = await supabase
      .from('schedules')
      .delete()
      .in('id', toDeleteIds.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
  }
  for (let i = 0; i < toAdd.length; i += CHUNK) {
    const { error } = await supabase.from('schedules').insert(toAdd.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
  }
  for (const old of saved) {
    const s = scraped.get(scheduleKey(old));
    if (!s) continue;
    const patch = {};
    for (const key of ['endTime', 'bookingUrl', 'hasEnglishSubtitle']) {
      if (s[key] !== old[key]) patch[key] = s[key];
    }
    if (Object.keys(patch).length === 0) continue;
    const { error } = await supabase.from('schedules').update(patch).eq('id', old.id);
    if (error) throw new Error(error.message);
  }

  const skipped = movies.length - added;
  const elapsed = Date.now() - start;
  const m = Math.floor(elapsed / 60000);
  const s = Math.floor((elapsed % 60000) / 1000);
  console.log(
    `${LOG} 영화 추가 ${added}개 / 스킵 ${skipped}개 | 스케줄 추가 ${toAdd.length}개 / 삭제 ${toDeleteIds.length}개`,
  );
  console.log(`${LOG} 소요 ${m}분 ${s}초`);
  return {
    added,
    skipped,
    total: movies.length,
    schedulesAdded: toAdd.length,
    schedulesDeleted: toDeleteIds.length,
    errors,
  };
}
