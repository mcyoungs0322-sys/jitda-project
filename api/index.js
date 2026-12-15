// 버셀에서 /api/ 로 들어오는 모든 요청을 처리하는 함수입니다.
// vercel.json 이 /api/무엇 을 /api?path=무엇 으로 넘겨 줍니다.
const { handle } = require('../lib/app');

module.exports = (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const forwarded = url.searchParams.get('path');
  const pathname = forwarded != null ? `/api/${forwarded.replace(/^\/+/, '')}` : url.pathname;
  return handle(req, res, pathname);
};
