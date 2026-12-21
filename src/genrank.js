'use strict';
/**
 * GenRank.com API v2 서버 클라이언트.
 * - 키는 서버 환경변수 GENRANK_API_KEY에서만 읽고 브라우저에 절대 내보내지 않는다.
 * - 응답을 메모리에 캐시하고 ETag를 재사용해 한도(공모전 계정 분당 30·하루 1,000·월 10,000) 안에서 머문다.
 * - 429에서는 Retry-After를 존중해 한 번만 기다렸다 재시도하고, 그래도 막히면 오류를 그대로 올린다.
 */
const BASE = 'https://www.genrank.com/api/v2';
const cache = new Map(); // url -> {etag, body, at}
const CACHE_MS = 6 * 60 * 60 * 1000; // 주간 측정 데이터라 6시간 캐시로 충분하다
let callCount = 0;

class GenRankError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiGet(path, { key, fetchImpl = fetch } = {}) {
  if (!key) throw new GenRankError(503, 'NO_KEY', '서버에 GENRANK_API_KEY가 설정되지 않았습니다.');
  const url = `${BASE}${path}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.body;

  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  if (hit?.etag) headers['If-None-Match'] = hit.etag;

  callCount += 1;
  let res = await fetchImpl(url, { headers });
  if (res.status === 429) {
    const wait = Math.min(Number(res.headers.get('retry-after')) || 5, 30);
    await sleep(wait * 1000);
    callCount += 1;
    res = await fetchImpl(url, { headers });
  }
  if (res.status === 304 && hit) {
    hit.at = Date.now();
    return hit.body;
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { error: text.slice(0, 200) }; }
  if (!res.ok) {
    throw new GenRankError(res.status, body.code || 'API_ERROR', body.error || `GenRank API ${res.status}`);
  }
  cache.set(url, { etag: res.headers.get('etag'), body, at: Date.now() });
  return body;
}

const enc = encodeURIComponent;

/** 에너지 관련 카테고리를 여러 검색어로 모아 중복을 제거하고 관련도 순으로 정렬한다. */
async function discoverEnergyCategories(key) {
  const terms = ['수소', '연료전지', '에너지', '전기차 충전', '배터리', '태양광', 'hydrogen', 'fuel cell'];
  const byKey = new Map();
  for (const q of terms) {
    try {
      const data = await apiGet(`/categories?language=ko&q=${enc(q)}&limit=50`, { key });
      for (const c of data.categories || []) {
        if (!byKey.has(c.key)) byKey.set(c.key, { ...c, matchedTerm: q });
      }
    } catch (err) {
      if (err.status === 429) throw err;
      // 한 검색어 실패가 전체를 막지 않게 한다
    }
  }
  const score = (c) => {
    const text = `${c.name_ko || ''} ${c.name_en || ''} ${c.key}`.toLowerCase();
    let s = 0;
    if (text.includes('수소') || text.includes('hydrogen')) s += 50;
    if (text.includes('연료전지') || text.includes('fuel')) s += 45;
    if (text.includes('충전') || text.includes('charging')) s += 25;
    if (text.includes('배터리') || text.includes('battery')) s += 20;
    if (text.includes('태양광') || text.includes('solar')) s += 15;
    if (text.includes('에너지') || text.includes('energy')) s += 10;
    if (text.includes('음료') || text.includes('drink')) s -= 60; // 에너지 드링크 제외
    s += Math.min(c.questions || 0, 20);
    return s;
  };
  return [...byKey.values()]
    .map((c) => ({ ...c, relevance: score(c) }))
    .filter((c) => c.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, 24);
}

/** 한 카테고리 감사에 필요한 6개 응답을 모은다. 일부 실패는 partial로 남기고 나머지로 진단한다. */
async function fetchCategoryBundle(key, categoryKey) {
  const k = enc(categoryKey);
  const jobs = {
    category: `/categories/${k}?language=ko`,
    rankings: `/categories/${k}/rankings?language=ko&limit=50`,
    matrix: `/categories/${k}/matrix?language=ko&limit=15`,
    citations: `/categories/${k}/citations?language=ko&limit=20&urls=2`,
    history: `/categories/${k}/history?language=ko&weeks=12&top=10`,
    questions: `/categories/${k}/questions?language=ko&limit=100`,
    graph: `/categories/${k}/graph?language=ko&nodes=20&domains=10`,
  };
  const out = { partial: [] };
  await Promise.all(Object.entries(jobs).map(async ([name, path]) => {
    try {
      out[name] = await apiGet(path, { key });
    } catch (err) {
      out.partial.push({ part: name, status: err.status || 500, code: err.code || 'ERROR' });
      out[name] = null;
    }
  }));
  if (out.category?.category) out.category = out.category.category;
  return out;
}

async function searchEntity(key, q) {
  return apiGet(`/entities/search?language=ko&q=${enc(q)}&limit=10`, { key });
}

async function entityOverview(key, id) {
  return apiGet(`/entities/${enc(id)}/overview?language=ko`, { key });
}

async function runs(key) {
  return apiGet('/runs?language=ko&weeks=4', { key });
}

module.exports = {
  apiGet, discoverEnergyCategories, fetchCategoryBundle,
  searchEntity, entityOverview, runs, GenRankError,
  stats: () => ({ calls: callCount, cached: cache.size }),
};
