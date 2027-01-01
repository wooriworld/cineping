<template>
  <q-page class="q-pa-md movies-page">
    <q-banner v-if="store.error" class="bg-negative text-white q-mb-md" rounded>
      {{ store.error }}
    </q-banner>

    <!-- 로딩 -->
    <div v-if="store.loading" class="movies-loading">
      <q-spinner size="40px" color="deep-purple" />
    </div>

    <!-- 영화 그리드 -->
    <template v-else>
      <div v-if="visibleMovies.length > 0" class="movie-grid">
        <div
          v-for="movie in visibleMovies"
          :key="movie.id"
          class="movie-card"
          @click="openScheduleDialog(movie)"
        >
          <!-- 포스터 -->
          <div class="movie-card-poster">
            <q-img v-if="movie.poster" :src="movie.poster" :ratio="2 / 3" fit="cover" />
            <div v-else class="movie-card-img-empty">
              <q-icon name="image_not_supported" size="36px" color="grey-4" />
            </div>
            <div class="movie-card-badge-wrap">
              <q-badge
                v-if="isMovieUpcoming(movie)"
                color="deep-purple"
                label="UPCOMING"
                class="movie-card-badge-item"
              />
              <q-badge
                v-else-if="isMovieNew(movie)"
                color="negative"
                label="NEW"
                class="movie-card-badge-item"
              />
              <q-badge
                v-else-if="isMovieUpdate(movie)"
                color="warning"
                label="UPDATE"
                class="movie-card-badge-item"
              />
              <q-badge
                v-if="schedulesStore.engScheduleMovieIds.has(movie.id)"
                color="primary"
                label="ENG"
                class="movie-card-badge-item"
              />
            </div>
            <div class="movie-card-overlay" />
          </div>

          <!-- 정보 -->
          <div class="movie-card-info">
            <h3 class="movie-card-title">{{ movie.title }}</h3>
            <p v-if="movie.englishTitle" class="movie-card-en">{{ movie.englishTitle }}</p>
            <div class="movie-card-meta">
              <q-icon name="calendar_today" size="11px" />
              <span>{{ movie.releaseDate || '-' }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 빈 상태 -->
      <div v-else class="movies-empty">
        <p>
          {{
            selectedBadge ? '선택한 뱃지에 해당하는 영화가 없습니다.' : '표시할 영화가 없습니다.'
          }}
        </p>
      </div>
    </template>

    <!-- 푸터 -->
    <div class="movies-footer">
      <div class="movies-footer-logo-row">
        <div class="movies-footer-logo-box">
          <q-icon name="movie" size="14px" color="white" />
        </div>
        <span class="movies-footer-logo-text">cineping</span>
      </div>
      <p class="movies-footer-copyright">© 2026 cineping. All rights reserved.</p>
    </div>

    <!-- 스케줄 조회 팝업 -->
    <q-dialog v-model="scheduleDialog" maximized>
      <q-card class="column no-wrap">
        <q-card-section class="row items-start no-wrap q-pb-none movies-dialog-header">
          <q-img
            v-if="scheduleDialogMovie?.poster"
            :src="scheduleDialogMovie.poster"
            style="width: 48px"
            ratio="0.75"
            fit="cover"
            class="movies-dialog-poster q-mr-sm"
          />
          <div class="movies-dialog-title-wrap">
            <a href="#" class="text-h6 movies-dialog-title" @click.prevent="openNaverMovieSearch">
              {{ scheduleDialogMovie?.title }}
            </a>
            <a
              v-if="scheduleDialogMovie?.englishTitle"
              href="#"
              class="movies-dialog-english-title"
              @click.prevent="openLetterboxdByEnglishTitle"
            >
              {{ scheduleDialogMovie.englishTitle }}
            </a>
          </div>
          <q-btn
            icon="close"
            flat
            round
            dense
            v-close-popup
            class="q-ml-sm movies-dialog-close-btn"
          />
        </q-card-section>

        <q-card-section class="movies-dialog-body">
          <div v-if="scheduleDialogLoading" class="text-center q-pa-lg">
            <q-spinner size="40px" color="primary" />
          </div>
          <template v-else>
            <DateSelector
              v-model="scheduleDialogDate"
              :available-dates="scheduleDialogAvailableDates"
              :new-dates="scheduleDialogNewDates"
            />
            <TheaterFilter
              v-model:chain-model="scheduleDialogChain"
              v-model:sort-model="scheduleDialogSort"
              v-model:hall-type-model="scheduleDialogHallType"
              v-model:theater-keywords-model="scheduleDialogTheaterKeywords"
            />
            <p v-if="scheduleDialogShowsAllTheaters" class="movies-dialog-notice">
              선택한 극장에 상영이 없어 전체 극장을 표시합니다.
            </p>
            <ScheduleList
              :schedules="scheduleDialogFiltered"
              :sort-model="scheduleDialogSort"
              :movie-created-at="scheduleDialogMovie?.createdAt"
            />
          </template>
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue';
import { useMeta } from 'quasar';
import { useMoviesStore } from 'src/stores/moviesStore';
import { useSchedulesStore } from 'src/stores/schedulesStore';
import type { Movie, Schedule } from 'src/types';
import DateSelector from 'src/components/DateSelector.vue';
import TheaterFilter, { type SortType } from 'src/components/TheaterFilter.vue';
import ScheduleList from 'src/components/ScheduleList.vue';
import { useMoviesFilter } from 'src/composables/useMoviesFilter';
import { trackEvent } from 'src/composables/useAnalytics';
import { openLetterboxdSearchByEnglishTitle } from 'src/composables/useLetterboxdSearch';

const store = useMoviesStore();
const { selectedBadge } = useMoviesFilter();

useMeta({
  title: 'cineping',
  meta: {
    description: {
      name: 'description',
      content:
        'Find movies in Seoul with English subtitles across CGV, Lotte Cinema, Megabox, KOFA Cinematheque and Emu Cinema. Search Korean cinema English subtitles and indie films Seoul English subs easily.',
    },
    keywords: {
      name: 'keywords',
      content:
        'movies in Seoul with English subtitles, Korean cinema English subtitles, indie films Seoul English subs, arthouse cinema Seoul English subtitles',
    },
    ogSiteName: {
      property: 'og:site_name',
      content: 'cineping',
    },
    ogTitle: {
      property: 'og:title',
      content: 'Find English Subtitled Movies in Seoul',
    },
    ogDescription: {
      property: 'og:description',
      content: 'Find English-subtitled movies and showtimes in Seoul easily.',
    },
    ogType: {
      property: 'og:type',
      content: 'website',
    },
    ogUrl: {
      property: 'og:url',
      content: 'https://wooriworld.github.io/cineping/',
    },
  },
  script: {
    ldJson: {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'cineping',
        url: 'https://wooriworld.github.io/cineping/',
      }),
    },
  },
});
const schedulesStore = useSchedulesStore();

const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

// 팝업 날짜 탭(오늘부터 7일)의 마지막 날짜
const lastTabDate = new Date(Date.now() + (9 + 6 * 24) * 60 * 60 * 1000).toISOString().slice(0, 10);

const nowTimeKST = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(11, 16);

function isMovieNew(m: Movie): boolean {
  return (m.createdAt ?? '').slice(0, 10) === today;
}

function isMovieUpdate(m: Movie): boolean {
  return schedulesStore.newScheduleMovieIds.has(m.id) && (m.createdAt ?? '').slice(0, 10) < today;
}

// releaseDate는 'YYYY.MM.DD' 또는 일자 미정인 'YYYY.MM'. 일자 미정이면 해당 월까지 개봉예정으로 본다
function isMovieUpcoming(m: Movie): boolean {
  const release = (m.releaseDate ?? '').replace(/\D/g, '');
  const todayDigits = today.replace(/-/g, '');
  if (release.length === 8) return release > todayDigits;
  if (release.length === 6) return release >= todayDigits.slice(0, 6);
  return false;
}

// 카드에 표시되는 뱃지와 같은 기준 (UPCOMING > NEW > UPDATE 중 하나 + ENG)
function matchesBadgeFilter(m: Movie): boolean {
  switch (selectedBadge.value) {
    case 'UPCOMING':
      return isMovieUpcoming(m);
    case 'NEW':
      return isMovieNew(m) && !isMovieUpcoming(m);
    case 'UPDATE':
      return isMovieUpdate(m) && !isMovieUpcoming(m);
    case 'ENG':
      return schedulesStore.engScheduleMovieIds.has(m.id);
    default:
      return true;
  }
}

// 일자 미정('YYYY.MM')은 해당 월의 맨 뒤로 정렬
function releaseSortKey(m: Movie): string {
  return (m.releaseDate ?? '').replace(/\D/g, '').padEnd(8, '9');
}

const visibleMovies = computed(() => {
  const counts = schedulesStore.scheduleCounts;
  const countOf = (m: Movie) => counts[m.id] ?? 0;
  // 개봉예정작 → NEW → 나머지
  const groupOf = (m: Movie) => (isMovieUpcoming(m) ? 0 : isMovieNew(m) ? 1 : 2);

  // 상영 스케줄이 있는 영화 + 스케줄이 아직 없는 개봉예정작
  const movies = store.movies.filter(
    (m) => (countOf(m) > 0 || isMovieUpcoming(m)) && matchesBadgeFilter(m),
  );

  return movies.sort((a, b) => {
    const groupDiff = groupOf(a) - groupOf(b);
    if (groupDiff !== 0) return groupDiff;

    // 개봉예정작은 개봉일이 가까운 순, 그 외에는 상영 회차가 많은 순 → 최근 개봉 순
    const countDiff = countOf(b) - countOf(a);
    if (isMovieUpcoming(a)) {
      return releaseSortKey(a).localeCompare(releaseSortKey(b)) || countDiff;
    }
    return countDiff || (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '');
  });
});

// ── 스케줄 조회 팝업 ──────────────────────────────────────────────
const scheduleDialog = ref(false);
const scheduleDialogMovie = ref<Movie | null>(null);
const scheduleDialogDate = ref('');
const scheduleDialogChain = ref('All Theaters');
const scheduleDialogSort = ref<SortType>('theater');
const scheduleDialogHallType = ref('All Screens');
// TheaterFilter의 즐겨찾는 상영관 중 기본 선택
const DEFAULT_THEATER_KEYWORDS = ['영등포', '여의도', '용산', '홍대'];
const scheduleDialogTheaterKeywords = ref<string[]>([]);
const scheduleDialogLoading = ref(false);
const scheduleDialogSchedules = ref<Schedule[]>([]);

function isRegularHall(screenType: string): boolean {
  const s = screenType || '';
  return (
    !s || // 상영관 정보 없음 → 일반관으로 취급
    /^\d+관$/.test(s) || // N관
    /^\d+관\(\d+층\)$/.test(s) || // N관(N층)
    /^\d+관 \d+층$/.test(s) || // N관 N층
    /^\d+관 \d+층 \(Laser\)$/.test(s) || // N관 N층 (Laser)
    /^\d+관 \(Laser\)$/.test(s) || // N관 (Laser)
    /^\d+관 B\d+층$/.test(s) // N관 BN층
  );
}

const scheduleDialogAvailableDates = computed<string[]>(() => [
  ...new Set(
    scheduleDialogSchedules.value
      .filter((s) => s.date !== today || s.startTime >= nowTimeKST)
      .map((s) => s.date),
  ),
]);

const scheduleDialogNewDates = computed<string[]>(() => {
  const movieCreatedAtKST = (scheduleDialogMovie.value?.createdAt ?? '').slice(0, 10);
  return [
    ...new Set(
      scheduleDialogSchedules.value
        .filter(
          (s) =>
            s.lastUpdatedAt && s.lastUpdatedAt.slice(0, 10) === today && movieCreatedAtKST < today,
        )
        .map((s) => s.date),
    ),
  ];
});

// 날짜·체인·상영관 조건에 맞는 회차 (극장 버튼 선택은 제외)
const scheduleDialogCandidates = computed(() =>
  scheduleDialogSchedules.value.filter((s) => {
    const matchDate =
      s.date === scheduleDialogDate.value && (s.date !== today || s.startTime >= nowTimeKST);
    const matchChain =
      scheduleDialogChain.value === 'All Theaters' || s.chain === scheduleDialogChain.value;
    const matchHallType =
      scheduleDialogHallType.value === 'All Screens' ||
      (scheduleDialogHallType.value === 'Premium'
        ? !isRegularHall(s.screenType)
        : isRegularHall(s.screenType));
    return matchDate && matchChain && matchHallType;
  }),
);

// 선택한 극장 중 하나라도 이름에 포함되는 회차
const scheduleDialogTheaterMatches = computed(() =>
  scheduleDialogCandidates.value.filter((s) =>
    scheduleDialogTheaterKeywords.value.some((k) => s.theater.includes(k)),
  ),
);

// 선택한 극장에 상영이 없으면 빈 화면 대신 전체 극장을 보여준다
const scheduleDialogShowsAllTheaters = computed(
  () =>
    scheduleDialogTheaterKeywords.value.length > 0 &&
    scheduleDialogTheaterMatches.value.length === 0 &&
    scheduleDialogCandidates.value.length > 0,
);

const scheduleDialogFiltered = computed(() =>
  scheduleDialogTheaterMatches.value.length > 0
    ? scheduleDialogTheaterMatches.value
    : scheduleDialogCandidates.value,
);

const scheduleDialogReady = ref(false);

async function openScheduleDialog(movie: Movie) {
  scheduleDialogReady.value = false;
  scheduleDialogMovie.value = movie;
  scheduleDialogDate.value = '';
  scheduleDialogChain.value = 'All Theaters';
  scheduleDialogSort.value = 'theater';
  scheduleDialogHallType.value = 'All Screens';
  scheduleDialogTheaterKeywords.value = [...DEFAULT_THEATER_KEYWORDS];
  scheduleDialogSchedules.value = [];
  scheduleDialogLoading.value = true;
  scheduleDialog.value = true;
  trackEvent('movie_open', {
    movie_title: movie.title,
    has_new_badge: isMovieNew(movie),
    has_update_badge: isMovieUpdate(movie),
    has_eng_badge: schedulesStore.engScheduleMovieIds.has(movie.id),
  });
  try {
    const list = await schedulesStore.getByMovie(movie.id);
    scheduleDialogSchedules.value = list;
    const upcoming = list.filter((s) => s.date !== today || s.startTime >= nowTimeKST);
    const dates = [...new Set(upcoming.map((s) => s.date))].sort();
    // 7일 뒤 회차만 있으면 해당하는 탭이 없으므로 선택하지 않는다
    const date = dates.find((d) => d >= today && d <= lastTabDate) ?? '';
    scheduleDialogDate.value = date;
  } finally {
    scheduleDialogLoading.value = false;
    scheduleDialogReady.value = true;
  }
}

watch(scheduleDialogDate, (val) => {
  if (!scheduleDialogReady.value || !val) return;
  trackEvent('schedule_date_select', {
    movie_title: scheduleDialogMovie.value?.title ?? '',
    date: val,
  });
});

watch(scheduleDialogChain, (val) => {
  if (!scheduleDialogReady.value) return;
  trackEvent('schedule_chain_filter', {
    movie_title: scheduleDialogMovie.value?.title ?? '',
    chain: val,
  });
});

watch(scheduleDialogHallType, (val) => {
  if (!scheduleDialogReady.value) return;
  trackEvent('schedule_hall_filter', {
    movie_title: scheduleDialogMovie.value?.title ?? '',
    hall_type: val,
  });
});

function openNaverMovieSearch() {
  const koreanTitle = scheduleDialogMovie.value?.title?.trim();
  if (!koreanTitle) return;
  const url = `https://search.naver.com/search.naver?where=nexearch&sm=top_hty&fbm=0&ie=utf8&query=${encodeURIComponent(koreanTitle)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function openLetterboxdByEnglishTitle() {
  const englishTitle = scheduleDialogMovie.value?.englishTitle;
  if (!englishTitle) return;
  openLetterboxdSearchByEnglishTitle(englishTitle);
}

onMounted(() => {
  void store.fetchMovies();
  void schedulesStore.fetchScheduleCounts();
  void schedulesStore.fetchNewScheduleMovieIds();
  void schedulesStore.fetchEngScheduleMovieIds();
});
</script>
