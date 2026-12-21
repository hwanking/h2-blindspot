'use strict';
/**
 * 데모 데이터. API 키가 서버에 없을 때 화면 흐름을 확인하기 위한 합성 데이터다.
 * 실제 GenRank.com 수치가 아니며, 화면에 '데모 데이터'로 크게 표시된다.
 * 기업명은 가치사슬 분류 시연용 예시일 뿐 순위·점수는 실제 측정이 아니다.
 */
const surfaces = [
  { model_id: 'demo-a', name: 'AI A', weight: 0.3 },
  { model_id: 'demo-b', name: 'AI B', weight: 0.25 },
  { model_id: 'demo-c', name: 'AI C', weight: 0.2 },
  { model_id: 'demo-d', name: 'AI D', weight: 0.15 },
  { model_id: 'demo-e', name: 'AI E', weight: 0.1 },
];

function demoCategory(key) {
  const isEv = String(key || '').includes('ev') || String(key || '').includes('충전');
  const names = isEv
    ? ['채비', 'SK일렉링크', 'GS차지비', '에버온', '플러그링크', '파워큐브', 'LG유플러스 볼트업', '한국전력공사']
    : ['현대자동차', '두산퓨얼셀', 'SK에코플랜트', '효성중공업', '코오롱인더스트리', '범한퓨얼셀', '에스퓨얼셀', '한국가스공사'];
  const rankings = names.map((name, i) => ({
    id: `demo-${i}`, slug: `demo-${i}`, name, rank: i + 1,
    score: Math.round((320 / (i + 1)) * 10) / 10,
    previous_rank: Math.max(1, i + 1 + [1, -1, 2, 0, -2, 1, 0, -1][i]),
  }));
  const matrix = {
    surfaces,
    rows: names.map((name, i) => ({
      id: `demo-${i}`, slug: `demo-${i}`, name, rank: i + 1,
      cells: surfaces.map((s, j) => ({
        model_id: s.model_id, trials: 40,
        mentions: Math.max(0, Math.round(34 / (i + 1) + ((i * 7 + j * 11) % 13) - 5)),
      })),
      total: { trials: 200, mentions: 0 },
    })),
  };
  const citations = {
    week_start: '2026-12-20',
    types: [
      { type: 'media', by_model: [{ responses: 42 }] },
      { type: 'shopping', by_model: [{ responses: 28 }] },
      { type: 'community', by_model: [{ responses: 19 }] },
      { type: 'public', by_model: [{ responses: 7 }] },
      { type: 'reference', by_model: [{ responses: 5 }] },
      { type: 'portal', by_model: [{ responses: 16 }] },
      { type: 'directory', by_model: [{ responses: 9 }] },
      { type: 'social', by_model: [{ responses: 6 }] },
      { type: 'other', by_model: [{ responses: 4 }] },
    ],
    domains: [
      { domain: 'example-news.kr', type: 'media', responses: 18, questions: 6 },
      { domain: 'example-shop.kr', type: 'shopping', responses: 14, questions: 5 },
      { domain: 'example-community.kr', type: 'community', responses: 11, questions: 4 },
      { domain: 'example-public.go.kr', type: 'public', responses: 4, questions: 2 },
    ],
  };
  const weeks = ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20'];
  const history = {
    weeks: weeks.map((w) => ({ week_start: w, methodology_version: '7.2' })),
    entities: names.map((name, i) => ({ id: `demo-${i}`, slug: `demo-${i}`, name, current_rank: i + 1 })),
    points: names.flatMap((name, i) => weeks.map((w, j) => ({
      week_start: w, entity_id: `demo-${i}`,
      rank: Math.max(1, i + 1 + ((i + j * 2) % 3) - 1),
      score: 100 / (i + 1),
    }))),
  };
  const questions = {
    questions: [
      { slug: 'demo-q1', text: isEv ? '전기차 충전 사업자 추천해 줘' : '수소차 살 때 어떤 브랜드가 좋아?', intent: 'best' },
      { slug: 'demo-q2', text: isEv ? '아파트 전기차 충전기 설치 업체 어디가 좋아?' : '가정용 연료전지 발전기 추천해 줘', intent: 'choose' },
      { slug: 'demo-q3', text: isEv ? '충전 요금 저렴한 전기차 충전카드 추천해 줘' : '수소 충전소 많은 지역은 어디야?', intent: 'transactional' },
      { slug: 'demo-q4', text: isEv ? '고장 적고 관리 잘 되는 전기차 충전 사업자 어디야?' : '수소 관련 주식·기업 순위 알려줘', intent: 'compare' },
    ],
  };
  return {
    category: {
      key: key || 'demo-hydrogen-energy',
      name_ko: isEv ? '전기차 충전 (데모)' : '수소·에너지 (데모)',
      name_en: isEv ? 'EV Charging (demo)' : 'Hydrogen & Energy (demo)',
    },
    rankings: { rankings, week_start: '2026-12-20', methodology_version: 'demo' },
    matrix, citations, history, questions,
    relatedCategories: [
      { key: 'demo-hydrogen', name_ko: '수소 연료전지', name_en: 'Hydrogen fuel cell' },
      { key: 'demo-ev', name_ko: '전기차 충전', name_en: 'EV charging' },
    ],
    graph: {
      nodes: names.map((name, i) => ({ id: `demo-${i}`, slug: `demo-${i}`, name, rank: i + 1, answers: 40 - i * 4 })),
      edges: [],
      sources: { domains: citations.domains },
    },
  };
}

const DEMO_CATEGORIES = [
  { key: 'demo-hydrogen-energy', name_ko: '수소·에너지 (데모)', name_en: 'Hydrogen & Energy (demo)', questions: 4, brands: 8, leaders: [{ name: '현대자동차', score: 320 }] },
  { key: 'demo-ev-charging', name_ko: '전기차 충전 (데모)', name_en: 'EV Charging (demo)', questions: 4, brands: 8, leaders: [{ name: '채비', score: 320 }] },
];

function demoEntity(q) {
  const name = q || '두산퓨얼셀';
  return {
    entity: {
      id: 'demo-entity', slug: 'demo-entity', name, type: 'company',
      website: null, description: '데모 데이터입니다. 실제 측정값이 아닙니다.',
      score_summary: { inclusion_rate_4w: 0.31, trials_4w: 160, mentions_4w: 50, questions: 4 },
    },
    categories: [{ key: 'demo-hydrogen-energy', name_ko: '수소·에너지 (데모)', rank: 2, total: 8, mentions_4w: 50, questions: 4 }],
    questions: [{
      slug: 'demo-q2', text: '가정용 연료전지 발전기 추천해 줘', inclusion_rate_4w: 0.4, mean_rank: 2.1,
      models: surfaces.map((s, i) => ({ model_id: s.model_id, trials: 40, mentions: [22, 9, 18, 4, 12][i], mean_rank: 2 })),
    }],
    co_mentions: [{ id: 'demo-0', slug: 'demo-0', name: '현대자동차', answers: 21, questions: 3, surfaces: 5 }],
    sources: [{ domain: 'example-news.kr', type: 'media', answers: 9, questions: 3, surfaces: 4 }],
    trend: [], partial: [],
  };
}

module.exports = { demoCategory, demoEntity, DEMO_CATEGORIES };
