/**
 * Импорт публичного GitHub-репозитория через REST API.
 * GITHUB_TOKEN (необязательно) поднимает лимит запросов с 60 до 5000 в час.
 */
import { detectLanguage, isAnalyzableFile } from "@/lib/languages";
import type { SourceFile } from "@/lib/types";

const MAX_FILE_BYTES = 120_000;
const TIMEOUT_MS = 12_000;
const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/** Ошибка импорта с HTTP-статусом для ответа клиенту. */
export class RepoError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "RepoError";
  }
}

interface GitTreeEntry {
  path: string;
  type: string;
  size?: number;
}

export function parseRepoUrl(url: string): { owner: string; repo: string; ref?: string } | null {
  const match = /(?:^|\/\/|\s)(?:www\.)?github\.com\/([^/\s#?]+)\/([^/\s#?]+)(?:\/tree\/([^\s#?]+))?/i.exec(url.trim());
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, "");
  if (!NAME.test(owner) || !NAME.test(repo) || owner.startsWith(".") || repo.startsWith(".")) return null;
  const ref = match[3]?.replace(/\/+$/, "");
  return { owner, repo, ref: ref || undefined };
}

function apiHeaders(): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function gh(url: string): Promise<Response> {
  try {
    return await fetch(url, { headers: apiHeaders(), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new RepoError("GitHub не ответил вовремя. Повторите попытку позже.", 504);
  }
}

function explain(status: number, what: string): RepoError {
  if (status === 404) return new RepoError(`${what}: репозиторий не найден или он приватный.`, 404);
  if (status === 403 || status === 429) return new RepoError("Превышен лимит запросов к GitHub. Повторите через час или задайте GITHUB_TOKEN.", 429);
  return new RepoError(`${what}: GitHub ответил ${status}.`, 502);
}

/** Сначала исходники, потом тесты и примеры; ближе к корню — раньше. */
function priority(path: string): number {
  const lower = path.toLowerCase();
  let p = path.split("/").length;
  if (/(^|\/)(tests?|spec|__tests__|examples?|samples?|docs?|benchmarks?|third_party|external|deps)\//.test(lower)) p += 10;
  if (/(_test|\.test|\.spec|_spec)\.[a-z]+$/.test(lower)) p += 8;
  if (/(^|\/)(src|lib|app|source)\//.test(lower)) p -= 1;
  return p;
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export async function fetchRepoFiles(
  url: string,
  limits: { maxFiles: number; maxTotalChars: number },
): Promise<SourceFile[]> {
  const parsed = parseRepoUrl(url);
  if (!parsed) throw new RepoError("Нужна ссылка вида https://github.com/владелец/репозиторий");
  const { owner, repo } = parsed;
  const base = `https://api.github.com/repos/${owner}/${repo}`;

  let ref = parsed.ref;
  if (!ref) {
    const metaRes = await gh(base);
    if (!metaRes.ok) throw explain(metaRes.status, "Репозиторий недоступен");
    const meta = (await metaRes.json()) as { default_branch?: string };
    ref = meta.default_branch || "main";
  }

  const treeRes = await gh(`${base}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  if (!treeRes.ok) throw explain(treeRes.status, `Не удалось прочитать ветку «${ref}»`);
  const tree = (await treeRes.json()) as { tree?: GitTreeEntry[]; truncated?: boolean };

  const candidates = (tree.tree ?? [])
    .filter((e) => e.type === "blob" && isAnalyzableFile(e.path) && (e.size ?? 0) > 0 && (e.size ?? 0) <= MAX_FILE_BYTES)
    .sort((a, b) => priority(a.path) - priority(b.path) || a.path.localeCompare(b.path));

  if (candidates.length === 0) throw new RepoError("В репозитории не найдено файлов с кодом поддерживаемых языков.");

  // Набираем файлы в пределах лимита объёма, не скачивая лишнего.
  const picked: GitTreeEntry[] = [];
  let budget = limits.maxTotalChars;
  for (const entry of candidates) {
    if (picked.length >= limits.maxFiles) break;
    const size = entry.size ?? 0;
    if (size > budget) continue;
    picked.push(entry);
    budget -= size;
  }

  const files = await Promise.all(
    picked.map(async (entry): Promise<SourceFile | null> => {
      try {
        const raw = await fetch(
          `https://raw.githubusercontent.com/${owner}/${repo}/${encodePath(ref)}/${encodePath(entry.path)}`,
          { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) },
        );
        if (!raw.ok) return null;
        const content = (await raw.text()).slice(0, MAX_FILE_BYTES);
        // Бинарные файлы с «кодовым» расширением пропускаем.
        if (!content.trim() || content.includes("\u0000")) return null;
        return { path: entry.path, language: detectLanguage(entry.path), content };
      } catch {
        return null;
      }
    }),
  );

  const result = files.filter((f): f is SourceFile => f !== null);
  if (result.length === 0) throw new RepoError("Не удалось скачать файлы репозитория. Повторите попытку позже.", 502);
  return result;
}
