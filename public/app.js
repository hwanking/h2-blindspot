'use strict';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, suffix = '') => (v === null || v === undefined || Number.isNaN(v) ? '—' : `${v}${suffix}`);

let currentAudit = null;
let liveMode = false;

async function getJson(path) {
  const res = await fetch(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `요청 실패 (${res.status})`);
  return body;
}

function bar(label, value, cls = '') {
  const width = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value));
  return `<div class="bar-row"><span>${esc(label)}</span><span class="bar ${cls}"><i style="width:${width}%"></i></span><b>${fmt(value)}</b></div>`;
}

function stageChips(stages) {
  const labels = { production: '생산', storage: '저장·운송', refueling: '충전·인프라', fuelcell: '연료전지·모빌리티', materials: '소재·내구성', safety: '안전·인증' };
  if (!stages?.length) return '<span class="stage missing">분류 없음</span>';
  return stages.map((s) => `<span class="stage">${esc(labels[s] || s)}</span>`).join('');
}

function renderAudit(audit, partial) {
  currentAudit = audit;
  const b = audit.blindspot;
  $('#weekBadge').textContent = audit.week_start ? `측정 주 ${audit.week_start}` : '측정 주 정보 없음';
  const parts = b.parts.map((p) => bar(`${p.label} (가중 ${p.weight})`, p.gap, 'gap')).join('');
  const rankings = audit.rankings.map((r) => `<tr>
    <td><b>${r.rank}</b></td><td>${esc(r.name)}<br>${stageChips(r.stages)}</td>
    <td>${fmt(r.score)}</td>
    <td>${r.delta === null ? '<span class="muted">신규/비교불가</span>' : r.delta > 0 ? `<span class="delta-up">▲${r.delta}</span>` : r.delta < 0 ? `<span class="delta-down">▼${-r.delta}</span>` : '—'}</td></tr>`).join('');
  const consensusRows = audit.consensus.perEntity.slice(0, 10).map((e) => `<tr><td>${esc(e.name)}</td><td>${fmt(e.meanRate, '%')}</td><td>${fmt(e.cv)}</td><td>${e.rates.map((r) => fmt(r, '%')).join(' · ')}</td></tr>`).join('');
  const checks = audit.expert.checks.map((c) => bar(`${c.label} (${c.hits}/${audit.expert.questionCount}문항)`, c.share)).join('');
  const chain = audit.valueChain.map((s) => `<div class="node ${s.covered ? 'covered' : 'missing'}"><b>${esc(s.label)}</b><span>${s.covered ? `신호 ${s.hits}건` : '보이지 않음'}</span></div>`).join('');
  const domains = audit.evidence.domains.map((d) => `<tr><td>${esc(d.domain)}</td><td>${esc(d.type)}</td><td>${fmt(d.responses)}</td><td>${fmt(d.questions)}</td></tr>`).join('');
  const questions = audit.questions.map((q) => `<li>${esc(q.text)} ${stageChips(q.stages)}</li>`).join('');
  const partialNote = partial?.length ? `<p class="caveat">일부 데이터(${partial.map((p) => esc(p.part)).join(', ')})를 읽지 못해 해당 지표를 제외하고 재정규화했습니다.</p>` : '';

  $('#auditResult').innerHTML = `
    <div class="score-row">
      <div class="gauge">
        <div class="num tone-${audit.grade.tone}">${fmt(b.score)}</div>
        <div class="grade tone-${audit.grade.tone}">${esc(audit.grade.label)}</div>
        <div class="muted">사각지대 점수 / 100 (자체 지표)</div>
      </div>
      <div>
        <h3 style="margin-top:0">${esc(audit.category?.name_ko || audit.category?.key || '카테고리')}</h3>
        ${parts}
        <p class="muted">막대가 길수록 사각지대가 큽니다. 측정 주 ${esc(audit.week_start || '—')} · 방법론 ${esc(audit.methodology_version || '—')} · 출처: GenRank.com</p>
      </div>
    </div>
    ${partialNote}
    <div class="kpis">
      <div class="kpi"><div class="v">${fmt(audit.evidence.strongShare, '%')}</div><div class="l">공공·참고자료 인용 비중</div></div>
      <div class="kpi"><div class="v">${fmt(audit.consensus.score)}</div><div class="l">AI 서비스 간 합의도</div></div>
      <div class="kpi"><div class="v">${fmt(audit.stability.avgRankMove)}</div><div class="l">판본 간 평균 순위 변동(계단)</div></div>
      <div class="kpi"><div class="v">${audit.expert.covered}/${audit.expert.total}</div><div class="l">전문가 관점 커버리지</div></div>
    </div>
    <div class="grid2">
      <div class="card"><h3>감사 발견</h3><ul class="findings">${audit.findings.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>
      <div class="card"><h3>전문가 관점 커버리지</h3>${checks}<p class="muted">질문 ${audit.expert.questionCount}개 기준. 관점이 없는 질문 묶음에서는 AI가 그 기준으로 비교하지 않습니다.</p></div>
    </div>
    <div class="card" style="margin-top:18px"><h3>수소 가치사슬 지도</h3><div class="chain">${chain}</div>
      <p class="muted">카테고리·질문·순위 엔터티 텍스트를 생산→저장·운송→충전→연료전지→소재·내구성→안전·인증 단계로 분류한 자체 분석입니다.</p></div>
    <div class="grid2" style="margin-top:18px">
      <div class="card"><h3>순위와 집중도</h3>
        <p class="muted">1위 점수 비중 ${fmt(audit.concentration.top1Share, '%')} · 상위 3개 ${fmt(audit.concentration.top3Share, '%')} · HHI ${fmt(audit.concentration.hhi)}</p>
        <table><thead><tr><th>순위</th><th>엔터티</th><th>점수</th><th>전판 대비</th></tr></thead><tbody>${rankings || '<tr><td colspan="4">순위 데이터 없음</td></tr>'}</tbody></table></div>
      <div class="card"><h3>AI 서비스별 언급률 편차</h3>
        <p class="muted">서비스: ${audit.consensus.surfaces.map((s) => esc(s.name)).join(' · ') || '—'}</p>
        <table><thead><tr><th>엔터티</th><th>평균 언급률</th><th>변동계수</th><th>서비스별</th></tr></thead><tbody>${consensusRows || '<tr><td colspan="4">매트릭스 데이터 없음</td></tr>'}</tbody></table></div>
    </div>
    <div class="grid2" style="margin-top:18px">
      <div class="card"><h3>인용 출처 상위 도메인</h3>
        <table><thead><tr><th>도메인</th><th>유형</th><th>인용 답변</th><th>질문</th></tr></thead><tbody>${domains || '<tr><td colspan="4">인용 데이터 없음</td></tr>'}</tbody></table></div>
      <div class="card"><h3>이 카테고리의 질문</h3><ul class="findings">${questions || '<li>질문 데이터 없음</li>'}</ul></div>
    </div>
    <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn" id="copyBrief" type="button">감사 브리프 복사 (Markdown)</button>
      <button class="btn secondary" id="downloadBrief" type="button">브리프 내려받기</button>
    </div>
    <details><summary>브리프 미리보기</summary><pre class="brief" id="briefPreview"></pre></details>`;
  const brief = buildBrief(audit);
  $('#briefPreview').textContent = brief;
  $('#copyBrief').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(brief); $('#copyBrief').textContent = '복사됐습니다'; }
    catch { $('#copyBrief').textContent = '복사 실패 — 미리보기에서 직접 복사해 주세요'; }
  });
  $('#downloadBrief').addEventListener('click', () => {
    const blob = new Blob([brief], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `h2-blindspot-${audit.category?.key || 'audit'}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
}

function buildBrief(audit) {
  const lines = [
    `# H2 Blindspot 감사 브리프 — ${audit.category?.name_ko || audit.category?.key}`,
    '',
    `- 측정 주: ${audit.week_start || '—'} · 방법론: ${audit.methodology_version || '—'} · 출처: GenRank.com`,
    `- 사각지대 점수(자체 지표): ${fmt(audit.blindspot.score)}/100 (${audit.grade.label})`,
    `- 공공·참고자료 인용 비중: ${fmt(audit.evidence.strongShare, '%')} · AI 간 합의도: ${fmt(audit.consensus.score)} · 평균 순위 변동: ${fmt(audit.stability.avgRankMove)}계단 · 전문가 관점: ${audit.expert.covered}/${audit.expert.total}`,
    '',
    '## 발견',
    ...audit.findings.map((f) => `- ${f}`),
    '',
    '## 다음 행동 후보',
    '- 안전·내구·인증 수치를 담은 공공·참고자료형 페이지(기술자료, 시험 성적, 규격 대응표)를 공개해 인용 가능한 근거를 만든다.',
    '- 질문에 없는 전문가 관점(안전·수명·효율·비용)을 FAQ와 백서 제목에 그대로 넣어 AI가 비교할 문장을 제공한다.',
    '- AI 서비스마다 언급률이 갈리는 엔터티는 서비스별로 인용 출처가 다른지 확인하고, 약한 쪽 출처 유형을 보완한다.',
    '- 한 주의 순위가 아니라 판본 추이로 보고하고, 방법론 메이저 버전이 바뀐 구간은 끊어 해석한다.',
    '',
    '> AI 추천 순위는 품질·안전·인증 순위가 아닙니다. 이 브리프는 가시성의 근거와 일관성을 감사한 것입니다.',
  ];
  return lines.join('\n');
}

async function loadCategories() {
  const list = $('#categoryList');
  try {
    const status = await getJson('/api/status');
    liveMode = status.live;
    const badge = $('#modeBadge');
    badge.textContent = status.live ? '실시간 GenRank.com API 연결' : '데모 데이터 (실제 수치 아님)';
    badge.className = `badge ${status.live ? 'live' : 'demo'}`;
    const data = await getJson('/api/categories');
    if (!data.categories?.length) {
      list.innerHTML = '<p class="error">에너지 관련 카테고리를 찾지 못했습니다. 그 자체가 이 지수에서 에너지 분야가 비어 있다는 신호일 수 있습니다.</p>';
      return;
    }
    list.innerHTML = data.categories.map((c, i) => `
      <button type="button" class="chip" role="option" aria-selected="${i === 0}" data-key="${esc(c.key)}">
        ${esc(c.name_ko || c.name_en || c.key)} <small>질문 ${fmt(c.questions)} · 브랜드 ${fmt(c.brands)}</small>
      </button>`).join('');
    list.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
      list.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-selected', 'false'));
      chip.setAttribute('aria-selected', 'true');
      loadAudit(chip.dataset.key);
    }));
    await loadAudit(data.categories[0].key);
  } catch (err) {
    list.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
}

async function loadAudit(key) {
  const box = $('#auditResult');
  box.innerHTML = '<p class="muted">감사 중… 순위·매트릭스·인용·추이·질문을 모으고 있습니다.</p>';
  try {
    const data = await getJson(`/api/audit?category=${encodeURIComponent(key)}`);
    renderAudit(data.audit, data.partial);
  } catch (err) {
    box.innerHTML = `<p class="error">감사에 실패했습니다: ${esc(err.message)}<br>API 한도(429)라면 잠시 뒤 다시 시도해 주세요.</p>`;
  }
}

function renderEntity(a) {
  const cats = a.categories.map((c) => `<tr><td>${esc(c.name)}</td><td>${fmt(c.rank)} / ${fmt(c.total)}</td><td>${fmt(c.percentile, '%')}</td><td>${fmt(c.mentions_4w)}</td></tr>`).join('');
  const surfaces = a.surfaces.map((s) => bar(s.model_id, s.rate)).join('');
  const co = a.coMentions.map((c) => `<li>${esc(c.name)} <span class="muted">(함께 언급 ${fmt(c.answers)}답변)</span></li>`).join('');
  const sources = a.sources.map((s) => `<li>${esc(s.domain)} <span class="muted">(${esc(s.type)} · 인용 ${fmt(s.answers)}답변)</span></li>`).join('');
  $('#entityResult').innerHTML = `
    <h3>${esc(a.entity.name)} ${stageChips(a.stages)}</h3>
    ${a.entity.description ? `<p class="muted">${esc(a.entity.description)}</p>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="v">${fmt(a.inclusionPct, '%')}</div><div class="l">최근 4주 AI 답변 포함률</div></div>
      <div class="kpi"><div class="v">${fmt(a.bestPercentile, '%')}</div><div class="l">최고 카테고리 백분위</div></div>
      <div class="kpi"><div class="v">${fmt(a.surfaceAgreement)}</div><div class="l">AI 서비스 간 일치도</div></div>
      <div class="kpi"><div class="v">${fmt(a.mentions_4w)} / ${fmt(a.trials_4w)}</div><div class="l">언급 / 전체 답변 (4주)</div></div>
    </div>
    <div class="grid2">
      <div class="card"><h3>카테고리 위치</h3><table><thead><tr><th>카테고리</th><th>순위</th><th>백분위</th><th>언급(4주)</th></tr></thead><tbody>${cats || '<tr><td colspan="4">카테고리 데이터 없음</td></tr>'}</tbody></table></div>
      <div class="card"><h3>AI 서비스별 언급률</h3>${surfaces || '<p class="muted">서비스별 데이터 없음</p>'}
        <p class="muted">편차가 크면 “어느 AI에 묻느냐”가 추천을 바꿉니다.</p></div>
      <div class="card"><h3>함께 언급되는 엔터티</h3><ul class="findings">${co || '<li>데이터 없음</li>'}</ul></div>
      <div class="card"><h3>인용 출처</h3><ul class="findings">${sources || '<li>데이터 없음</li>'}</ul></div>
    </div>
    <p class="muted">출처: GenRank.com · 포함률은 추천 품질이나 안전성을 뜻하지 않습니다.</p>`;
}

$('#entityForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const q = $('#entityInput').value.trim();
  const box = $('#entityResult');
  if (q.length < 2) { box.innerHTML = '<p class="error">두 글자 이상 입력해 주세요.</p>'; return; }
  box.innerHTML = '<p class="muted">감사 중…</p>';
  try {
    const data = await getJson(`/api/entity?q=${encodeURIComponent(q)}`);
    renderEntity(data.entityAudit);
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
});

loadCategories();
