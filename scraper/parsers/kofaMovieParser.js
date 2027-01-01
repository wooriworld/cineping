import * as cheerio from 'cheerio';

const KOFA_BASE = 'https://www.koreafilm.or.kr';
export const KOFA_SCHEDULE_URL = `${KOFA_BASE}/cinematheque/schedule?englishSubtitles=true`;

const FETCH_HEADERS = {
  'Accept-Language': 'ko-KR,ko;q=0.9',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
};

const TIMEOUT_MS = 15_000;
const DETAIL_DELAY_MS = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

const fetchPage = (url) =>
  fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });

function addMinutes(time, minutes) {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

/**
 * date가 속한 주(일~토)의 영어자막 회차를 파싱한다.
 * 구조: section#day-YYYY-MM-DD > article[data-schedule-row]
 */
async function fetchWeek(date) {
  const res = await fetchPage(`${KOFA_SCHEDULE_URL}&view=week&date=${date}`);
  if (!res.ok) throw new Error(`KOFA 스케줄 페이지 HTTP ${res.status}`);

  const $ = cheerio.load(await res.text());
  // 상영이 없는 주에도 있는 요소. 없으면 사이트가 개편된 것이므로 0건으로 넘기지 않는다
  if ($('[data-schedule-results]').length === 0) {
    throw new Error('KOFA 스케줄 페이지 구조가 바뀌어 파싱할 수 없습니다.');
  }

  const screenings = [];
  $('section[id^="day-"]').each((_, section) => {
    const day = $(section).attr('id').slice('day-'.length);

    $(section)
      .find('article[data-schedule-row]')
      .each((_, row) => {
        const $row = $(row);
        if (!$row.find('.kofa-cinematheque-schedule__tags').text().includes('영어자막')) return;

        const $link = $row.find('.kofa-cinematheque-schedule__film-title a').first();
        const title = $link.text().trim();
        const moviePath = $link.attr('href') ?? '';
        const startTime = $row.find('.kofa-cinematheque-schedule__time strong').text().trim();
        if (!title || !moviePath || !/^\d{1,2}:\d{2}$/.test(startTime)) return;

        const runtime = $row.find('.kofa-cinematheque-schedule__metadata').text().match(/(\d+)분/);
        const $poster = $row.find('img.kofa-cinematheque-schedule__poster');
        screenings.push({
          title,
          moviePath,
          posters: ($poster.attr('data-image-candidates') ?? $poster.attr('src') ?? '')
            .split('|')
            .filter((url) => url.startsWith('http')),
          date: day,
          startTime,
          endTime: addMinutes(startTime, runtime ? parseInt(runtime[1], 10) : 0),
          screen: $row.find('.kofa-cinematheque-schedule__time span').first().text().trim(),
        });
      });
  });
  return screenings;
}

async function fetchEnglishTitle(moviePath) {
  try {
    const res = await fetchPage(`${KOFA_BASE}${moviePath}`);
    if (!res.ok) return '';
    const $ = cheerio.load(await res.text());
    return $('.kofa-cinematheque-movie-detail__english-title').first().text().trim();
  } catch {
    return '';
  }
}

/** 후보 중 실제로 열리는 첫 이미지를 고른다 */
async function pickPoster(urls) {
  for (const url of urls) {
    try {
      const res = await fetchPage(url);
      await res.body?.cancel();
      if (res.ok && res.headers.get('content-type')?.startsWith('image/')) return url;
    } catch {
      // 다음 후보 확인
    }
  }
  return '';
}

/**
 * KOFA 시네마테크의 영어자막 영화와 상영 일정을 수집한다 (기준일이 속한 주 + 다음 주).
 * @param {string} [baseDate] YYYY-MM-DD, 기본값은 오늘(KST)
 * @returns {Promise<{
 *   movies: { title: string, englishTitle: string, poster: string, kofaId: string }[],
 *   schedules: { movieTitle: string, date: string, startTime: string, endTime: string, screen: string }[],
 * }>}
 */
export async function scrapeKofa(
  baseDate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
) {
  const nextWeek = new Date(Date.parse(baseDate) + 7 * DAY_MS).toISOString().slice(0, 10);
  const screenings = (await Promise.all([fetchWeek(baseDate), fetchWeek(nextWeek)])).flat();

  const movies = [];
  for (const s of new Map(screenings.map((s) => [s.moviePath, s])).values()) {
    if (movies.length > 0) await new Promise((r) => setTimeout(r, DETAIL_DELAY_MS));
    movies.push({
      title: s.title,
      englishTitle: await fetchEnglishTitle(s.moviePath),
      poster: await pickPoster(s.posters),
      kofaId: s.moviePath.split('/').pop(),
    });
  }

  const schedules = screenings.map(({ title, date, startTime, endTime, screen }) => ({
    movieTitle: title,
    date,
    startTime,
    endTime,
    screen,
  }));

  return { movies, schedules };
}
