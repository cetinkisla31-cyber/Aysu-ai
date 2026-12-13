require("dotenv").config();

const express = require("express");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Gemini anahtarı yalnızca sunucuda tutulur; tarayıcıya gönderilmez.
const GEMINI_API_KEY = (
  process.env.GEMINI_API_KEY ||
  process.env.GOOGLE_API_KEY ||
  ""
).trim();

const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;

app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    apiKeyConfigured: Boolean(GEMINI_API_KEY),
    model: GEMINI_MODEL
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const messages = req.body?.messages;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Mesaj geçmişi gerekli." });
    }

    if (!GEMINI_API_KEY) {
      return res.status(503).json({
        error: "Gemini API anahtarı ayarlanmamış. .env dosyasına GEMINI_API_KEY ekleyin."
      });
    }

    // Gemini, assistant rolü yerine model rolünü kullanır.
    const contents = messages
      .filter((m) =>
        m &&
        ["user", "assistant", "model"].includes(m.role) &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
      )
      .slice(-20)
      .map((m) => ({
        role: m.role === "assistant" || m.role === "model" ? "model" : "user",
        parts: [{ text: m.content.trim() }]
      }));

    if (!contents.length) {
      return res.status(400).json({ error: "Gönderilecek geçerli mesaj bulunamadı." });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    let upstream;
    try {
      upstream = await fetch(GEMINI_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: "Sen AYSU AI adlı Türkçe konuşabilen, yardımsever, açık ve güvenilir bir yapay zekâ asistanısın. Kullanıcıya doğal Türkçe yanıt ver."
            }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048
          }
        }),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const data = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      const upstreamMessage =
        data.error?.message || "Gemini servisine bağlanırken hata oluştu.";

      console.error("Gemini API error:", upstream.status, upstreamMessage);

      let message = upstreamMessage;
      if (upstream.status === 400) {
        message = `Gemini isteği geçersiz: ${upstreamMessage}`;
      } else if (upstream.status === 401 || upstream.status === 403) {
        message = "Gemini API anahtarı geçersiz veya bu model için yetkisiz. .env içindeki GEMINI_API_KEY değerini ve Google AI Studio API anahtarını kontrol edin.";
      } else if (upstream.status === 404) {
        message = `Gemini modeli bulunamadı veya erişilemiyor (${GEMINI_MODEL}). .env içindeki GEMINI_MODEL değerini kontrol edin.`;
      } else if (upstream.status === 429) {
        message = "Gemini kullanım kotası veya istek limiti aşıldı. Google AI Studio kota bilgilerinizi kontrol edin.";
      } else if (upstream.status >= 500) {
        message = "Gemini sunucusunda geçici bir sorun oluştu. Biraz sonra tekrar deneyin.";
      }

      const status = upstream.status === 401 || upstream.status === 403 ? 502 :
                     upstream.status === 429 ? 503 :
                     upstream.status >= 500 ? 502 :
                     upstream.status === 404 ? 502 : 400;

      return res.status(status).json({ error: message });
    }

    const reply = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      const reason = data.promptFeedback?.blockReason;
      return res.status(502).json({
        error: reason
          ? `Gemini güvenlik filtresi yanıtı engelledi: ${reason}`
          : "Gemini boş yanıt döndürdü."
      });
    }

    return res.json({ reply });
  } catch (err) {
    console.error("Chat route error:", err.name, err.message);

    if (err.name === "AbortError") {
      return res.status(504).json({
        error: "Gemini yanıtı zaman aşımına uğradı. Lütfen tekrar deneyin."
      });
    }

    return res.status(500).json({
      error: "Sunucu/Gemini bağlantı hatası. Sunucu kayıtlarını kontrol edin."
    });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`AYSU AI hazır: port ${PORT}`);
  console.log(`Gemini API anahtarı: ${GEMINI_API_KEY ? "AYARLI" : "AYARLANMAMIŞ"}`);
  console.log(`Gemini modeli: ${GEMINI_MODEL}`);
});
