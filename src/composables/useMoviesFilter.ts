import { ref } from 'vue';

export type MovieBadge = 'UPCOMING' | 'NEW' | 'UPDATE' | 'ENG';

export const MOVIE_BADGES: MovieBadge[] = ['UPCOMING', 'NEW', 'UPDATE', 'ENG'];

// 헤더(MainLayout)와 목록(MoviesPage)이 함께 쓰는 상태. null이면 전체 표시
const selectedBadge = ref<MovieBadge | null>(null);

export function useMoviesFilter() {
  return { selectedBadge };
}
