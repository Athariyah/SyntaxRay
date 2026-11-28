"use client";

/**
 * «Мои нейросети»: список подключений и действия над ними.
 *
 * Вошедший пользователь хранит подключения в профиле (ключ шифруется на сервере,
 * доступен с любого устройства). Без входа — в localStorage этого браузера:
 * ключ уходит на сервер только в момент проверки и нигде не сохраняется.
 */
import { useCallback, useEffect, useState } from "react";
import {
  draftToConfig,
  keyHint,
  loadLocalConnections,
  localConnectionId,
  saveLocalConnections,
  type ClientConnection,
  type ConnectionDraft,
  type VerifyResult,
} from "@/lib/ai-connections-client";

type Mode = "loading" | "account" | "browser";

type ServerConnection = Omit<ClientConnection, "storage" | "apiKey">;

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Ошибка сервера (${res.status})`);
  return data;
}

const fromServer = (c: ServerConnection): ClientConnection => ({ ...c, storage: "account" });

interface LoadedState {
  mode: Exclude<Mode, "loading">;
  connections: ClientConnection[];
  localPending: ClientConnection[];
  loadError: string | null;
}

/** Где хранить подключения и что там уже есть. Без побочных эффектов на состояние React. */
async function loadState(): Promise<LoadedState> {
  const local = loadLocalConnections();
  let loggedIn = false;
  try {
    const session = (await (await fetch("/api/auth/session", { cache: "no-store" })).json()) as { user?: unknown };
    loggedIn = Boolean(session.user);
  } catch {
    loggedIn = false;
  }
  if (!loggedIn) return { mode: "browser", connections: local, localPending: [], loadError: null };
  try {
    const data = await readJson<{ connections: ServerConnection[] }>(await fetch("/api/ai/connections", { cache: "no-store" }));
    return { mode: "account", connections: data.connections.map(fromServer), localPending: local, loadError: null };
  } catch (error) {
    // Профиль недоступен — работаем с браузером, чтобы проверка не блокировалась.
    return {
      mode: "browser",
      connections: local,
      localPending: [],
      loadError: error instanceof Error ? error.message : "Не удалось загрузить подключения",
    };
  }
}

export function useAIConnections() {
  const [mode, setMode] = useState<Mode>("loading");
  const [connections, setConnections] = useState<ClientConnection[]>([]);
  /** Подключения из браузера, которые можно перенести в профиль после входа. */
  const [localPending, setLocalPending] = useState<ClientConnection[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const apply = useCallback((s: LoadedState) => {
    setMode(s.mode);
    setConnections(s.connections);
    setLocalPending(s.localPending);
    setLoadError(s.loadError);
  }, []);

  const reload = useCallback(() => loadState().then(apply), [apply]);

  useEffect(() => {
    let alive = true;
    loadState().then((s) => {
      if (alive) apply(s);
    });
    return () => {
      alive = false;
    };
  }, [apply]);

  const updateLocal = useCallback((next: ClientConnection[]) => {
    saveLocalConnections(next);
    setConnections(next);
  }, []);

  const create = useCallback(
    async (draft: ConnectionDraft): Promise<ClientConnection> => {
      if (mode === "account") {
        const data = await readJson<{ connection: ServerConnection }>(
          await fetch("/api/ai/connections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: draft.name, ...draftToConfig(draft) }),
          }),
        );
        const created = fromServer(data.connection);
        setConnections((list) => [...list, created]);
        return created;
      }
      const config = draftToConfig(draft);
      const created: ClientConnection = {
        id: localConnectionId(),
        name: draft.name.trim() || "Без названия",
        provider: draft.provider,
        model: config.model,
        folderId: config.folderId || null,
        baseUrl: config.baseUrl || null,
        keyHint: keyHint(config.apiKey),
        apiKey: config.apiKey || undefined,
        lastCheck: null,
        storage: "browser",
      };
      updateLocal([...loadLocalConnections(), created]);
      return created;
    },
    [mode, updateLocal],
  );

  const update = useCallback(
    async (id: string, draft: ConnectionDraft): Promise<ClientConnection> => {
      const current = connections.find((c) => c.id === id);
      if (!current) throw new Error("Подключение не найдено");
      if (current.storage === "account") {
        const data = await readJson<{ connection: ServerConnection }>(
          await fetch(`/api/ai/connections/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: draft.name, ...draftToConfig(draft) }),
          }),
        );
        const next = fromServer(data.connection);
        setConnections((list) => list.map((c) => (c.id === id ? next : c)));
        return next;
      }
      const config = draftToConfig(draft);
      const apiKey = config.apiKey || (draft.provider === current.provider ? current.apiKey : undefined);
      const next: ClientConnection = {
        ...current,
        name: draft.name.trim() || current.name,
        provider: draft.provider,
        model: config.model,
        folderId: config.folderId || null,
        baseUrl: config.baseUrl || null,
        apiKey,
        keyHint: keyHint(apiKey ?? ""),
        lastCheck: null,
      };
      updateLocal(loadLocalConnections().map((c) => (c.id === id ? next : c)));
      return next;
    },
    [connections, updateLocal],
  );

  const remove = useCallback(
    async (id: string) => {
      const current = connections.find((c) => c.id === id);
      if (current?.storage === "account") {
        const res = await fetch(`/api/ai/connections/${id}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) await readJson(res);
        setConnections((list) => list.filter((c) => c.id !== id));
        return;
      }
      updateLocal(loadLocalConnections().filter((c) => c.id !== id));
    },
    [connections, updateLocal],
  );

  /** Проверка ключа. id — сохранённое подключение; draft — несохранённые правки поверх него. */
  const test = useCallback(
    async (id: string | null, draft: ConnectionDraft | null): Promise<VerifyResult> => {
      const saved = id ? connections.find((c) => c.id === id) : undefined;
      let body: Record<string, unknown>;
      if (saved?.storage === "account") {
        body = { connectionId: saved.id, ...(draft ? { config: draftToConfig(draft) } : {}) };
      } else {
        const base = draft ?? (saved ? { ...draftFromSaved(saved) } : null);
        if (!base) throw new Error("Нечего проверять");
        const config = draftToConfig(base);
        if (!config.apiKey && saved?.apiKey && base.provider === saved.provider) config.apiKey = saved.apiKey;
        body = { config };
      }
      const result = await readJson<VerifyResult>(
        await fetch("/api/ai/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      );
      // Запоминаем итог проверки сохранённого подключения без правок.
      if (saved && !draft) {
        const lastCheck = { ok: result.ok, message: result.message, at: new Date().toISOString() };
        if (saved.storage === "browser") {
          updateLocal(loadLocalConnections().map((c) => (c.id === saved.id ? { ...c, lastCheck } : c)));
        } else {
          setConnections((list) => list.map((c) => (c.id === saved.id ? { ...c, lastCheck } : c)));
        }
      }
      return result;
    },
    [connections, updateLocal],
  );

  /** Перенести подключения из браузера в профиль и убрать ключи из localStorage. */
  const importLocal = useCallback(async () => {
    const moved: ClientConnection[] = [];
    for (const c of localPending) {
      const data = await readJson<{ connection: ServerConnection }>(
        await fetch("/api/ai/connections", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...draftToConfig(draftFromSaved(c)), name: c.name }),
        }),
      );
      moved.push(fromServer(data.connection));
    }
    saveLocalConnections([]);
    setLocalPending([]);
    setConnections((list) => [...list, ...moved]);
  }, [localPending]);

  const forgetLocal = useCallback(() => {
    saveLocalConnections([]);
    setLocalPending([]);
  }, []);

  /** Поля тела POST /api/submissions для выбранного подключения. */
  const submissionFields = useCallback(
    (id: string): Record<string, unknown> | null => {
      const c = connections.find((x) => x.id === id);
      if (!c) return null;
      if (c.storage === "account") return { aiConnectionId: c.id };
      return { aiConfig: draftToConfig(draftFromSaved(c)) };
    },
    [connections],
  );

  return { mode, connections, localPending, loadError, create, update, remove, test, importLocal, forgetLocal, submissionFields, reload };
}

function draftFromSaved(c: ClientConnection): ConnectionDraft {
  return {
    name: c.name,
    provider: c.provider,
    model: c.model,
    apiKey: c.apiKey ?? "",
    folderId: c.folderId ?? "",
    baseUrl: c.baseUrl ?? "",
  };
}
