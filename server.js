'use strict';
/**
 * H2 Blindspot 서버. 의존성 없이 Node 표준 라이브러리만 쓴다.
 * GENRANK_API_KEY가 있으면 실시간 GenRank.com API를, 없으면 명확히 표시되는 데모 데이터를 쓴다.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { auditCategory, auditEntity } = require('./src/analysis');
const genrank = require('./src/genrank');
const { demoCategory, demoEntity, DEMO_CATEGORIES } = require('./src/demo');

const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

async function handleApi(req, res, url) {
  const key = process.env.GENRANK_API_KEY || '';
  const live = Boolean(key);
  try {
    if (url.pathname === '/api/status') {
      return sendJson(res, 200, {
        live,
        mode: live ? 'live' : 'demo',
        source: 'GenRank.com',
        stats: genrank.stats(),
        note: live ? '서버 키로 GenRank.com API를 호출합니다.' : '데모 데이터입니다. 배포 서버에 GENRANK_API_KEY를 설정하면 실시간 데이터로 바뀝니다.',
      });
    }
    if (url.pathname === '/api/categories') {
      if (!live) return sendJson(res, 200, { live, categories: DEMO_CATEGORIES });
      const categories = await genrank.discoverEnergyCategories(key);
      return sendJson(res, 200, { live, categories });
    }
    if (url.pathname === '/api/audit') {
      const categoryKey = url.searchParams.get('category') || '';
      if (!categoryKey) return sendJson(res, 400, { error: 'category 파라미터가 필요합니다.' });
      if (!live) {
        const bundle = demoCategory(categoryKey);
        return sendJson(res, 200, { live, audit: auditCategory(bundle), partial: [] });
      }
      const [bundle, related] = await Promise.all([
        genrank.fetchCategoryBundle(key, categoryKey),
        genrank.discoverEnergyCategories(key).catch(() => []),
      ]);
      const audit = auditCategory({ ...bundle, relatedCategories: related });
      return sendJson(res, 200, { live, audit, partial: bundle.partial });
    }
    if (url.pathname === '/api/entity/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (q.length < 2) return sendJson(res, 400, { error: '두 글자 이상 입력해 주세요.' });
      if (!live) return sendJson(res, 200, { live, entities: [{ id: 'demo-entity', slug: 'demo-entity', name: q, type: 'company' }] });
      const data = await genrank.searchEntity(key, q);
      return sendJson(res, 200, { live, entities: data.entities || [] });
    }
    if (url.pathname === '/api/entity') {
      const id = url.searchParams.get('id') || '';
      const q = url.searchParams.get('q') || '';
      if (!id && !q) return sendJson(res, 400, { error: 'id 또는 q가 필요합니다.' });
      if (!live) return sendJson(res, 200, { live, entityAudit: auditEntity(demoEntity(q || id)) });
      let entityId = id;
      if (!entityId) {
        const found = await genrank.searchEntity(key, q);
        if (!found.entities?.length) return sendJson(res, 404, { error: `'${q}' 엔터티를 GenRank.com 지수에서 찾지 못했습니다. 그 자체가 가시성 사각지대일 수 있습니다.` });
        entityId = found.entities[0].id;
      }
      const overview = await genrank.entityOverview(key, entityId);
      return sendJson(res, 200, { live, entityAudit: auditEntity(overview) });
    }
    return sendJson(res, 404, { error: '없는 경로입니다.' });
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    return sendJson(res, status, { error: err.message || '서버 오류', code: err.code || 'ERROR' });
  }
}

function serveStatic(req, res, url) {
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.join(PUBLIC, name);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
  fs.createReadStream(file).pipe(res);
}

// Vercel 함수는 (req, res) 핸들러를, 로컬·Render는 아래 http 서버를 쓴다.
// 경로별 함수 파일(api/status.js 등)이 이 핸들러를 그대로 내보내므로
// req.url에 원래 경로(/api/status)가 남아 라우팅이 동작한다.
// 예전처럼 vercel.json에서 /(.*)를 /api/index.js로 리라이트하면
// 함수에는 /api/index.js만 전달돼 모든 API가 404가 된다.
function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  return serveStatic(req, res, url);
}

const server = http.createServer(handler);

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`H2 Blindspot listening on http://localhost:${port} (${process.env.GENRANK_API_KEY ? 'live' : 'demo'} mode)`));
}

module.exports = handler;
module.exports.server = server;
