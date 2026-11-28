/**
 * Проверка адреса, который указал пользователь (OpenAI-совместимый API).
 *
 * Сервер не должен по чужой просьбе ходить во внутреннюю сеть: localhost,
 * 10.0.0.0/8, метаданные облака 169.254.169.254 и т. п. Поэтому требуем https,
 * резолвим имя и отклоняем частные адреса. Для локальной разработки с Ollama
 * это можно разрешить: AI_ALLOW_PRIVATE_ENDPOINTS=1 (по умолчанию — только вне production).
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function privateEndpointsAllowed(): boolean {
  const flag = process.env.AI_ALLOW_PRIVATE_ENDPOINTS?.trim().toLowerCase();
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  return process.env.NODE_ENV !== "production";
}

function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) return isPrivateV4(ip);
  const v6 = ip.toLowerCase();
  if (v6 === "::" || v6 === "::1") return true;
  // IPv4, упакованный в IPv6: ::ffff:127.0.0.1 или (после нормализации URL) ::ffff:7f00:1.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return isPrivateV4(mapped[1]);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v6);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  // NAT64 и прочие встраивания IPv4 считаем небезопасными.
  if (v6.startsWith("64:ff9b:") || v6.startsWith("::ffff:")) return true;
  return /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff");
}

/** Возвращает нормализованный адрес без завершающего слэша или бросает UnsafeUrlError. */
export async function assertSafeEndpoint(raw: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Адрес API указан с ошибкой. Пример: https://api.openai.com/v1");
  }
  if (url.username || url.password) throw new UnsafeUrlError("Логин и пароль в адресе API не допускаются — используйте поле ключа.");
  if (url.search || url.hash) throw new UnsafeUrlError("Адрес API указывается без параметров ?… и #….");

  const allowPrivate = privateEndpointsAllowed();
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) {
    throw new UnsafeUrlError("Адрес API должен начинаться с https://");
  }

  if (!allowPrivate) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    let addresses: string[];
    try {
      addresses = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
    } catch {
      throw new UnsafeUrlError(`Не удалось найти сервер ${url.hostname}. Проверьте адрес.`);
    }
    if (addresses.length === 0 || addresses.some(isPrivateIp)) {
      throw new UnsafeUrlError("Адрес ведёт во внутреннюю сеть — такие запросы с сервера запрещены.");
    }
  }
  return url.toString().replace(/\/+$/, "");
}
