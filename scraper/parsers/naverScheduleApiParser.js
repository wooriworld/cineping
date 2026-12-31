import * as cheerio from 'cheerio';

const SCHEDULE_API = 'https://ts-proxy.naver.com/dcontent/nqapirender.nhn';

const FETCH_HEADERS = {
  'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Referer: 'https://search.naver.com/',
};

/**
 * 오늘부터 7일치 날짜 배열 반환 (YYYY-MM-DD)
 */
function getNext7Dates() {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
    d.setDate(d.getDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

/**
 * 네이버 스케줄 API 직접 호출 → items 배열 반환
 * 응답 구조: { key, scheduleDates, items: [{ date, html }, ...] }
 */
const FETCH_TIMEOUT_MS = 10_000; // 10초

async function fetchScheduleItems(title, sourceId, date) {
  const params = new URLSearchParams({
    where: 'nexearch',
    pkid: '68',
    key: 'MovieAPIforScheduleListKB',
    _callback: 'cb',
    u9: title,
    u2: sourceId,
    u3: date,
    u4: '서울특별시',
    u5: '',
    u6: '',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${SCHEDULE_API}?${params}`, {
      headers: FETCH_HEADERS,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new Error(`NAVER API ${res.status} ${res.statusText}`);
  }

  const text = await res.text();

  // JSONP 언래핑: cb({...})
  const inner = text.slice(text.indexOf('(') + 1, text.lastIndexOf(')'));
  const parsed = JSON.parse(inner);
  return Array.isArray(parsed.items) ? parsed.items : [];
}

/**
 * items 배열 파싱 → 스케줄 배열 반환
 * 각 item: { date: 'YYYY-MM-DD', html: '여러 <li class="_scrolling_wrapper"> 연결된 문자열' }
 */
function parseItems(items, movieId) {
  const results = [];
  const lastUpdatedAt = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString();

  for (const item of items) {
    const date = item.date ?? '';
    const $ = cheerio.load(`<ul>${item.html ?? ''}</ul>`);

    $('li._scrolling_wrapper').each((_, theaterEl) => {
      const theaterName = $(theaterEl).find('a.this_link_place').text().trim();
      if (!theaterName) return;

      $(theaterEl)
        .find('li._time_check')
        .each((_, timeEl) => {
          const bookingUrl = $(timeEl).find('a.area_link').attr('href') ?? '';

          let chain = '';
          if (bookingUrl.includes('megabox.co.kr') || theaterName.startsWith('메가박스'))
            chain = '메가박스';
          else if (bookingUrl.includes('cgv.co.kr') || theaterName.startsWith('CGV')) chain = 'CGV';
          else if (bookingUrl.includes('lottecinema.co.kr') || theaterName.startsWith('롯데시네마'))
            chain = '롯데시네마';
          else if (theaterName.startsWith('씨네Q')) chain = '독립';
          else if (theaterName.startsWith('에무시네마') || bookingUrl.includes('dtryx.com'))
            chain = '독립';
          else if (theaterName.startsWith('KOFA') || theaterName.startsWith('한국영상자료원'))
            chain = '독립';

          const itemDate = ($(timeEl).attr('data-time') ?? '').slice(0, 10) || date;
          const timeContainer = $(timeEl).find('dd.this_text_time');
          const startTime = timeContainer.find('span.this_point_big').text().trim();
          const endTime = (timeContainer.text().trim().split('~')[1] ?? '').trim();
          const screenType = $(timeEl).find('dd.this_text_place').text().trim();

          if (!startTime) return;

          results.push({
            chain,
            theater: theaterName,
            date: itemDate,
            startTime,
            endTime,
            screenType,
            bookingUrl,
            movieId,
            lastUpdatedAt,
          });
        });
    });
  }

  return results;
}

/**
 * 특정 영화의 7일치 상영일정을 날짜별 병렬 요청으로 수집
 * 실패한 날짜는 한 번 더 시도하고, 그래도 실패하면 failedDates로 알린다.
 * @returns {Promise<{ schedules: Array, failedDates: string[] }>}
 */
export async function scrapeMovieSchedulesViaApi(movie) {
  const { id: movieId, title, sourceId } = movie;
  const failedDates = [];

  const results = await Promise.all(
    getNext7Dates().map(async (date) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return parseItems(await fetchScheduleItems(title, sourceId, date), movieId);
        } catch (err) {
          if (attempt === 0) continue;
          console.error(`  [스케줄 조회 실패] ${title} ${date}: ${err.message}`);
        }
      }
      failedDates.push(date);
      return [];
    }),
  );

  return { schedules: results.flat(), failedDates };
}
