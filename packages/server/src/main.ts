import { randomUUID } from "node:crypto";

import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import express from "express";

import { createRuntime } from "./runtime.js";

const stdioMode = process.argv.includes("--stdio");

if (stdioMode) {
  await startStdio();
} else {
  await startHttp();
}

async function startStdio(): Promise<void> {
  const runtime = await createRuntime();
  const transport = new StdioServerTransport();
  await runtime.server.connect(transport);
  runtime.logger.info("imagegen stdio transport connected");
}

async function startHttp(): Promise<void> {
  const runtime = await createRuntime();
  const app = createMcpExpressApp({ host: runtime.config.httpHost });
  app.use(express.json({ limit: "30mb" }));

  const transports = new Map<string, { server: McpServer; transport: StreamableHTTPServerTransport }>();

  app.post("/mcp", async (req, res) => {
    try {
      const requestMethod = getJsonRpcMethod(req.body);
      runtime.logger.info("HTTP MCP request received", {
        method: requestMethod,
        isInitialize: isInitializeRequest(req.body),
        hasSessionId: typeof req.headers["mcp-session-id"] === "string",
        sessionId: typeof req.headers["mcp-session-id"] === "string" ? req.headers["mcp-session-id"] : undefined,
        hostHeader: req.headers.host,
        origin: req.headers.origin,
        userAgent: req.headers["user-agent"],
      });

      const sessionId = req.headers["mcp-session-id"];
      let entry = typeof sessionId === "string" ? transports.get(sessionId) : undefined;

      if (!entry) {
        if (sessionId || !isInitializeRequest(req.body)) {
          res.status(400).json({
            jsonrpc: "2.0",
            error: { code: -32000, message: "Bad Request: No valid MCP session id provided." },
            id: null,
          });
          return;
        }

        const freshRuntime = await createRuntime();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          enableJsonResponse: true,
          onsessioninitialized: (initializedSessionId) => {
            runtime.logger.info("HTTP MCP session initialized", {
              sessionId: initializedSessionId,
            });
            transports.set(initializedSessionId, { server: freshRuntime.server, transport });
          },
        });
        await freshRuntime.server.connect(transport as any);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      await entry.transport.handleRequest(req, res, req.body);
    } catch (error) {
      runtime.logger.error("HTTP MCP request failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  app.get("/mcp", async (_req, res) => {
    res.status(405).set("Allow", "POST").send("Method Not Allowed");
  });

  app.delete("/mcp", async (_req, res) => {
    res.status(405).set("Allow", "POST").send("Method Not Allowed");
  });

  app.listen(runtime.config.httpPort, runtime.config.httpHost, () => {
    runtime.logger.info("imagegen http transport listening", {
      host: runtime.config.httpHost,
      port: runtime.config.httpPort,
    });
  });
}

function getJsonRpcMethod(body: unknown): string | undefined {
  if (!body || typeof body !== "object") {
    return undefined;
  }

  const candidate = (body as { method?: unknown }).method;
  return typeof candidate === "string" ? candidate : undefined;
}
