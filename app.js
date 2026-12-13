const $ = (id) => document.getElementById(id);
const input = $("promptInput"), messagesEl = $("messages"), welcome = $("welcome");
let conversations = JSON.parse(localStorage.getItem("aysu_conversations") || "[]");
let current = null, selectedImage = null;

function save() {
  if (!current) return;
  const idx = conversations.findIndex(c => c.id === current.id);
  if (idx >= 0) conversations[idx] = current; else conversations.unshift(current);
  conversations = conversations.slice(0, 30);
  localStorage.setItem("aysu_conversations", JSON.stringify(conversations));
  renderHistory();
}
function renderHistory() {
  const list = $("historyList");
  list.innerHTML = "";
  if (!conversations.length) { list.innerHTML = '<div class="empty-history">Henüz sohbet yok</div>'; return; }
  conversations.slice(0, 12).forEach(c => {
    const b = document.createElement("button");
    b.className = "history-item"; b.textContent = c.title || "Yeni sohbet";
    b.onclick = () => openConversation(c.id);
    list.appendChild(b);
  });
}
function showChat() { welcome.style.display = "none"; messagesEl.style.display = "flex"; }
function showWelcome() { welcome.style.display = "block"; messagesEl.style.display = "none"; messagesEl.innerHTML = ""; }
function addMessage(role, text, typing = false) {
  showChat();
  const row = document.createElement("div"); row.className = `message ${role}`;
  const avatar = document.createElement("div"); avatar.className = "message-avatar"; avatar.textContent = role === "user" ? "S" : "A";
  const bubble = document.createElement("div"); bubble.className = "bubble";
  if (typing) { bubble.innerHTML = '<div class="typing"><i></i><i></i><i></i></div>'; row.id = "typingRow"; }
  else bubble.textContent = text;
  row.append(avatar, bubble); messagesEl.appendChild(row);
  $("chatArea").scrollTop = $("chatArea").scrollHeight;
  return row;
}
function toast(text) {
  const t = $("toast"); t.textContent = text; t.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove("show"), 3000);
}
function createConversationId() {
  // crypto.randomUUID() is unavailable on some phones when the site is opened
  // over plain HTTP (for example, via a local network IP address).
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }
  return "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

function newChat() {
  current = { id: createConversationId(), title: "Yeni sohbet", messages: [] };
  showWelcome(); input.value = ""; selectedImage = null; $("filePreview").hidden = true;
  input.focus();
}
function openConversation(id) {
  current = conversations.find(c => c.id === id);
  if (!current) return;
  messagesEl.innerHTML = ""; showChat();
  current.messages.forEach(m => addMessage(m.role, m.content));
  if (window.innerWidth <= 760) $("sidebar").classList.remove("open");
}
async function sendMessage(text = input.value.trim()) {
  if (!text && !selectedImage) return;
  if (!current) newChat();
  const userText = text || "Bir görsel paylaştım.";
  current.messages.push({ role: "user", content: userText });
  if (current.messages.length === 1) current.title = userText.slice(0, 34);
  addMessage("user", userText + (selectedImage ? "  [Görsel eklendi]" : ""));
  input.value = ""; input.style.height = "auto";
  selectedImage = null; $("filePreview").hidden = true;
  $("sendBtn").disabled = true;
  const typing = addMessage("assistant", "", true);
  try {
    const response = await fetch("/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: current.messages.map(m => ({ role: m.role, content: m.content })) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Bir hata oluştu.");
    typing.remove();
    current.messages.push({ role: "assistant", content: data.reply });
    addMessage("assistant", data.reply); save();
  } catch (err) {
    typing.remove();
    const msg = err.message || "Bağlantı kurulamadı.";
    addMessage("assistant", msg);
    toast(msg);
  } finally { $("sendBtn").disabled = false; input.focus(); }
}
$("sendBtn").addEventListener("click", () => sendMessage());
input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 120) + "px"; });
$("newChat").onclick = newChat;
$("menuBtn").onclick = () => $("sidebar").classList.toggle("open");
$("historyJump").onclick = () => $("sidebar").classList.add("open");
$("aboutBtn").onclick = () => $("modal").hidden = false;
$("closeModal").onclick = () => $("modal").hidden = true;
$("modal").addEventListener("click", e => { if (e.target === $("modal")) $("modal").hidden = true; });
$("themeInfo").onclick = () => toast("Koyu fütüristik tema etkin.");
document.querySelectorAll(".suggestion").forEach(b => b.onclick = () => { input.value = b.dataset.prompt; sendMessage(); });
$("attachBtn").onclick = () => $("fileInput").click();
$("fileInput").onchange = e => {
  const file = e.target.files[0]; if (!file) return;
  if (!file.type.startsWith("image/")) return toast("Lütfen bir görsel seç.");
  selectedImage = file;
  const url = URL.createObjectURL(file);
  $("filePreview").hidden = false;
  $("filePreview").innerHTML = "";
  const img = document.createElement("img"); img.src = url;
  const label = document.createElement("span"); label.textContent = file.name + " (önizleme)";
  $("filePreview").append(img, label);
  toast("Görsel eklendi. Görsel analizi henüz etkin değil.");
};
$("micBtn").onclick = () => {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return toast("Bu tarayıcı sesle yazmayı desteklemiyor.");
  const rec = new Speech(); rec.lang = "tr-TR"; rec.interimResults = false;
  rec.onresult = e => { input.value = (input.value + " " + e.results[0][0].transcript).trim(); input.focus(); };
  rec.onerror = () => toast("Mikrofon kullanılamadı. İzinleri kontrol et.");
  rec.start(); toast("Dinliyorum...");
};
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
renderHistory();