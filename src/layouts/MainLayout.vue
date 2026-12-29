<template>
  <q-layout view="hHh lpR fFf">
    <!-- 헤더 -->
    <q-header class="layout-header text-dark">
      <q-toolbar>
        <!-- 로고 -->
        <a href="#" class="cineping-logo" @click.prevent="goHome">
          <div class="cineping-logo-icon">
            <q-icon name="movie" size="18px" color="white" />
          </div>
          <span class="cineping-logo-text">cineping</span>
        </a>

        <!-- 스페이서 -->
        <div class="header-spacer" />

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
import { useRouter } from 'vue-router';
import 'src/css/layout.css';
import 'src/css/movies-page.css';

const router = useRouter();

function goHome() {
  void router.push({ path: '/', query: {} });
}

const isLocalhost = window.location.hostname === 'localhost';

const navItems = [
  { to: '/', label: '현재 상영 영화', icon: 'movie' },
  ...(isLocalhost ? [{ to: '/admin', label: '어드민', icon: 'admin_panel_settings' }] : []),
];
</script>
