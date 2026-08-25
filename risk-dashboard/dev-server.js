// 本地开发服务器 —— 无需 Netlify 账号 / 登录
// 1) 加载 .env（DEEPSEEK_API_KEY 等）
// 2) 静态托管 public/ 目录（与 Netlify 的 publish 目录一致）
// 3) POST /api/ask 复用同一个 netlify/functions/ask.js 处理函数（与线上行为一致）
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');

// —— 载入 .env（简单解析，不依赖第三方包） ——
(function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (k && !(k in process.env)) process.env[k] = v;
  }
})();

// Netlify 风格的处理函数：exports.handler = async (event) => ({statusCode, headers, body})
const askHandler = require('./netlify/functions/ask').handler;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);

  if (pathname === '/api/ask') {
    try {
      const raw = (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') ? await readBody(req) : '';
      const event = {
        httpMethod: req.method,
        path: pathname,
        body: raw,
        headers: req.headers,
        queryStringParameters: {},
        isBase64Encoded: false,
      };
      const result = await askHandler(event, {});
      res.writeHead(result.statusCode || 200, result.headers || {});
      res.end(result.body != null ? result.body : '');
    } catch (e) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: '服务器内部错误', detail: String((e && e.message) || e) }));
      }
    }
    return;
  }

  // 静态文件（从 public/ 提供）
  const filePath = pathname === '/' ? '/index.html' : pathname;
  const full = path.join(PUBLIC, filePath);
  if (full.startsWith(PUBLIC) && fs.existsSync(full) && fs.statSync(full).isFile()) {
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`本地开发服务器已启动: http://localhost:${PORT}`);
  console.log('问答接口: POST http://localhost:' + PORT + '/api/ask');
});
