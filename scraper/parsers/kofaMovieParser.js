import * as cheerio from 'cheerio';

const KOFA_BASE = 'https://www.koreafilm.or.kr';
const PAGE_SIZE = 10; // 사이트가 허용하는 목록 크기

const FETCH_HEADERS = {
  'Accept-Language': 'ko-KR,ko;q=0.9',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
};

const TIMEOUT_MS = 15_000;
const DETAIL_DELAY_MS = 300;

const fetchPage = (url) =>
  fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });

async function fetchHtml(path) {
  const res = await fetchPage(`${KOFA_BASE}${path}`);
  if (!res.ok) throw new Error(`KOFA 페이지 HTTP ${res.status} (${path})`);
  return cheerio.load(await res.text());
}

function addMinutes(time, minutes) {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

/** 상영 형식·재상영 표시를 뺀 제목. 동명 영화를 구분하는 연도는 남긴다 */
export function cleanKofaTitle(title) {
  return title
    .replace(/\[\s*ENCORE\s*\]/gi, '')
    .replace(/\((?:4K|2K|16mm|35mm|70mm)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** status: now(상영 중) | upcoming(상영 예정) */
async function fetchMovieList(status) {
  const movies = new Map();
  let total = 0;

  for (let page = 1; page === 1 || (page - 1) * PAGE_SIZE < total; page++) {
    const $ = await fetchHtml(
      `/cinematheque/movies?keyword=&status=${status}&page=${page}&size=${PAGE_SIZE}`,
    );
    total = parseInt($('[data-movies-count]').first().text().replace(/,/g, ''), 10);

    $('.kofa-cinematheque-movies__card').each((_, card) => {
      const $card = $(card);
      const path = $card.find('a.kofa-cinematheque-movies__movie-link').attr('href');
      const title = $card.find('.kofa-cinematheque-movies__title strong').text().trim();
      if (!path || !title) return; // 로딩용 빈 카드

      const runtime = $card.find('.kofa-cinematheque-movies__facts').text().match(/(\d+)분/);
      const image = $card.find('.kofa-cinematheque-movies__poster-image').attr('src') ?? '';
      movies.set(path, {
        path,
        kofaId: path.split('/').pop(),
        title: cleanKofaTitle(title),
        runtime: runtime ? parseInt(runtime[1], 10) : 0,
        image: image.startsWith('/img/') ? `${KOFA_BASE}${image}` : '',
      });
    });
  }

  // 개편으로 못 읽은 경우를 0건으로 넘기지 않는다
  if (movies.size !== total) {
    throw new Error(
      `KOFA 상영작 목록을 모두 읽지 못했습니다 (${status}: ${movies.size}/${total}편). 페이지 구조가 바뀌었을 수 있습니다.`,
    );
  }
  return [...movies.values()];
}

/** 영화 상세 페이지의 영어 제목과 상영 회차 (지난 회차 포함) */
async function fetchDetail(movie) {
  const $ = await fetchHtml(movie.path);
  const screenings = [];
  $('.kofa-cinematheque-movie-detail__screening').each((_, el) => {
    const $el = $(el);
    const when = $el.find('h3').text().match(/(\d{4}-\d{2}-\d{2}).*?(\d{2}:\d{2})/s);
    if (!when) return;
    screenings.push({
      date: when[1],
      startTime: when[2],
      endTime: addMinutes(when[2], movie.runtime),
      screen: $el.find('p').first().text().match(/\d+관/)?.[0] ?? '',
      // 목록은 "영어자막", 상세는 "영문자막"으로 표기한다
      hasEnglishSubtitle: /영[어문]\s*자막/.test($el.find('.kofa-badge').text()),
    });
  });
  if (screenings.length === 0) throw new Error('상영 회차를 찾을 수 없습니다.');

  return {
    kofaEnglishTitle: cleanKofaTitle(
      $('.kofa-cinematheque-movie-detail__english-title').first().text(),
    ),
    screenings,
  };
}

/**
 * KOFA 시네마테크의 상영 중·상영 예정 영화와 회차를 수집한다.
 * 상세 조회에 실패한 영화는 screenings가 null이다.
 */
export async function scrapeKofa() {
  const listed = [];
  for (const status of ['now', 'upcoming']) listed.push(...(await fetchMovieList(status)));

  const movies = [];
  for (const movie of new Map(listed.map((m) => [m.path, m])).values()) {
    if (movies.length > 0) await new Promise((r) => setTimeout(r, DETAIL_DELAY_MS));
    try {
      movies.push({ ...movie, ...(await fetchDetail(movie)) });
    } catch (err) {
      movies.push({ ...movie, kofaEnglishTitle: '', screenings: null, error: err.message });
    }
  }
  if (movies.length > 0 && movies.every((m) => !m.screenings)) {
    throw new Error(`KOFA 상영 회차를 가져오지 못했습니다: ${movies[0].error}`);
  }
  return movies;
}

/**
 * 세로 포스터는 상영일정 페이지에만 있어 상영일이 속한 주에서 찾는다.
 * 없으면 목록의 가로 이미지를 쓴다.
 */
export async function fetchKofaPoster(movie, date) {
  try {
    const $ = await fetchHtml(`/cinematheque/schedule?view=week&date=${date}`);
    const candidates =
      $('article[data-schedule-row]')
        .filter((_, row) => $(row).find(`a[href="${movie.path}"]`).length > 0)
        .first()
        .find('img.kofa-cinematheque-schedule__poster')
        .attr('data-image-candidates') ?? '';
    for (const url of candidates.split('|').filter((u) => u.startsWith('http'))) {
      const res = await fetchPage(url);
      await res.body?.cancel();
      if (res.ok && res.headers.get('content-type')?.startsWith('image/')) return url;
    }
  } catch {
    // 목록 이미지로 대체
  }
  return movie.image;
}

export const kofaMovieUrl = (movie) => `${KOFA_BASE}${movie.path}`;
