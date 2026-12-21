'use strict';
/**
 * H2 Blindspot 분석 엔진.
 * GenRank.com API 응답을 입력받아, 공식 점수와 구분되는 자체 진단 지표를 계산한다.
 * 모든 지표는 화면과 README에 공식이 공개되며, AI 추천 순위를 품질·안전 순위로 해석하지 않는다.
 */

const VALUE_CHAIN = [
  { id: 'production', label: '생산', keywords: ['수전해', '전해조', '그린수소', '블루수소', '개질', '수소생산', 'electroly', 'hydrogen production'] },
  { id: 'storage', label: '저장·운송', keywords: ['저장', '탱크', '액화', '암모니아', '운송', '파이프라인', '튜브트레일러', 'storage', 'liquefaction'] },
  { id: 'refueling', label: '충전·인프라', keywords: ['충전소', '충전', '인프라', '주유', 'refuel', 'charging', 'station'] },
  { id: 'fuelcell', label: '연료전지·모빌리티', keywords: ['연료전지', '퓨얼셀', '넥쏘', '수소차', '수소전기', '스택', 'fuel cell', 'fuelcell', 'nexo', '모빌리티'] },
  { id: 'materials', label: '소재·내구성', keywords: ['소재', '재료', '부식', '내구', '촉매', '막전극', '분리판', '수명', '열화', 'material', 'corrosion', 'catalyst', 'durability'] },
  { id: 'safety', label: '안전·인증', keywords: ['안전', '인증', '검사', '규격', '표준', '누출', '폭발', '위험', 'safety', 'certification', 'standard'] },
];

const EXPERT_CHECKS = [
  { id: 'safety', label: '안전', keywords: ['안전', '누출', '폭발', '위험', 'safety'] },
  { id: 'durability', label: '내구·수명', keywords: ['내구', '수명', '열화', '부식', 'durability', 'lifetime'] },
  { id: 'efficiency', label: '효율', keywords: ['효율', '연비', '전비', 'efficiency'] },
  { id: 'cost', label: '비용', keywords: ['가격', '비용', '요금', '보조금', 'cost', 'price'] },
  { id: 'certification', label: '인증·규격', keywords: ['인증', '규격', '표준', '검사', 'certification'] },
  { id: 'infrastructure', label: '인프라 접근성', keywords: ['충전소', '인프라', '지역', '거리', 'station'] },
];

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const round1 = (v) => Math.round(v * 10) / 10;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const stdev = (xs) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const includesAny = (text, keywords) => {
  const t = String(text || '').toLowerCase();
  return keywords.some((k) => t.includes(k.toLowerCase()));
};

function classifyValueChain(text) {
  return VALUE_CHAIN.filter((stage) => includesAny(text, stage.keywords)).map((s) => s.id);
}

/** 순위 집중도: 상위 점수 비중과 HHI(0~1). score는 카테고리 안에서만 비교 가능하다는 API 규약을 지킨다. */
function concentration(rankings = []) {
  const scores = rankings.map((r) => Number(r.score) || 0).filter((s) => s > 0);
  const total = scores.reduce((a, b) => a + b, 0);
  if (!total) return { top1Share: 0, top3Share: 0, hhi: 0, entities: rankings.length };
  const shares = scores.map((s) => s / total);
  return {
    top1Share: round1(shares[0] * 100),
    top3Share: round1(shares.slice(0, 3).reduce((a, b) => a + b, 0) * 100),
    hhi: Math.round(shares.reduce((a, s) => a + s * s, 0) * 1000) / 1000,
    entities: rankings.length,
  };
}

/**
 * AI 서비스 간 합의도.
 * matrix의 mentions/trials를 서비스별 언급률로 바꾸고, 상위 엔터티마다 변동계수(CV)를 구한다.
 * 합의도 = 100 × (1 − 평균 CV), 0~100으로 제한. 언급이 전혀 없는 엔터티는 제외한다.
 */
function consensus(matrix) {
  const rows = (matrix && matrix.rows) || [];
  const surfaces = (matrix && matrix.surfaces) || [];
  const perEntity = [];
  for (const row of rows.slice(0, 15)) {
    const rates = (row.cells || [])
      .filter((c) => c.trials > 0)
      .map((c) => c.mentions / c.trials);
    if (!rates.length || mean(rates) === 0) continue;
    const cv = stdev(rates) / mean(rates);
    perEntity.push({ name: row.name, rank: row.rank, meanRate: round1(mean(rates) * 100), cv: Math.round(cv * 100) / 100, rates: rates.map((r) => round1(r * 100)) });
  }
  const avgCv = mean(perEntity.map((e) => e.cv));
  return {
    score: perEntity.length ? round1(clamp(100 * (1 - avgCv))) : null,
    avgCv: Math.round(avgCv * 100) / 100,
    surfaces: surfaces.map((s) => ({ model_id: s.model_id, name: s.name || s.model_id, weight: s.weight })),
    perEntity,
  };
}

/**
 * 근거 품질: 인용 출처 유형 중 public(공공)·reference(참고자료) 비중.
 * 쇼핑·커뮤니티 비중이 높을수록 안전·기술 판단의 근거로는 약하다고 본다.
 */
function evidence(citations) {
  const types = (citations && citations.types) || [];
  const totals = {};
  for (const t of types) {
    totals[t.type] = (t.by_model || []).reduce((a, m) => a + (m.responses || 0), 0);
  }
  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  const strong = (totals.public || 0) + (totals.reference || 0);
  const weak = (totals.shopping || 0) + (totals.community || 0) + (totals.social || 0);
  return {
    score: total ? round1((strong / total) * 100) : null,
    strongShare: total ? round1((strong / total) * 100) : null,
    weakShare: total ? round1((weak / total) * 100) : null,
    totals,
    domains: ((citations && citations.domains) || []).slice(0, 10).map((d) => ({
      domain: d.domain, type: d.type, responses: d.responses, questions: d.questions,
    })),
    week_start: (citations && citations.week_start) || null,
  };
}

/** 순위 안정성: history에서 엔터티별 순위 변동폭 평균. 방법론 메이저 버전이 바뀌면 구간을 끊어 표시한다. */
function stability(history) {
  const points = (history && history.points) || [];
  const weeks = (history && history.weeks) || [];
  const byEntity = new Map();
  for (const p of points) {
    if (!byEntity.has(p.entity_id)) byEntity.set(p.entity_id, []);
    byEntity.get(p.entity_id).push(p);
  }
  const moves = [];
  for (const rows of byEntity.values()) {
    const sorted = [...rows].sort((a, b) => String(a.week_start).localeCompare(String(b.week_start)));
    for (let i = 1; i < sorted.length; i++) moves.push(Math.abs(sorted[i].rank - sorted[i - 1].rank));
  }
  const avgMove = mean(moves);
  const versions = [...new Set(weeks.map((w) => String(w.methodology_version || '').split('.')[0]))].filter(Boolean);
  return {
    score: moves.length ? round1(clamp(100 - avgMove * 12)) : null,
    avgRankMove: round1(avgMove),
    editions: weeks.length,
    methodologyBreak: versions.length > 1,
    versions,
  };
}

/** 전문가 점검 커버리지: 카테고리 질문 텍스트에 안전·내구·효율·비용·인증·인프라 관점이 얼마나 들어 있는가. */
function expertCoverage(questions = []) {
  const texts = questions.map((q) => q.text || '');
  const checks = EXPERT_CHECKS.map((check) => {
    const hits = texts.filter((t) => includesAny(t, check.keywords)).length;
    return { id: check.id, label: check.label, hits, share: texts.length ? round1((hits / texts.length) * 100) : 0 };
  });
  const covered = checks.filter((c) => c.hits > 0).length;
  return {
    score: round1((covered / EXPERT_CHECKS.length) * 100),
    covered,
    total: EXPERT_CHECKS.length,
    checks,
    questionCount: texts.length,
    intents: texts.length ? questions.reduce((acc, q) => { acc[q.intent || 'unknown'] = (acc[q.intent || 'unknown'] || 0) + 1; return acc; }, {}) : {},
  };
}

function valueChainCoverage(categories = [], questions = [], rankings = []) {
  const corpus = [
    ...categories.map((c) => `${c.name_ko || ''} ${c.name_en || ''} ${c.key || ''}`),
    ...questions.map((q) => q.text || ''),
    ...rankings.map((r) => r.name || ''),
  ];
  return VALUE_CHAIN.map((stage) => {
    const hits = corpus.filter((t) => includesAny(t, stage.keywords)).length;
    return { id: stage.id, label: stage.label, hits, covered: hits > 0 };
  });
}

/**
 * 사각지대 점수(자체 지표, 높을수록 사각지대 큼)
 * = 근거 부족 30 + 합의 부족 25 + 불안정 20 + 전문가 관점 부족 25.
 * 데이터가 없는 항목은 제외하고 가중치를 재정규화하며, 빠진 항목을 함께 보고한다.
 */
function blindspotScore({ evidenceScore, consensusScore, stabilityScore, expertScore }) {
  const parts = [
    { id: 'evidence', label: '근거 부족', weight: 30, value: evidenceScore },
    { id: 'consensus', label: 'AI 간 합의 부족', weight: 25, value: consensusScore },
    { id: 'stability', label: '순위 불안정', weight: 20, value: stabilityScore },
    { id: 'expert', label: '전문가 관점 부족', weight: 25, value: expertScore },
  ];
  const available = parts.filter((p) => p.value !== null && p.value !== undefined && Number.isFinite(p.value));
  const weightSum = available.reduce((a, p) => a + p.weight, 0);
  if (!weightSum) return { score: null, parts, missing: parts.map((p) => p.id) };
  const score = available.reduce((a, p) => a + (100 - clamp(p.value)) * (p.weight / weightSum), 0);
  return {
    score: round1(score),
    parts: parts.map((p) => ({ ...p, gap: p.value == null ? null : round1(100 - clamp(p.value)) })),
    missing: parts.filter((p) => p.value == null).map((p) => p.id),
  };
}

function grade(score) {
  if (score === null || score === undefined) return { label: '측정 불가', tone: 'unknown' };
  if (score >= 65) return { label: '사각지대 큼', tone: 'high' };
  if (score >= 45) return { label: '주의', tone: 'mid' };
  if (score >= 25) return { label: '보통', tone: 'low' };
  return { label: '양호', tone: 'good' };
}

function auditCategory(input) {
  const rankings = input.rankings?.rankings || input.rankings || [];
  const questions = input.questions?.questions || input.questions || [];
  const conc = concentration(rankings);
  const cons = consensus(input.matrix);
  const evid = evidence(input.citations);
  const stab = stability(input.history);
  const expert = expertCoverage(questions);
  const blind = blindspotScore({
    evidenceScore: evid.score,
    consensusScore: cons.score,
    stabilityScore: stab.score,
    expertScore: expert.score,
  });
  const chain = valueChainCoverage(input.relatedCategories || [], questions, rankings);
  const findings = [];
  if (evid.strongShare !== null && evid.strongShare < 20) {
    findings.push(`공공·참고자료 인용 비중이 ${evid.strongShare}%로 낮다. AI 답변이 기술·안전 판단의 근거보다 상업·커뮤니티 출처에 기대고 있을 수 있다.`);
  }
  if (cons.score !== null && cons.score < 55) {
    findings.push(`AI 서비스 간 합의도가 ${cons.score}점으로 낮다. 어느 AI에 묻느냐에 따라 추천이 크게 달라진다.`);
  }
  if (stab.avgRankMove >= 3) {
    findings.push(`판본 사이 평균 순위 변동이 ${stab.avgRankMove}계단이다. 한 주의 순위만으로 판단하면 흔들린다.`);
  }
  const missingChecks = expert.checks.filter((c) => c.hits === 0).map((c) => c.label);
  if (missingChecks.length) {
    findings.push(`질문 묶음에 ${missingChecks.join('·')} 관점이 없다. AI가 그 관점으로는 비교할 기회 자체가 적다.`);
  }
  const missingStages = chain.filter((s) => !s.covered).map((s) => s.label);
  if (missingStages.length) {
    findings.push(`가치사슬 중 ${missingStages.join('·')} 단계가 이 카테고리 데이터에서 보이지 않는다.`);
  }
  if (conc.top1Share >= 40) {
    findings.push(`1위 점수 비중이 ${conc.top1Share}%로 집중돼 있다. 후발·전문 기업은 AI 답변에서 구조적으로 밀릴 수 있다.`);
  }
  if (!findings.length) findings.push('뚜렷한 사각지대 신호가 적다. 그래도 AI 추천은 품질·안전 인증을 대신하지 않는다.');
  return {
    category: input.category,
    week_start: input.rankings?.week_start || evid.week_start || null,
    methodology_version: input.rankings?.methodology_version || null,
    blindspot: blind,
    grade: grade(blind.score),
    concentration: conc,
    consensus: cons,
    evidence: evid,
    stability: stab,
    expert,
    valueChain: chain,
    findings,
    rankings: rankings.slice(0, 20).map((r) => ({
      rank: r.rank, name: r.name, slug: r.slug, score: r.score,
      previous_rank: r.previous_rank ?? null,
      delta: r.previous_rank == null ? null : r.previous_rank - r.rank,
      stages: classifyValueChain(r.name),
    })),
    questions: questions.slice(0, 30).map((q) => ({ slug: q.slug, text: q.text, intent: q.intent, stages: classifyValueChain(q.text) })),
    graph: summarizeGraph(input.graph),
  };
}

function summarizeGraph(graph) {
  if (!graph) return null;
  return {
    nodes: (graph.nodes || []).slice(0, 20).map((n) => ({ name: n.name, rank: n.rank, answers: n.answers })),
    edges: (graph.edges || []).slice(0, 30),
    sourceDomains: (graph.sources?.domains || []).slice(0, 10),
  };
}

function auditEntity(overview) {
  const e = overview.entity || {};
  const summary = e.score_summary || {};
  const inclusion = summary.inclusion_rate_4w;
  const inclusionPct = inclusion == null ? null : round1(inclusion <= 1 ? inclusion * 100 : inclusion);
  const categories = (overview.categories || []).map((c) => ({
    key: c.key, name: c.name_ko || c.name_en, rank: c.rank, total: c.total,
    percentile: c.total ? round1((1 - (c.rank - 1) / c.total) * 100) : null,
    mentions_4w: c.mentions_4w, questions: c.questions,
  }));
  const modelRates = [];
  for (const q of overview.questions || []) {
    for (const m of q.models || []) {
      if (m.trials > 0) modelRates.push({ model_id: m.model_id, rate: m.mentions / m.trials });
    }
  }
  const byModel = {};
  for (const r of modelRates) {
    byModel[r.model_id] = byModel[r.model_id] || [];
    byModel[r.model_id].push(r.rate);
  }
  const surfaces = Object.entries(byModel).map(([model_id, rates]) => ({ model_id, rate: round1(mean(rates) * 100) }));
  const surfaceCv = surfaces.length > 1 && mean(surfaces.map((s) => s.rate)) > 0
    ? stdev(surfaces.map((s) => s.rate)) / mean(surfaces.map((s) => s.rate)) : null;
  return {
    entity: { id: e.id, slug: e.slug, name: e.name, type: e.type, website: e.website || null, description: e.description || null },
    inclusionPct,
    trials_4w: summary.trials_4w ?? null,
    mentions_4w: summary.mentions_4w ?? null,
    categories,
    bestPercentile: categories.length ? Math.max(...categories.map((c) => c.percentile || 0)) : null,
    surfaces,
    surfaceAgreement: surfaceCv === null ? null : round1(clamp(100 * (1 - surfaceCv))),
    coMentions: (overview.co_mentions || []).slice(0, 12),
    sources: (overview.sources || []).slice(0, 12),
    trend: overview.trend || [],
    stages: classifyValueChain(`${e.name || ''} ${e.description || ''} ${categories.map((c) => c.name).join(' ')}`),
    partial: overview.partial || [],
  };
}

module.exports = {
  VALUE_CHAIN, EXPERT_CHECKS,
  concentration, consensus, evidence, stability, expertCoverage,
  valueChainCoverage, blindspotScore, grade, auditCategory, auditEntity,
  classifyValueChain,
};
