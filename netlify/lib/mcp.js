/**
 * mcp.js — 依存ゼロの最小 MCP サーバ（Streamable HTTP / ステートレス / JSON 応答）
 *
 * Claude（カスタムコネクタ）や ChatGPT（コネクタ / 開発者モード）から
 * `POST <origin>/api/mcp` に JSON-RPC 2.0 を投げてもらう。
 *   - セッションを持たない（Netlify Functions は毎回別インスタンスになり得る）
 *   - SSE を開かない。GET は 405（仕様上「サーバが SSE を提供しない」の正しい答え）
 *   - 読み取り専用。書き込み・再観測のツールは置かない
 *
 * ツールは { name, title, description, inputSchema, run(args) => string|object } の配列で渡す。
 */

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const DEFAULT_MAX_CHARS = 60_000;
export const HARD_MAX_CHARS = 200_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
};

/** すべてのツールに付ける、長い結果を分割して読むための引数 */
export const PAGING_PROPS = {
  char_offset: { type: 'integer', minimum: 0, description: '長い結果の続きを読むときの文字位置（前回の末尾に出た next char_offset）' },
  max_chars: { type: 'integer', minimum: 1000, maximum: HARD_MAX_CHARS, description: `1 回で返す最大文字数（既定 ${DEFAULT_MAX_CHARS}）` },
};

/** 長い文字列を切り出し、続きの位置を末尾に書く。黙って切らない */
export function paginate(text, args = {}) {
  const total = text.length;
  const offset = Math.max(0, Math.floor(Number(args.char_offset) || 0));
  const max = Math.min(HARD_MAX_CHARS, Math.max(1000, Math.floor(Number(args.max_chars) || DEFAULT_MAX_CHARS)));
  if (offset === 0 && total <= max) return text;
  if (offset >= total) return `[char_offset ${offset} は全長 ${total} 文字を超えています]`;
  const end = Math.min(total, offset + max);
  const slice = text.slice(offset, end);
  const tail = end < total
    ? `\n\n[続きあり: ${offset}〜${end} / 全 ${total} 文字。続きは char_offset=${end} で同じツールを呼ぶ]`
    : `\n\n[終端: ${offset}〜${end} / 全 ${total} 文字]`;
  return slice + tail;
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}
function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function reply(body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
  });
}

/**
 * @param {{ name:string, version:string, title?:string, instructions?:string, tools:Array<any> }} server
 */
export function createMcpHandler(server) {
  const byName = new Map(server.tools.map((t) => [t.name, t]));
  const listed = server.tools.map(({ name, title, description, inputSchema }) => ({
    name,
    title,
    description,
    inputSchema: { ...inputSchema, properties: { ...(inputSchema.properties || {}), ...PAGING_PROPS } },
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));

  async function dispatch(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return rpcError(msg?.id, -32600, 'Invalid Request');
    }
    const isNotification = !('id' in msg);
    const { id, method, params = {} } = msg;
    if (isNotification) return null; // notifications/initialized など。応答しない

    switch (method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(asked) ? asked : SUPPORTED_PROTOCOL_VERSIONS[0];
        return rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: server.name, title: server.title, version: server.version },
          instructions: server.instructions,
        });
      }
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, { tools: listed });
      case 'resources/list':
        return rpcResult(id, { resources: [] });
      case 'prompts/list':
        return rpcResult(id, { prompts: [] });
      case 'tools/call': {
        const tool = byName.get(params.name);
        if (!tool) return rpcError(id, -32602, `Unknown tool: ${params.name}`);
        const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
        try {
          const out = await tool.run(args);
          const text = typeof out === 'string' ? out : JSON.stringify(out);
          return rpcResult(id, { content: [{ type: 'text', text: paginate(text, args) }] });
        } catch (err) {
          // ツールの失敗はプロトコルエラーにせず、モデルが読める形で返す
          return rpcResult(id, { content: [{ type: 'text', text: `エラー: ${err?.message || err}` }], isError: true });
        }
      }
      default:
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  }

  return async function handle(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') {
      return new Response('MCP endpoint: POST JSON-RPC here (Streamable HTTP, no SSE).', {
        status: 405,
        headers: { Allow: 'POST, OPTIONS', 'Content-Type': 'text/plain; charset=utf-8', ...CORS },
      });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return reply(rpcError(null, -32700, 'Parse error'), 400);
    }
    if (Array.isArray(body)) {
      if (!body.length) return reply(rpcError(null, -32600, 'Invalid Request'), 400);
      const out = (await Promise.all(body.map(dispatch))).filter(Boolean);
      return out.length ? reply(out) : reply(null, 202);
    }
    const out = await dispatch(body);
    return out ? reply(out) : reply(null, 202);
  };
}
