// /.netlify/functions/ask — 企业地缘风险问答（Netlify Functions 版本）
// 通过 netlify.toml 的 rewrite，前端仍用 /api/ask 访问。
// API key 只从环境变量 DEEPSEEK_API_KEY 读取，绝不进入前端代码。
//
// Netlify 与 Vercel 的区别：
//  - 函数签名是 exports.handler = async (event, context) => ({statusCode, body})，
//    event.body 是「字符串」，需要自己 JSON.parse。
//  - 用静态 require 读取 data：Netlify 打包时会把被 require 的 JSON 内联进函数包，
//    否则线上读函数目录外的文件会「no such file or directory」。
const events = require('../../data/risk_events.json');

const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1';
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

const JSON_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json; charset=utf-8',
};

function buildSystemPrompt(events) {
  const list = events
    .map(e => `- ${e.发布日期}｜${e.国家}｜${e.风险类型}｜${e.标题}｜${e.正文摘要}｜来源：${e.来源}`)
    .join('\n');
  return [
    '你是一名资深的企业地缘风险分析师，服务于半导体供应链风险管理团队。',
    `下面是本次会话唯一可用的风险事件数据（共 ${events.length} 条）：`,
    list,
    '',
    '回答规则：',
    '1. 必须只依据上述数据回答，不得编造、不得补充数据之外的信息；',
    '2. 若数据中没有相关信息，请明确说明“数据中未包含该信息”；',
    '3. 用中文回答，条理清晰、分点列出；',
    '4. 避免使用 Markdown 标记符号（如 #、*、- 等），用自然段落和数字序号表达即可。',
  ].join('\n');
}

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: JSON_HEADERS, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: JSON_HEADERS, body: JSON.stringify({ error: '仅支持 POST 请求' }) };
  }

  try {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: '服务端未配置 DEEPSEEK_API_KEY 环境变量' }) };
    }

    let question = '';
    try { question = (JSON.parse(event.body || '{}').question || '').toString().trim(); } catch (_) {}
    if (!question) {
      return { statusCode: 400, headers: JSON_HEADERS, body: JSON.stringify({ error: '问题不能为空' }) };
    }

    const upstream = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: [
          { role: 'system', content: buildSystemPrompt(events) },
          { role: 'user', content: question },
        ],
        temperature: 0.3,
      }),
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      return { statusCode: upstream.status, headers: JSON_HEADERS, body: JSON.stringify({ error: 'DeepSeek 接口调用失败', detail: detail.slice(0, 500) }) };
    }

    const data = await upstream.json();
    const answer = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!answer) {
      return { statusCode: 502, headers: JSON_HEADERS, body: JSON.stringify({ error: 'DeepSeek 返回内容为空', detail: JSON.stringify(data).slice(0, 500) }) };
    }

    return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify({ answer }) };
  } catch (err) {
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: '服务器内部错误', detail: String((err && err.message) || err).slice(0, 500) }) };
  }
};
