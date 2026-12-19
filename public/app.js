const form = document.querySelector("#chat-form");
const promptInput = document.querySelector("#prompt");
const sendButton = document.querySelector("#send-button");
const charCount = document.querySelector("#char-count");
const conversation = document.querySelector("#conversation");
const welcome = document.querySelector("#welcome");
const suggestions = document.querySelector("#suggestions");
const mainContent = document.querySelector(".main-content");
const announcer = document.querySelector("#announcer");

const maxMessages = 12;
let messages = [];
let isSending = false;

function getRequestMessages() {
  // A interface mantém a conversa visível, mas envia apenas contexto recente e
  // limitado para equilibrar continuidade, privacidade e consumo de tokens.
  const context = messages.slice(-maxMessages).map((message) => ({
    role: message.role,
    content: message.content.slice(0, 2_000),
  }));
  let totalChars = context.reduce((total, message) => total + message.content.length, 0);

  while (context.length > 1 && totalChars > 14_000) {
    totalChars -= context.shift().content.length;
  }
  return context;
}

function updateComposer() {
  const length = promptInput.value.length;
  charCount.textContent = `${length.toLocaleString("pt-BR")} / 2.000`;
  sendButton.classList.toggle("is-ready", length > 0 && !isSending);
  sendButton.disabled = isSending || length === 0;
  promptInput.style.height = "auto";
  promptInput.style.height = `${Math.min(promptInput.scrollHeight, 180)}px`;
}

function showConversation() {
  welcome.classList.add("is-hidden");
  suggestions.classList.add("is-hidden");
  conversation.classList.remove("is-hidden");
  mainContent.classList.add("has-conversation");
}

function addMessage(role, text, isError = false) {
  const article = document.createElement("article");
  article.className = `message ${role}${isError ? " message-error" : ""}`;

  if (role === "assistant") {
    const mark = document.createElement("span");
    mark.className = "assistant-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "✳";
    article.append(mark);
  }

  const content = document.createElement("div");
  content.className = "message-content";
  content.textContent = text;
  article.append(content);
  conversation.append(article);
  article.scrollIntoView({ behavior: "smooth", block: "end" });
  return article;
}

function addTypingIndicator() {
  const indicator = document.createElement("div");
  indicator.className = "message assistant";
  indicator.setAttribute("aria-label", "O Copilot está pensando");
  indicator.innerHTML =
    '<span class="assistant-mark" aria-hidden="true">✳</span>' +
    '<span class="typing-indicator" aria-hidden="true"><span></span><span></span><span></span></span>';
  conversation.append(indicator);
  indicator.scrollIntoView({ behavior: "smooth", block: "end" });
  return indicator;
}

function resetChat() {
  if (isSending) return;
  messages = [];
  conversation.replaceChildren();
  conversation.classList.add("is-hidden");
  welcome.classList.remove("is-hidden");
  suggestions.classList.remove("is-hidden");
  mainContent.classList.remove("has-conversation");
  promptInput.value = "";
  updateComposer();
  promptInput.focus();
}

async function sendMessage(text) {
  if (isSending) return;

  const previousMessages = [...messages];
  isSending = true;
  showConversation();
  messages.push({ role: "user", content: text });
  messages = messages.slice(-maxMessages);
  const requestMessages = getRequestMessages();
  addMessage("user", text);
  promptInput.value = "";
  updateComposer();
  const typing = addTypingIndicator();
  announcer.textContent = "Aguardando resposta do Copilot.";

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: requestMessages }),
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Não foi possível enviar sua pergunta.");
    }

    typing.remove();
    messages.push({ role: "assistant", content: data.answer });
    messages = messages.slice(-maxMessages);
    addMessage("assistant", data.answer);
    announcer.textContent = "Resposta recebida.";
  } catch (error) {
    typing.remove();
    messages = previousMessages;
    addMessage(
      "assistant",
      error instanceof Error ? error.message : "Ocorreu um erro inesperado.",
      true,
    );
    announcer.textContent = "Não foi possível obter uma resposta.";
  } finally {
    isSending = false;
    updateComposer();
    promptInput.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = promptInput.value.trim();
  if (text) void sendMessage(text);
});

promptInput.addEventListener("input", updateComposer);
promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

document.querySelectorAll(".suggestion").forEach((button) => {
  button.addEventListener("click", () => void sendMessage(button.dataset.prompt));
});

document.querySelector("#new-chat-top").addEventListener("click", resetChat);
document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  resetChat();
});

updateComposer();
