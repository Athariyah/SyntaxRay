import type { Metadata } from "next";
import { ConnectionsManager } from "@/components/ai/connections-manager";

export const metadata: Metadata = { title: "Мои нейросети", robots: { index: false } };

export default function AISettingsPage() {
  return (
    <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-12 px-5 pb-8 pt-10 sm:px-8 sm:pt-14 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <div>
        <h1 className="font-display text-[clamp(2rem,4.2vw,3.25rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-ink">
          Мои нейросети
        </h1>
        <p className="mt-5 max-w-md text-lg leading-relaxed text-graphite">
          Подключите свои ключи и модели — и проверяйте код той нейросетью, которой доверяете, с вашими лимитами.
        </p>
        <dl className="mt-10 max-w-md space-y-5 text-sm">
          <div>
            <dt className="font-medium text-ink">Что можно подключить</dt>
            <dd className="mt-1 leading-relaxed text-graphite">
              GigaChat, YandexGPT, Gemini и любой сервис с OpenAI-совместимым API: OpenAI, DeepSeek, OpenRouter, Mistral,
              собственный сервер vLLM или Ollama.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Куда уходит ключ</dt>
            <dd className="mt-1 leading-relaxed text-graphite">
              Только выбранному сервису и только во время проверки. В отчёт, ведомость и журналы он не попадает.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-ink">Что отправляется нейросети</dt>
            <dd className="mt-1 leading-relaxed text-graphite">
              Код работы с номерами строк и результаты статического анализа. Если код нельзя передавать наружу, выбирайте
              «Без нейросети» или локальную модель.
            </dd>
          </div>
        </dl>
      </div>
      <ConnectionsManager />
    </div>
  );
}
