import { scrapeMovieSchedulesViaApi } from '../parsers/naverScheduleApiParser.js';

const LOG = '[Naver 스케줄 수집]';
const CHUNK = 100;
const PAGE = 1000;
const CONCURRENCY = 2; // 동시 처리 영화 수 (2 × 7일 = 14 동시 요청)
const BATCH_DELAY_MS = 1000; // 배치 간 딜레이

// 네이버에 없는 상영관. 모든 회차를 KOFA 수집기가 관리한다
const KOFA_THEATER = 'KOFA 시네마테크';
// 영어자막 회차만 에무시네마 수집기가 관리한다
const EMU_THEATER = '에무시네마';
// sourceId가 네이버 영화 코드가 아닌 출처
const OTHER_SOURCES = ['KOFA', 'EMUCINE'];

// 같은 극장에서 여러 관이 동시에 시작할 수 있어 상영관까지 포함
const scheduleKey = (s) => `${s.date}_${s.theater}_${s.screenType}_${s.startTime}`;

/**
 * DB 스케줄과 수집 결과를 비교해 추가/수정/삭제 대상을 계산한다.
 * 조회에 실패한 날짜의 기존 스케줄은 삭제하지 않는다.
 */
export function diffSchedules(existing, scraped, failedDates) {
  const existingMap = new Map(existing.map((s) => [scheduleKey(s), s]));
  const scrapedMap = new Map(scraped.map((s) => [scheduleKey(s), s]));

  const toAdd = [];
  const toUpdate = [];
  for (const [key, s] of scrapedMap) {
    const ex = existingMap.get(key);
    if (!ex) {
      toAdd.push(s);
    } else if (
      s.endTime !== ex.endTime ||
      s.bookingUrl !== ex.bookingUrl ||
      s.chain !== ex.chain
    ) {
      toUpdate.push({
        id: ex.id,
        endTime: s.endTime,
        bookingUrl: s.bookingUrl,
        chain: s.chain,
        lastUpdatedAt: s.lastUpdatedAt,
      });
    }
  }

  const toDeleteIds = existing
    .filter(
      (s) =>
        !scrapedMap.has(scheduleKey(s)) &&
        !failedDates.includes(s.date) &&
        s.theater !== KOFA_THEATER &&
        !(s.hasEnglishSubtitle && s.theater === EMU_THEATER),
    )
    .map((s) => s.id);

  return { toAdd, toUpdate, toDeleteIds };
}

/** Supabase는 한 번에 최대 1,000행만 반환하므로 나눠서 모두 조회한다 */
async function fetchAllSchedules(supabase, movieId) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('schedules')
      .select('*')
      .eq('movieId', movieId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`스케줄 조회 오류: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/** 네이버 영화 코드로 스케줄을 조회할 수 있는 영화인지 */
export const isNaverMovie = (m) => Boolean(m.sourceId) && !OTHER_SOURCES.includes(m.source);

/**
 * 영화 목록의 스케줄을 수집해 Supabase에 저장한다 (diff 방식).
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {Array} allMovies - movies 테이블 레코드 배열
 * @returns {{ schedulesAdded: number, errors: string[] }}
 */
export async function runNaverScheduleScrape(supabase, allMovies) {
  const start = Date.now();
  console.log(`\n${LOG} 시작`);
  const movies = allMovies.filter(isNaverMovie);
  console.log(`${LOG} 대상 ${movies.length}개`);

  // 지난 날짜 스케줄 정리
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { error: pastErr } = await supabase.from('schedules').delete().lt('date', today);
  if (pastErr) throw new Error(pastErr.message);

  let schedulesAdded = 0;
  let schedulesUpdated = 0;
  let schedulesDeleted = 0;
  const errors = [];

  async function processMovie(movie) {
    const movieStart = Date.now();
    try {
      const { schedules: scraped, failedDates } = await scrapeMovieSchedulesViaApi(movie);

      const existing = await fetchAllSchedules(supabase, movie.id);
      const { toAdd, toUpdate, toDeleteIds } = diffSchedules(existing, scraped, failedDates);

      for (let i = 0; i < toDeleteIds.length; i += CHUNK) {
        const { error: delErr } = await supabase
          .from('schedules')
          .delete()
          .in('id', toDeleteIds.slice(i, i + CHUNK));
        if (delErr) {
          console.error(
            `  [Supabase DELETE 오류] code=${delErr.code} message=${delErr.message} details=${delErr.details} hint=${delErr.hint}`,
          );
          throw new Error(delErr.message);
        }
      }

      for (let i = 0; i < toUpdate.length; i += CHUNK) {
        const { error: updErr } = await supabase
          .from('schedules')
          .upsert(toUpdate.slice(i, i + CHUNK));
        if (updErr) {
          console.error(
            `  [Supabase UPSERT 오류] code=${updErr.code} message=${updErr.message} details=${updErr.details} hint=${updErr.hint}`,
          );
          throw new Error(updErr.message);
        }
      }

      for (let i = 0; i < toAdd.length; i += CHUNK) {
        const chunk = toAdd.slice(i, i + CHUNK);
        const { error: insErr } = await supabase.from('schedules').insert(chunk);
        if (insErr) {
          console.error(
            `  [Supabase INSERT 오류] chunk[${i}~${i + chunk.length}] code=${insErr.code} message=${insErr.message} details=${insErr.details} hint=${insErr.hint}`,
          );
          console.error(`  [Supabase INSERT 오류] 첫 번째 레코드=`, JSON.stringify(chunk[0]));
          throw new Error(insErr.message);
        }
      }

      schedulesAdded += toAdd.length;
      schedulesUpdated += toUpdate.length;
      schedulesDeleted += toDeleteIds.length;
    } catch (err) {
      const elapsed = Date.now() - movieStart;
      const m = Math.floor(elapsed / 60000);
      const s = Math.floor((elapsed % 60000) / 1000);
      const msg = `${movie.title}: ${err.message}`;
      console.error(`  [오류] ${msg} (${m}분 ${s}초)`);
      errors.push(msg);
    }
  }

  // CONCURRENCY개씩 묶어 병렬 처리
  for (let i = 0; i < movies.length; i += CONCURRENCY) {
    const batch = movies.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map((movie) => processMovie(movie)));
    if (i + CONCURRENCY < movies.length) {
      await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
    }
  }

  const elapsed = Date.now() - start;
  const tm = Math.floor(elapsed / 60000);
  const ts = Math.floor((elapsed % 60000) / 1000);
  console.log(
    `${LOG} 추가 ${schedulesAdded}개 / 수정 ${schedulesUpdated}개 / 삭제 ${schedulesDeleted}개`,
  );
  console.log(`${LOG} 소요: ${tm}분 ${ts}초`);

  return { schedulesAdded, schedulesUpdated, schedulesDeleted, errors };
}
