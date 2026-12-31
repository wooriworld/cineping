<template>
  <q-layout view="hHh lpR fFf">
    <!-- 헤더 -->
    <q-header class="layout-header text-dark">
      <q-toolbar class="layout-toolbar">
        <!-- 로고 -->
        <a href="#" class="cineping-logo" @click.prevent="goHome">
          <div class="cineping-logo-icon">
            <q-icon name="movie" size="18px" color="white" />
          </div>
          <span class="cineping-logo-text">cineping</span>
        </a>

        <!-- 스페이서 -->
        <div class="header-spacer" />

        <!-- 뱃지 필터 (메인 페이지에서만 표시) -->
        <div v-if="isMoviesPage" class="badge-filter" role="group" aria-label="뱃지 필터">
          <button
            type="button"
            class="badge-filter-btn"
            :aria-pressed="selectedBadge === null"
            @click="selectedBadge = null"
          >
            ALL
          </button>
          <button
            v-for="badge in MOVIE_BADGES"
            :key="badge"
            type="button"
            class="badge-filter-btn"
            :class="`badge-filter-btn--${badge.toLowerCase()}`"
            :aria-pressed="selectedBadge === badge"
            @click="selectedBadge = badge"
          >
            <span class="badge-filter-dot" />
            {{ badge }}
          </button>
        </div>

        <!-- 데스크탑 네비게이션 -->
        <nav class="gt-sm row items-center q-gutter-sm q-ml-sm">
          <q-btn
            v-for="item in navItems"
            :key="item.to"
            flat
            no-caps
            :label="item.label"
            :to="item.to"
            :icon="item.icon"
            size="sm"
            text-color="dark"
          />
        </nav>
      </q-toolbar>
    </q-header>

    <!-- 본문 -->
    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { MOVIE_BADGES, useMoviesFilter } from 'src/composables/useMoviesFilter';
import 'src/css/layout.css';
import 'src/css/movies-page.css';

const route = useRoute();
const router = useRouter();
const isMoviesPage = computed(() => route.path === '/');
const { selectedBadge } = useMoviesFilter();

function goHome() {
  selectedBadge.value = null;
  void router.push({ path: '/', query: {} });
}

const isLocalhost = window.location.hostname === 'localhost';

const navItems = [
  { to: '/', label: '현재 상영 영화', icon: 'movie' },
  ...(isLocalhost ? [{ to: '/admin', label: '어드민', icon: 'admin_panel_settings' }] : []),
];
</script>
