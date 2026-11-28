/**
 * Сериализуемые структуры, которые сервер отдаёт интерфейсу ревью.
 * Живут в lib, а не в компонентах: их используют и API-роуты,
 * и клиентский кэш сессии, и страницы.
 */
import type { ReviewReport, Severity } from "@/lib/types";

export interface WorkspaceFile {
  id: number;
  path: string;
  language: string;
  content: string;
  lineCount: number;
}

export interface WorkspaceFinding {
  id: number;
  filePath: string;
  line: number;
  endLine: number | null;
  severity: Severity;
  category: string;
  title: string;
  message: string;
  suggestion: string | null;
  origin: string;
}

/** Снапшот ревью — всё, что нужно странице /review для отрисовки. */
export interface ReviewContentData {
  publicId: string;
  title: string;
  author: string;
  cohort: string;
  language: string;
  status: string;
  score: number | null;
  readability: number | null;
  architecture: number | null;
  complexity: string | null;
  verdict: string | null;
  summary: string | null;
  engine: string;
  durationMs: number | null;
  createdAt: string;
  files: WorkspaceFile[];
  findings: WorkspaceFinding[];
  report: ReviewReport | null;
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Критично",
  major: "Серьёзно",
  minor: "Незначительно",
  info: "Инфо",
};

export const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, major: 1, minor: 2, info: 3 };

export const CATEGORY_LABEL: Record<string, string> = {
  memory: "Память",
  pointers: "Указатели",
  complexity: "Сложность",
  architecture: "Архитектура",
  readability: "Читаемость",
  security: "Безопасность",
  style: "Стиль",
  correctness: "Корректность",
};

export function originLabel(origin: string): string {
  if (origin === "gigachat") return "GigaChat";
  if (origin === "yandexgpt") return "YandexGPT";
  if (origin === "gemini") return "Gemini";
  if (origin === "openai") return "Своя модель";
  if (origin === "sandbox") return "Песочница";
  return "Статанализ";
}
