/**
 * СинтексПруф — провайдер Gemini (Google AI Studio).
 * POST https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent
 * Ключ — GEMINI_API_KEY или разовый ключ из формы; передаётся заголовком x-goog-api-key.
 */
import type { DirectAIConfig } from "@/lib/ai/direct-config";
import {
  buildUserPrompt,
  normalizeAIResponse,
  parseJsonBlock,
  postJson,
  ProviderError,
  SYSTEM_PROMPT,
  type AIReview,
  type ProviderRequest,
} from "./common";

const MODEL_NAME = /^[A-Za-z0-9.\-_]{1,80}$/;

export function getGeminiModelName(config?: DirectAIConfig): string {
  const m = config?.model?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  return MODEL_NAME.test(m) ? m : "gemini-2.5-flash";
}

const apiKey = (c?: DirectAIConfig) => c?.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || undefined;

export function isGeminiConfigured(config?: DirectAIConfig): boolean {
  return Boolean(apiKey(config));
}

export async function requestGeminiReview(req: ProviderRequest): Promise<AIReview> {
  const key = apiKey(req.aiConfig);
  if (!key) throw new ProviderError("gemini", "ключ не задан");
  const model = getGeminiModelName(req.aiConfig);

  const json = (await postJson(
    "gemini",
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      timeoutMs: req.timeoutMs,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: buildUserPrompt(req) }] }],
        generationConfig: { temperature: 0.25, topP: 0.9, maxOutputTokens: 8192, responseMimeType: "application/json" },
      }),
    },
  )) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };

  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text.trim()) throw new ProviderError("gemini", "пустой ответ (возможно, сработал фильтр безопасности)");
  return normalizeAIResponse(parseJsonBlock(text), req.files, "gemini");
}
