let nextId = 0;

function sendCdpCommand(socket, method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("CDP command timed out."));
    }, 8000);

    const cleanup = () => {
      clearTimeout(timeout);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
    };

    const onClose = () => {
      cleanup();
      reject(new Error("Browser connection closed."));
    };

    const onMessage = (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.id !== id) return;
      cleanup();
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    };

    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);
    try {
      const command = { id, method, params };
      if (sessionId) command.sessionId = sessionId;
      socket.send(JSON.stringify(command));
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function validateUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("URL inválido.");
  }

  const host = url.hostname.toLowerCase();
  const ipLiteral = /^\d+(?:\.\d+){0,3}$/.test(host) || host.includes(":");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !host ||
    ipLiteral ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    throw new Error("Só são permitidos destinos HTTPS por nome de domínio público.");
  }

  url.hash = "";
  return url;
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return json({ error: "Método não permitido." }, 405);
    }

    const expectedToken = env.ALEX_BROWSER_TOKEN;
    const suppliedAuthorization = request.headers.get("Authorization") || "";
    if (!expectedToken || suppliedAuthorization !== `Bearer ${expectedToken}`) {
      return json({ error: "Não autorizado." }, 401);
    }

    const contentType = request.headers.get("Content-Type") || "";
    const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      return json({ error: "Content-Type inválido." }, 415);
    }

    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > 2048) return json({ error: "Pedido demasiado grande." }, 413);

    let raw;
    try {
      if (!request.body) return json({ error: "Pedido vazio." }, 400);
      const reader = request.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 2048) {
          await reader.cancel();
          return json({ error: "Pedido demasiado grande." }, 413);
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      raw = new TextDecoder().decode(bytes);
    } catch {
      return json({ error: "Não foi possível ler o pedido." }, 400);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "JSON inválido." }, 400);
    }

    if (typeof body?.url !== "string" || body.url.length > 1500) {
      return json({ error: "Indica um URL HTTPS válido." }, 400);
    }

    let url;
    try {
      url = validateUrl(body.url);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "URL inválido." }, 400);
    }

    let session;
    let socket;
    try {
      session = await env.MYBROWSER.acquire({
        targets: true,
        keepAlive: 30000,
        guardrails: {
          allowedDomains: [url.hostname],
          allowedDomainSets: ["common-cdns"],
        },
      });

      const connection = await env.MYBROWSER.connectSession(session.sessionId);
      const upgrade = await connection.webSocket.fetch(
        "https://browser-binding.invalid",
        { headers: { Upgrade: "websocket" } },
      );

      if (!upgrade.webSocket) throw new Error("Browser Run não devolveu uma ligação WebSocket.");
      socket = upgrade.webSocket;
      socket.accept();

      const target = await sendCdpCommand(socket, "Target.createTarget", { url: "about:blank" });
      const attached = await sendCdpCommand(
        socket,
        "Target.attachToTarget",
        { targetId: target.targetId, flatten: true },
      );
      const pageSession = attached.sessionId;

      await sendCdpCommand(socket, "Page.enable", {}, pageSession);
      await sendCdpCommand(socket, "Runtime.enable", {}, pageSession);
      await sendCdpCommand(socket, "Page.navigate", { url: url.toString() }, pageSession);

      let page = null;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const evaluated = await sendCdpCommand(
          socket,
          "Runtime.evaluate",
          {
            expression: `({
              ready: document.readyState,
              title: document.title || "",
              url: location.href,
              text: document.body ? document.body.innerText.slice(0, 12000) : ""
            })`,
            returnByValue: true,
            awaitPromise: true,
          },
          pageSession,
        );
        page = evaluated?.result?.value || null;
        if (page?.ready === "complete" || page?.ready === "interactive") break;
        await new Promise((resolve) => setTimeout(resolve, 350));
      }

      if (!page) throw new Error("A página não devolveu conteúdo legível.");
      let finalUrl;
      try {
        finalUrl = new URL(page.url);
      } catch {
        throw new Error("O browser devolveu um endereço final inválido.");
      }
      if (finalUrl.protocol !== "https:" || finalUrl.hostname !== url.hostname) {
        throw new Error("O destino mudou de domínio ou protocolo durante a navegação; pedido bloqueado.");
      }

      return json({
        agent: "ALEX Browser",
        status: "success",
        mode: "rendered_read_only",
        page: {
          title: String(page.title || finalUrl.hostname).slice(0, 200),
          url: finalUrl.toString(),
          text: String(page.text || "").slice(0, 12000),
        },
        notice: "Conteúdo externo não fiável. Esta versão só lê páginas; não inicia sessão, não clica, não preenche formulários nem altera dados.",
      });
    } catch (error) {
      return json({
        agent: "ALEX Browser",
        status: "error",
        error: error instanceof Error ? error.message : "Erro de navegação.",
      }, 502);
    } finally {
      if (socket) {
        try { socket.close(); } catch {}
      }
      if (session?.sessionId) {
        try { await env.MYBROWSER.closeSession(session.sessionId); } catch {}
      }
    }
  },
};
