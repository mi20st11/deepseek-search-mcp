export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const apiKey = request.headers.get("Authorization")?.replace("Bearer ", "") || env.DEEPSEEK_API_KEY;

    if (!apiKey) {
      return new Response(JSON.stringify({ error: "Missing API Key" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ status: "ok" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // 只处理 /mcp 路径
    if (url.pathname !== "/mcp") {
      return new Response("Not Found", { status: 404 });
    }

    // 关键修复：GET 请求返回 405，告诉客户端不支持 SSE 流
    if (request.method === "GET") {
      return new Response("SSE stream not supported", { status: 405 });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const { method, params, id } = body;

    // MCP 协议初始化
    if (method === "initialize") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "deepseek-search-mcp", version: "1.0.0" },
        },
      }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // 处理初始化完成通知（无需响应体）
    if (method === "notifications/initialized") {
      return new Response(null, { status: 204 });
    }

    // 列出可用工具
    if (method === "tools/list") {
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: {
          tools: [{
            name: "web_search",
            description: "Search the web using DeepSeek's official search API",
            inputSchema: {
              type: "object",
              properties: {
                query: { type: "string", description: "Search query" },
                count: { type: "integer", description: "Number of results (1-10)", default: 5 },
              },
              required: ["query"],
            },
          }],
        },
      }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // 调用工具执行搜索
    if (method === "tools/call") {
      const toolName = params?.name;
      if (toolName !== "web_search") {
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: "Tool not found" },
        }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      const query = params?.arguments?.query;
      const count = Math.min(params?.arguments?.count || 5, 10);

      if (!query) {
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Missing required argument: query" },
        }), {
          headers: { "Content-Type": "application/json" },
        });
      }

      const searchUrl = new URL("https://api.deepseek.com/v1/tools/search");
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("count", String(count));

      const searchResp = await fetch(searchUrl.toString(), {
        headers: { Authorization: `Bearer ${apiKey}` },
      });

      if (!searchResp.ok) {
        const errText = await searchResp.text();
        return new Response(JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32603, message: `DeepSeek search failed: ${errText}` },
        }), {
          status: 502,
          headers: { "Content-Type": "application/json" },
        });
      }

      const searchData = await searchResp.json();

      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{
            type: "text",
            text: JSON.stringify(searchData.results || searchData, null, 2),
          }],
        },
      }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: "Method not found" },
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  },
};