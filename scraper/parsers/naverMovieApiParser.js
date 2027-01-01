import * as cheerio from 'cheerio';

const LIST_API = 'https://ts-proxy.naver.com/content/qapirender.nhn';
const SEARCH_URL = 'https://search.naver.com/search.naver';

// 네이버 검색의 "현재상영영화" / "개봉예정영화" 목록 (so: 화면과 동일한 정렬 기준)
const LISTS = [
  { q: '현재상영영화', so: 's1.dsc' },
  { q: '개봉예정영화', so: 's2.dsc' },
];

const DISPLAY = 20; // API 한 번에 받을 영화 수
const TIMEOUT_MS = 10_000;
const RETRY = 2;
const RETRY_DELAY_MS = 1000;

const HEADERS = {
  'Accept-Language': 'ko-KR,ko;q=0.9',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://search.naver.com/',
};

/** 네이버가 요청을 차단함 (403/429). 재시도하면 차단이 길어질 수 있어 바로 중단해야 한다 */
export class NaverBlockedError extends Error {}

/** 실패하면 잠시 쉬고 다시 시도한다. parse에서 던진 오류도 재시도 대상 */
async function fetchWithRetry(url, parse) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 403 || res.status === 429) {
        throw new NaverBlockedError(`네이버 요청 차단 (HTTP ${res.status})`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return parse(await res.text());
    } catch (err) {
      if (err instanceof NaverBlockedError || attempt >= RETRY) throw err;
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    }
  }
}

function parseJsonp(text) {
  const inner = text.slice(text.indexOf('(') + 1, text.lastIndexOf(')'));
  return JSON.parse(inner.replace(/\\'/g, "'"));
}

// JSON 문자열 이스케이프(\", \u0026 등) 복원
function parseJsonString(raw) {
  try {
    return JSON.parse(`"${raw}"`).trim();
  } catch {
    return raw.trim();
  }
}

function fetchListPage({ q, so }, start) {
  const params = new URLSearchParams({
    _callback: 'cb',
    key: 'MovieAPIforPList',
    pkid: '68',
    where: 'nexearch',
    start: String(start),
    display: String(DISPLAY),
    so,
    q,
  });
  return fetchWithRetry(`${LIST_API}?${params}`, parseJsonp);
}

function parseCards(items) {
  const movies = [];
  for (const item of items ?? []) {
    const $ = cheerio.load(item.html ?? '');
    $('.card_item').each((_, card) => {
      const $card = $(card);
      const $title = $card.find('a.this_text._text');
      const title = $title.text().trim();
      const os = ($title.attr('href') ?? '').match(/[?&]os=(\d+)/)?.[1];
      if (!title || !os) return;

      let releaseDate = '';
      $card.find('dl.info_group').each((_, dl) => {
        const label = $(dl).find('dt').first().text().trim();
        if (label === '개봉' || label === '재개봉') {
          releaseDate = $(dl).find('dd').first().text().trim().replace(/\.$/, '');
          return false;
        }
      });

      movies.push({ os, title, releaseDate, poster: $card.find('a.img_box img').attr('src') ?? '' });
    });
  }
  return movies;
}

async function fetchWholeList(list) {
  const first = await fetchListPage(list, 1);
  const total = parseInt(String(first.total), 10) || 0;

  const starts = [];
  for (let s = DISPLAY + 1; s <= total; s += DISPLAY) starts.push(s);
  const rest = await Promise.all(starts.map((s) => fetchListPage(list, s)));

  return [first, ...rest].flatMap((page) => parseCards(page.items));
}

/**
 * 현재상영 + 개봉예정 영화 목록을 전체 페이지 수집한다.
 * os(네이버 고유 번호)로 중복을 제거하고, 개봉일이 다르면 더 늦은 날짜를 쓴다.
 * 한쪽 목록만 실패하면 나머지로 계속 진행하고, 둘 다 실패하면 오류를 던진다.
 * @returns {Promise<{ os: string, title: string, releaseDate: string, poster: string }[]>}
 */
export async function fetchMovieList() {
  const results = await Promise.allSettled(LISTS.map(fetchWholeList));
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`  [${LISTS[i].q} 실패] ${r.reason.message}`);
    else console.log(`  ${LISTS[i].q} ${r.value.length}개`);
  });
  if (results.every((r) => r.status === 'rejected')) {
    throw new Error('네이버 영화 목록을 가져오지 못했습니다.');
  }

  const byOs = new Map();
  for (const movie of results.flatMap((r) => r.value ?? [])) {
    const prev = byOs.get(movie.os);
    if (!prev || movie.releaseDate > prev.releaseDate) byOs.set(movie.os, movie);
  }
  return [...byOs.values()];
}

/**
 * 영화 상세 검색 페이지에서 영어 제목·영화 코드·포스터를 추출한다.
 * os를 모르면 제목만으로 검색한다 (에무시네마 등 네이버 목록에 없는 영화).
 * 스케줄 API는 os가 아닌 영화 코드(sourceId)로만 조회된다.
 * @returns {Promise<{ sourceId: string, englishTitle: string, poster: string }>}
 */
export function fetchMovieDetail({ os, title }) {
  const params = new URLSearchParams({
    where: 'nexearch',
    sm: 'tab_etc',
    pkid: '68',
    qvt: '0',
    query: title,
  });
  if (os) params.set('os', os);
  return fetchWithRetry(`${SEARCH_URL}?${params}`, (html) => {
    const sourceId =
      html.match(/data-did="MOVIE"[^>]*data-cid="(\d+)"/)?.[1] ??
      html.match(/"movieCode":"(\d+)"/)?.[1] ??
      '';
    const candidate = parseJsonString(html.match(/"titleEn":"((?:[^"\\]|\\.)*)"/)?.[1] ?? '');
    const posterSrc = cheerio.load(html)('img[alt="포스터"]').first().attr('src') ?? '';
    return {
      sourceId,
      englishTitle: /[a-zA-Z]/.test(candidate) ? candidate : '',
      poster: posterSrc.startsWith('http') ? posterSrc : '',
    };
  });
}
