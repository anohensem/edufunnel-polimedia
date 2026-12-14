module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const { message, session_id, history, context } = req.body || {};

  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ success: false, error: "Pesan tidak boleh kosong." });
  }

  if (message.trim().length > 1000) {
    return res.status(400).json({ success: false, error: "Pesan melebihi batas maksimal 1000 karakter." });
  }

  const webhookUrl = process.env.N8N_CHAT_WEBHOOK_URL || process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(503).json({
      success: false,
      error: "Konfigurasi webhook n8n (N8N_CHAT_WEBHOOK_URL / N8N_WEBHOOK_URL) belum diatur di server."
    });
  }

  const safeHistory = Array.isArray(history) ? history.slice(-8) : [];
  const payload = {
    action: "chat",
    message: message.trim(),
    session_id: session_id || `session-${Date.now()}`,
    history: safeHistory,
    context: context || { application: "EduFunnel Polimedia", current_page: "chatbot" }
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true"
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      return res.status(502).json({
        success: false,
        error: `Webhook n8n merespons dengan status ${response.status}.`
      });
    }

    const rawText = await response.text();
    let replyText = "";

    try {
      const parsed = JSON.parse(rawText);
      const item = Array.isArray(parsed) ? parsed[0] : parsed;
      replyText = item?.reply || item?.output || item?.analisis_ai || item?.text || "";
    } catch {
      replyText = rawText.trim();
    }

    if (!replyText) {
      return res.status(502).json({
        success: false,
        error: "n8n terhubung tetapi tidak mengembalikan teks jawaban AI. Periksa node Respond to Webhook."
      });
    }

    return res.status(200).json({
      success: true,
      reply: replyText,
      session_id: payload.session_id
    });
  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err.name === "AbortError";
    return res.status(isTimeout ? 504 : 502).json({
      success: false,
      error: isTimeout
        ? "Waktu tunggu habis (timeout). AI Agent n8n membutuhkan waktu terlalu lama untuk merespons."
        : "Gagal menghubungi server n8n. Pastikan ngrok dan workflow n8n sedang aktif."
    });
  }
};