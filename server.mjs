import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDirectory = join(root, "public");
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
const copilotHome = process.env.COPILOT_HOME || join(homedir(), ".copilot");
const maxBodyBytes = 32 * 1024;
const maxMessages = 12;
const maxMessageChars = 8_000;
const maxTotalChars = 16_000;
const requestWindowMs = 60_000;
const maxRequestsPerWindow = 10;

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

let copilotClient;
let clientStart;
const requestsByAddress = new Map();

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

function validateMessages(messages) {
  // Limites de tamanho funcionam como controles operacionais: reduzem abuso e
  // mantêm previsível o volume de contexto enviado ao modelo.
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > maxMessages) {
    return "A conversa precisa conter entre 1 e 12 mensagens.";
  }

  let totalChars = 0;
  for (const message of messages) {
    if (
      !message ||
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string" ||
      message.content.trim().length === 0 ||
      message.content.length > maxMessageChars
    ) {
      return "Uma das mensagens é inválida ou excede o limite permitido.";
    }
    totalChars += message.content.length;
  }

  if (messages[messages.length - 1].role !== "user") {
    return "A última mensagem deve ser uma pergunta.";
  }
  if (totalChars > maxTotalChars) {
    return "O histórico está muito longo. Inicie uma nova conversa.";
  }

  return null;
}

function isRateLimited(address) {
  const now = Date.now();
  const requests = (requestsByAddress.get(address) || []).filter(
    (timestamp) => now - timestamp < requestWindowMs,
  );
  if (requests.length >= maxRequestsPerWindow) {
    requestsByAddress.set(address, requests);
    return true;
  }
  requests.push(now);
  requestsByAddress.set(address, requests);
  return false;
}

async function getCopilotClient() {
  if (!copilotClient) {
    // O modo coding-agent reutiliza a identidade salva pelo CLI; as sessões
    // abaixo recebem uma allowlist vazia e não podem executar ferramentas.
    copilotClient = new CopilotClient({
      mode: "coding-agent",
      runtime: RuntimeConnection.forDefault({ baseDirectory: copilotHome }),
    });
    clientStart = copilotClient.start();
  }
  await clientStart;
  return copilotClient;
}

async function handleChat(request, response) {
  if (isRateLimited(request.socket.remoteAddress || "unknown")) {
    sendJson(response, 429, {
      error: "Muitas perguntas em pouco tempo. Aguarde um minuto antes de tentar novamente.",
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
    return;
  }

  const validationError = validateMessages(
    body && typeof body === "object" ? body.messages : undefined,
  );
  if (validationError) {
    sendJson(response, 400, { error: validationError });
    return;
  }

  let client;
  let session;
  try {
    client = await getCopilotClient();
    const authStatus = await client.getAuthStatus();
    if (!authStatus.isAuthenticated) {
      sendJson(response, 503, {
        error:
          "O SDK ainda não detectou sua sessão. No mesmo terminal e usuário do aplicativo, execute `copilot login`, aguarde a confirmação e reinicie `npm start`. Se COPILOT_HOME estiver definido, mantenha o mesmo valor.",
      });
      return;
    }

    // Cada solicitação recebe uma sessão isolada; o histórico é enviado como
    // contexto explícito e a sessão temporária é removida ao final.
    session = await client.createSession({
      model: "auto",
      tools: { availableTools: [] },
      workingDirectory: tmpdir(),
      systemMessage: {
        mode: "replace",
        content:
          "Você é um assistente útil, claro e cordial. Responda no idioma da pergunta. " +
          "Seja objetivo e prefira respostas curtas para economizar tokens. " +
          "Você não tem acesso à web, arquivos ou ferramentas externas; não afirme que pesquisou fontes.",
      },
    });

    const prompt = body.messages
      .map((message) => `${message.role === "user" ? "Pessoa" : "Assistente"}: ${message.content}`)
      .join("\n\n");
    const result = await session.sendAndWait({ prompt });
    const answer = result?.data?.content;

    if (typeof answer !== "string" || answer.trim().length === 0) {
      throw new Error("O Copilot retornou uma resposta vazia.");
    }
    sendJson(response, 200, { answer });
  } catch (error) {
    console.error("Copilot request failed:", error instanceof Error ? error.message : error);
    if (!response.headersSent) {
      sendJson(response, 502, {
        error: "Não foi possível obter uma resposta do Copilot. Confira sua autenticação e tente novamente.",
      });
    }
  } finally {
    if (session && client) {
      try {
        await client.deleteSession(session.sessionId);
      } catch (error) {
        console.error("Could not remove temporary Copilot session:", error);
      }
    }
  }
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`).pathname;

  if (request.method === "POST" && pathname === "/api/chat") {
    await handleChat(request, response);
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Método não permitido." });
    return;
  }

  const fileName = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!["index.html", "styles.css", "app.js"].includes(fileName)) {
    sendJson(response, 404, { error: "Página não encontrada." });
    return;
  }

  try {
    const file = await readFile(join(publicDirectory, fileName));
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(fileName)],
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    response.end(request.method === "HEAD" ? undefined : file);
  } catch (error) {
    console.error("Could not serve static file:", error);
    sendJson(response, 500, { error: "Não foi possível carregar o aplicativo." });
  }
});

server.listen(port, host, () => {
  console.log(`Copilot Search disponível em http://${host}:${port}`);
});

async function shutdown() {
  server.close();
  if (copilotClient) {
    await copilotClient.stop();
  }
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
