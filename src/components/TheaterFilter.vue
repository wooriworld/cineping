<template>
  <div class="theater-filter-section">
    <div class="theater-filter-inner">
      <!-- 극장 체인 드롭다운 (단일 선택) -->
      <q-btn-dropdown
        :label="chainModel"
        outline
        dense
        no-caps
        menu-anchor="bottom left"
        menu-self="top left"
        class="chain-dropdown"
      >
        <q-list dense>
          <q-item
            v-for="c in CHAINS"
            :key="c.value"
            v-close-popup
            clickable
            :active="chainModel === c.value"
            active-class="chain-item-active"
            @click="$emit('update:chainModel', c.value)"
          >
            <q-item-section>{{ c.label }}</q-item-section>
          </q-item>
        </q-list>
      </q-btn-dropdown>

      <!-- 상영관 드롭다운 -->
      <q-btn-dropdown
        :label="hallTypeModel"
        outline
        dense
        no-caps
        menu-anchor="bottom left"
        menu-self="top left"
        class="halltype-dropdown"
      >
        <q-list dense>
          <q-item
            v-for="h in HALL_TYPES"
            :key="h.value"
            v-close-popup
            clickable
            :active="hallTypeModel === h.value"
            active-class="chain-item-active"
            @click="$emit('update:hallTypeModel', h.value)"
          >
            <q-item-section>{{ h.label }}</q-item-section>
          </q-item>
        </q-list>
      </q-btn-dropdown>

      <!-- 정렬 드롭다운 (우측 정렬) -->
      <q-btn-dropdown
        :label="sortLabel"
        outline
        dense
        no-caps
        menu-anchor="bottom right"
        menu-self="top right"
        class="sort-dropdown"
      >
        <q-list dense>
          <q-item
            v-for="s in SORTS"
            :key="s.value"
            v-close-popup
            clickable
            :active="sortModel === s.value"
            active-class="chain-item-active"
            @click="$emit('update:sortModel', s.value)"
          >
            <q-item-section>{{ s.label }}</q-item-section>
          </q-item>
        </q-list>
      </q-btn-dropdown>
    </div>

    <!-- 즐겨찾는 상영관 (label 로 schedules.theater 부분일치 필터, 복수 선택) -->
    <div class="favorite-theater-inner" role="group" aria-label="즐겨찾는 상영관">
      <div class="favorite-theater-scroll">
        <q-chip
          v-for="label in FAVORITE_THEATERS"
          :key="label"
          clickable
          dense
          icon="place"
          :label="label"
          class="favorite-theater-chip"
          :class="{ 'favorite-theater-chip--active': theaterKeywordsModel.includes(label) }"
          :aria-pressed="theaterKeywordsModel.includes(label)"
          @click="toggleTheaterKeyword(label)"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import 'src/css/theater-filter.css';

export type SortType = 'theater' | 'time';

const props = defineProps<{
  chainModel: string;
  sortModel: SortType;
  hallTypeModel: string;
  theaterKeywordsModel: string[];
}>();

const emit = defineEmits<{
  'update:chainModel': [value: string];
  'update:sortModel': [value: SortType];
  'update:hallTypeModel': [value: string];
  'update:theaterKeywordsModel': [value: string[]];
}>();

const FAVORITE_THEATERS = ['영등포', '여의도', '용산', '홍대', '월드타워', '목동', '코엑스'];

// 같은 칩을 다시 누르면 선택 해제
function toggleTheaterKeyword(label: string) {
  const selected = props.theaterKeywordsModel;
  emit(
    'update:theaterKeywordsModel',
    selected.includes(label) ? selected.filter((k) => k !== label) : [...selected, label],
  );
}

const CHAINS = [
  { value: 'All Theaters', label: 'All Theaters' },
  { value: 'CGV', label: 'CGV' },
  { value: '롯데시네마', label: '롯데시네마' },
  { value: '메가박스', label: '메가박스' },
  { value: '독립', label: '독립' },
];

const HALL_TYPES = [
  { value: 'All Screens', label: 'All Screens' },
  { value: 'Standard', label: 'Standard' },
  { value: 'Premium', label: 'Premium' },
];

const SORTS = [
  { value: 'theater' as SortType, label: 'Theater' },
  { value: 'time' as SortType, label: 'Showtime' },
];

const sortLabel = computed(
  () => SORTS.find((s) => s.value === props.sortModel)?.label ?? 'Theater',
);
</script>
