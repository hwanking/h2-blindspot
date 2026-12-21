'use strict';
// Vercel 함수: /api — 실제 처리는 server.js 핸들러가 경로를 보고 나눈다.
// 나머지 경로는 api/status.js처럼 경로별 파일이 맡는다. vercel.json 리라이트로
// 한 파일에 몰면 원래 경로가 사라져 모든 API가 404가 되므로 쓰지 않는다.
module.exports = require('../server');
