import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useSupabase } from 'src/composables/useSupabase';
import { supabase } from 'src/supabase';
import type { Schedule } from 'src/types';
import { scrapeNaverSchedules } from 'src/services/scraperService';

const COLLECTION = 'schedules';

export const useSchedulesStore = defineStore('schedulesStore', () => {
  const { getWhere } = useSupabase();

  const scheduleCounts = ref<Record<string, number>>({});
  const newScheduleMovieIds = ref<Set<string>>(new Set());
  const engScheduleMovieIds = ref<Set<string>>(new Set());
  const error = ref<string | null>(null);

  async function fetchScheduleCounts() {
    try {
      const { data, error: err } = await supabase
        .from('schedule_counts')
        .select('movieId, count');
      if (err) throw new Error(err.message);
      const counts: Record<string, number> = {};
      for (const row of data ?? []) {
        counts[row.movieId] = Number(row.count);
      }
      scheduleCounts.value = counts;
    } catch (e) {
      error.value = (e as Error).message;
    }
  }

  async function fetchNewScheduleMovieIds() {
    try {
      const kstToday = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const { data, error: err } = await supabase
        .from('schedules')
        .select('movieId')
        .gte('lastUpdatedAt', `${kstToday}T00:00:00.000Z`);
      if (err) throw new Error(err.message);
      newScheduleMovieIds.value = new Set((data ?? []).map((r) => r.movieId));
    } catch (e) {
      error.value = (e as Error).message;
    }
  }

  async function fetchEngScheduleMovieIds() {
    try {
      const kstToday = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const in7days = new Date(Date.now() + 9 * 60 * 60 * 1000 + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const { data, error: err } = await supabase
        .from('schedules')
        .select('movieId')
        .eq('hasEnglishSubtitle', true)
        .gte('date', kstToday)
        .lte('date', in7days);
      if (err) throw new Error(err.message);
      engScheduleMovieIds.value = new Set((data ?? []).map((r) => r.movieId));
    } catch (e) {
      error.value = (e as Error).message;
    }
  }

  async function getByMovie(movieId: string): Promise<Schedule[]> {
    try {
      return await getWhere<Schedule>(COLLECTION, 'movieId', movieId, 10000);
    } catch (e) {
      error.value = (e as Error).message;
      return [];
    }
  }

  async function scrapeSchedulesFromNaver(): Promise<void> {
    error.value = null;
    try {
      await scrapeNaverSchedules();
    } catch (e) {
      error.value = (e as Error).message;
      throw e;
    }
  }

  return {
    scheduleCounts,
    newScheduleMovieIds,
    engScheduleMovieIds,
    error,
    fetchScheduleCounts,
    fetchNewScheduleMovieIds,
    fetchEngScheduleMovieIds,
    getByMovie,
    scrapeSchedulesFromNaver,
  };
});
