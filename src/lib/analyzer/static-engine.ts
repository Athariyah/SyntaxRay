/**
 * СинтексПруф — встроенный статический анализатор (без компиляции и запуска кода).
 *
 * Конвейер для каждого файла:
 *  1. Лексер: отделяет код от комментариев и строковых литералов с учётом
 *     синтаксиса языка (//, /* *\/, #, --, docstring, шаблонные строки, char-литералы).
 *     Правила работают по «чистому» коду, поэтому `// gets()` или "http://" не дают ложных срабатываний.
 *  2. Правила: безопасность, память, корректность, стиль — с привязкой к строке.
 *  3. Структура: функции, вложенность, ветвления, дублирование, баланс скобок.
 *  4. Асимптотика: вложенные циклы, линейный поиск в цикле, экспоненциальная рекурсия.
 *
 * Модуль чистый (без Node API): тот же движок работает в живом демо в браузере.
 * Реальную компиляцию (gcc/cppcheck/ruff) выполняет Docker-песочница backend/,
 * если задан SANDBOX_API_URL — см. lib/analyzer/pipeline.ts.
 */
import type { AnalysisFinding, SandboxReport, SourceFile } from "@/lib/types";
import { languageFamily, languageLabel } from "@/lib/languages";
import { dedupeFindings } from "./findings";

export const STATIC_ENGINE = "sinteksproof-static/2.0";

/* ═══════════════════════════ Лексер ═══════════════════════════ */

interface LexLine {
  raw: string;
  /** Код без комментариев; содержимое строковых литералов заменено пробелами. */
  code: string;
  /** Код без комментариев, строки сохранены. */
  text: string;
  /** Текст комментариев на этой строке. */
  comment: string;
  /** Строка — комментарий или docstring без кода. */
  isComment: boolean;
}

interface Syntax {
  line: string[];
  block: Array<[string, string]>;
  quotes: string[];
  /** `'x'` — символьный литерал (C, Java, Rust…), а не строка. */
  charQuote: boolean;
  triple: boolean;
  /** Многострочные строки в обратных кавычках (JS/TS, Go). */
  backtick: boolean;
  /** `#` — комментарий только в начале строки или после пробела (shell `$#`). */
  hashBoundary: boolean;
  /** Обратный слэш экранирует символ внутри строки. */
  escapes: boolean;
}

const NONE: Syntax = {
  line: [],
  block: [],
  quotes: ['"', "'"],
  charQuote: false,
  triple: false,
  backtick: false,
  hashBoundary: false,
  escapes: true,
};

function syntaxFor(language: string): Syntax {
  switch (language) {
    case "c":
    case "cpp":
    case "java":
    case "csharp":
    case "rust":
      return { ...NONE, line: ["//"], block: [["/*", "*/"]], quotes: ['"'], charQuote: true };
    case "kotlin":
    case "scala":
    case "swift":
      return { ...NONE, line: ["//"], block: [["/*", "*/"]], quotes: ['"'], charQuote: true, triple: true };
    case "go":
      return { ...NONE, line: ["//"], block: [["/*", "*/"]], quotes: ['"'], charQuote: true, backtick: true };
    case "javascript":
    case "typescript":
      return { ...NONE, line: ["//"], block: [["/*", "*/"]], backtick: true };
    case "dart":
      return { ...NONE, line: ["//"], block: [["/*", "*/"]], triple: true };
    case "php":
      return { ...NONE, line: ["//", "#"], block: [["/*", "*/"]] };
    case "python":
      return { ...NONE, line: ["#"], triple: true };
    case "ruby":
      return { ...NONE, line: ["#"] };
    case "shell":
    case "perl":
    case "r":
      return { ...NONE, line: ["#"], hashBoundary: true };
    case "sql":
      return { ...NONE, line: ["--"], block: [["/*", "*/"]], escapes: false };
    case "lua":
      return { ...NONE, line: ["--"], block: [["--[[", "]]"]] };
    case "haskell":
      return { ...NONE, line: ["--"], block: [["{-", "-}"]], quotes: ['"'] };
    case "pascal":
      return { ...NONE, line: ["//"], block: [["{", "}"], ["(*", "*)"]], quotes: ["'"], escapes: false };
    case "matlab":
      return { ...NONE, line: ["%"], quotes: ['"'] };
    case "fortran":
      return { ...NONE, line: ["!"], escapes: false };
    default:
      return NONE;
  }
}

const CHAR_LITERAL = /^'(?:\\(?:x[0-9a-fA-F]{1,4}|u\{?[0-9a-fA-F]{1,6}\}?|[0-7]{1,3}|.)|[^\\'\n])'/;

type LexState =
  | { kind: "code" }
  | { kind: "block"; close: string }
  | { kind: "string"; quote: string; multiline: boolean; doc: boolean };

export function lex(content: string, language: string): LexLine[] {
  const syn = syntaxFor(language);
  const out: LexLine[] = [];
  let state: LexState = { kind: "code" };

  for (const raw of content.split("\n")) {
    let code = "";
    let text = "";
    let comment = "";
    let docLine = state.kind === "string" && state.doc;
    let i = 0;

    while (i < raw.length) {
      if (state.kind === "block") {
        const end = raw.indexOf(state.close, i);
        if (end < 0) {
          comment += raw.slice(i);
          i = raw.length;
        } else {
          comment += raw.slice(i, end);
          i = end + state.close.length;
          state = { kind: "code" };
        }
        continue;
      }

      if (state.kind === "string") {
        const q = state.quote;
        if (raw.startsWith(q, i)) {
          code += q;
          text += q;
          i += q.length;
          state = { kind: "code" };
          continue;
        }
        const ch = raw[i];
        if (syn.escapes && ch === "\\" && i + 1 < raw.length) {
          code += "  ";
          text += raw.slice(i, i + 2);
          i += 2;
          continue;
        }
        code += ch === "\t" ? "\t" : " ";
        text += ch;
        i += 1;
        continue;
      }

      // ── обычный код ──
      const block = syn.block.find(([open]) => raw.startsWith(open, i));
      if (block) {
        state = { kind: "block", close: block[1] };
        i += block[0].length;
        continue;
      }
      const lineMarker = syn.line.find((m) => raw.startsWith(m, i));
      if (lineMarker && !(lineMarker === "#" && syn.hashBoundary && i > 0 && !/[\s;]/.test(raw[i - 1]))) {
        comment += raw.slice(i + lineMarker.length);
        break;
      }
      if (syn.triple && (raw.startsWith('"""', i) || raw.startsWith("'''", i))) {
        const q = raw.slice(i, i + 3);
        // Строка, с которой начинается инструкция, — docstring/документация.
        const doc = language === "python" && code.trim() === "";
        state = { kind: "string", quote: q, multiline: true, doc };
        if (doc) docLine = true;
        code += q;
        text += q;
        i += 3;
        continue;
      }
      const ch = raw[i];
      if (syn.backtick && ch === "`") {
        state = { kind: "string", quote: "`", multiline: true, doc: false };
        code += ch;
        text += ch;
        i += 1;
        continue;
      }
      if (ch === "'" && syn.charQuote) {
        const m = CHAR_LITERAL.exec(raw.slice(i));
        if (m) {
          code += `'${" ".repeat(m[0].length - 2)}'`;
          text += m[0];
          i += m[0].length;
        } else {
          // Лайфтайм Rust ('a) или апостроф — не литерал.
          code += ch;
          text += ch;
          i += 1;
        }
        continue;
      }
      if (syn.quotes.includes(ch)) {
        state = { kind: "string", quote: ch, multiline: false, doc: false };
        code += ch;
        text += ch;
        i += 1;
        continue;
      }
      code += ch;
      text += ch;
      i += 1;
    }

    // Незакрытая обычная строка заканчивается вместе со строкой кода.
    if (state.kind === "string" && !state.multiline) state = { kind: "code" };

    const hasCode = code.trim().length > 0;
    const isDoc = docLine && !/[^\s"']/.test(code);
    out.push({
      raw,
      code,
      text,
      comment,
      isComment: (!hasCode || isDoc) && (comment.trim().length > 0 || isDoc),
    });
  }
  return out;
}

/* ═══════════════════════════ Функции ═══════════════════════════ */

interface FunctionSpan {
  name: string;
  startLine: number;
  endLine: number;
  lines: number;
  /** Вложенность управляющих блоков внутри тела (0 — плоское тело). */
  maxDepth: number;
  branches: number;
  /** Индексы строк тела (0-based) в массиве LexLine. */
  bodyFrom: number;
  bodyTo: number;
}

const DEFAULT_C_SIGNATURE =
  /^[A-Za-z_][\w:<>,\s*&\][]*\s+\**&?([A-Za-z_~][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?\{?\s*$/;

const C_LIKE_SIGNATURES: Record<string, RegExp[]> = {
  go: [/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*[[(]/],
  rust: [/^(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/],
  kotlin: [/^(?:(?:public|private|protected|internal|override|open|suspend|inline|private)\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/],
  swift: [/^(?:(?:public|private|fileprivate|internal|static|override|mutating|@\w+)\s+)*func\s+([A-Za-z_][A-Za-z0-9_]*)/],
  scala: [/^(?:(?:private|protected|override|final)\s+)*def\s+([A-Za-z_][A-Za-z0-9_]*)/],
  php: [/^(?:(?:public|private|protected|static|abstract|final)\s+)*function\s+&?([A-Za-z_][A-Za-z0-9_]*)\s*\(/],
  javascript: [
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/,
    /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/,
    /^(?:(?:static|async|get|set)\s+)*([A-Za-z_$][\w$]*)\s*\([^;]*\)\s*\{\s*$/,
  ],
  typescript: [
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[<(]/,
    /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|(?:<[^>]*>)?\([^)]*\)\s*(?::[^=]+)?=>)/,
    /^(?:(?:public|private|protected|static|async|readonly|override|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\([^;]*\)\s*(?::[^{]+)?\{\s*$/,
  ],
  java: [/^(?:(?:public|private|protected|static|final|abstract|synchronized|native|default)\s+)*(?:<[^>]+>\s*)?[\w<>[\],.?\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:throws\s+[\w.,\s]+)?\{?\s*$/],
  csharp: [/^(?:(?:public|private|protected|internal|static|virtual|override|async|sealed|abstract)\s+)*[\w<>[\],.?\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*\{?\s*$/],
  dart: [/^(?:static\s+)?(?:[\w<>[\],.?]+\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:async\s*)?\{?\s*$/],
};

const NOT_A_FUNCTION = /^(if|for|while|switch|return|else|catch|foreach|when|match|new|throw|do|sizeof|typedef|using|case|elif|try|with)\b/;

function countBranches(code: string): number {
  return (code.match(/\b(if|elif|for|while|case|catch|except|and|or)\b|&&|\|\||\?(?![.?:])/g) ?? []).length;
}

function indentOf(raw: string): number {
  return (raw.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
}

function indentUnit(lines: LexLine[]): number {
  let unit = 0;
  for (const l of lines) {
    if (!l.code.trim()) continue;
    const ind = indentOf(l.raw);
    if (ind > 0 && (unit === 0 || ind < unit)) unit = ind;
  }
  return unit >= 2 && unit <= 8 ? unit : 4;
}

function extractFunctions(file: SourceFile, lines: LexLine[]): FunctionSpan[] {
  const spans: FunctionSpan[] = [];

  if (file.language === "python") {
    const unit = indentUnit(lines);
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(lines[i].code);
      if (!m) continue;
      const fnIndent = indentOf(lines[i].raw);
      // Подпись может занимать несколько строк — тело начинается после строки с ':'.
      // Однострочная функция (`def f(): return 1`) тела ниже не имеет.
      let start = i;
      for (let k = i; k < Math.min(lines.length, i + 8); k += 1) {
        const c = lines[k].code;
        if (k > i && c.trim() && indentOf(lines[k].raw) <= fnIndent) break;
        if (/:\s*$/.test(c.trimEnd())) {
          start = k;
          break;
        }
      }
      let end = start;
      let maxDepth = 0;
      let branches = 0;
      for (let j = start + 1; j < lines.length; j += 1) {
        const l = lines[j];
        if (!l.code.trim()) continue;
        const ind = indentOf(l.raw);
        if (ind <= fnIndent) break;
        end = j;
        maxDepth = Math.max(maxDepth, Math.floor((ind - fnIndent) / unit) - 1);
        branches += countBranches(l.code);
      }
      spans.push({
        name: m[2],
        startLine: i + 1,
        endLine: end + 1,
        lines: end - i + 1,
        maxDepth,
        branches,
        bodyFrom: start + 1,
        bodyTo: end,
      });
    }
    return spans;
  }

  if (languageFamily(file.language) !== "c-like") return spans;
  const signatures = C_LIKE_SIGNATURES[file.language] ?? [DEFAULT_C_SIGNATURE];

  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].code.trim();
    if (!t || NOT_A_FUNCTION.test(t)) continue;
    let name: string | undefined;
    for (const re of signatures) {
      const m = re.exec(t);
      if (m?.[1] && !NOT_A_FUNCTION.test(m[1])) {
        name = m[1];
        break;
      }
    }
    if (!name) continue;

    let depth = 0;
    let max = 0;
    let started = false;
    let branches = 0;
    let j = i;
    for (; j < lines.length; j += 1) {
      const code = lines[j].code;
      if (j > i) branches += countBranches(code);
      for (const ch of code) {
        if (ch === "{") {
          depth += 1;
          started = true;
          max = Math.max(max, depth);
        } else if (ch === "}") depth -= 1;
      }
      if (started && depth <= 0) break;
      // Прототип или вызов без тела.
      if (!started && (j > i + 2 || /;\s*$/.test(code))) break;
    }
    if (!started || j >= lines.length) continue;
    spans.push({
      name,
      startLine: i + 1,
      endLine: j + 1,
      lines: j - i + 1,
      maxDepth: Math.max(0, max - 1),
      branches,
      bodyFrom: i + 1,
      bodyTo: j,
    });
    i = j;
  }
  return spans;
}

/* ═══════════════════════════ Циклы ═══════════════════════════ */

const C_LOOP = /(?:^|[^\w.$])(for|while|foreach)\s*\(|^\s*(?:for|loop)\b[^;]*\{\s*$|^\s*for\s+\w+(?:\s*,\s*\w+)?\s+in\b|\bdo\s*\{/;
const DO_WHILE_TAIL = /^\s*\}\s*while\s*\(.*\)\s*;\s*$/;
const ITERATOR_CALL = /\.(forEach|map|filter|reduce|flatMap|some|every|find|findIndex|includes|indexOf)\s*\(/;

interface LoopInfo {
  /** Число циклов, охватывающих строку (с учётом цикла на самой строке). */
  nesting: number[];
  /** Номер строки (1-based) самого внешнего цикла для каждой строки. */
  outer: number[];
}

function analyseLoops(file: SourceFile, lines: LexLine[]): LoopInfo {
  const nesting = new Array<number>(lines.length).fill(0);
  const outer = new Array<number>(lines.length).fill(0);

  if (file.language === "python") {
    const stack: Array<{ indent: number; line: number }> = [];
    lines.forEach((l, idx) => {
      if (!l.code.trim()) {
        nesting[idx] = stack.length;
        outer[idx] = stack[0]?.line ?? 0;
        return;
      }
      const ind = indentOf(l.raw);
      while (stack.length && stack[stack.length - 1].indent >= ind) stack.pop();
      const header = /^\s*(?:async\s+)?(for|while)\b.*:\s*$/.test(l.code);
      // Генераторы/включения: каждое `for` внутри скобок — ещё один уровень.
      const inline = (l.code.replace(/^\s*(?:async\s+)?for\b/, "").match(/\bfor\b/g) ?? []).length;
      nesting[idx] = stack.length + (header ? 1 : 0) + inline;
      outer[idx] = stack[0]?.line ?? (header || inline ? idx + 1 : 0);
      if (header) stack.push({ indent: ind, line: idx + 1 });
    });
    return { nesting, outer };
  }

  if (languageFamily(file.language) !== "c-like") return { nesting, outer };

  type Entry = { openDepth: number; line: number; braced: boolean };
  const stack: Entry[] = [];
  let depth = 0;
  const popFinishedSingles = () => {
    while (stack.length && !stack[stack.length - 1].braced) stack.pop();
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const code = lines[idx].code;
    const t = code.trim();
    if (!t) {
      nesting[idx] = stack.length;
      outer[idx] = stack[0]?.line ?? 0;
      continue;
    }
    // `} while (cond);` закрывает do-while, а не открывает новый цикл.
    const isLoop = !DO_WHILE_TAIL.test(code) && (C_LOOP.test(code) || ITERATOR_CALL.test(code));
    nesting[idx] = stack.length + (isLoop ? 1 : 0);
    outer[idx] = stack[0]?.line ?? (isLoop ? idx + 1 : 0);

    const opens = (code.match(/\{/g) ?? []).length;
    const closes = (code.match(/\}/g) ?? []).length;

    if (isLoop) {
      const nextCode = lines.slice(idx + 1).find((l) => l.code.trim())?.code.trim() ?? "";
      const braced = opens > closes || (opens === 0 && nextCode.startsWith("{"));
      // `for (...) x++;` или `while (cond);` — тело на той же строке.
      const inlineBody = !braced && /;\s*$/.test(code);
      if (!inlineBody && !(opens > 0 && opens === closes)) {
        stack.push({ openDepth: depth, line: idx + 1, braced });
      }
    } else if (stack.length && !stack[stack.length - 1].braced && t !== "{") {
      // Тело однострочного цикла: если оно открывает блок — цикл живёт до его конца.
      if (opens > closes) {
        stack[stack.length - 1].braced = true;
        stack[stack.length - 1].openDepth = depth;
      }
    }

    for (const ch of code) {
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth = Math.max(0, depth - 1);
        while (stack.length && stack[stack.length - 1].braced && depth <= stack[stack.length - 1].openDepth) {
          stack.pop();
          popFinishedSingles();
        }
      }
    }

    if (!isLoop && t !== "{" && opens <= closes) popFinishedSingles();
  }
  return { nesting, outer };
}

/* ═══════════════════════════ Правила ═══════════════════════════ */

interface Rule {
  id: string;
  languages: readonly string[];
  test: RegExp;
  /** По чему проверять: код без строк (по умолчанию), код со строками или комментарий. */
  target?: "code" | "text" | "comment";
  /** Строки-исключения (проверяется по code). */
  skip?: RegExp;
  /** Срабатывает только внутри цикла. */
  inLoop?: boolean;
  severity: AnalysisFinding["severity"];
  category: AnalysisFinding["category"];
  title: string;
  message: string;
  suggestion: string;
}

const C_CPP = ["c", "cpp"] as const;
const ALL_CODE = [
  "c", "cpp", "python", "java", "kotlin", "csharp", "go", "rust", "javascript", "typescript",
  "php", "swift", "scala", "dart", "ruby", "shell", "sql", "lua", "pascal", "r", "perl", "haskell", "matlab", "fortran",
] as const;
const MAGIC_LANGS = ["c", "cpp", "python", "java", "kotlin", "csharp", "go", "rust", "javascript", "typescript", "php", "swift", "scala", "dart", "ruby"] as const;

const RULES: Rule[] = [
  // ── C / C++ ──
  {
    id: "c-gets",
    languages: C_CPP,
    test: /(?<![\w.])gets\s*\(/,
    severity: "critical",
    category: "security",
    title: "gets() — переполнение буфера",
    message: "gets() не знает размер буфера и удалена из стандарта C11: любой ввод длиннее массива портит стек.",
    suggestion: "fgets(buf, sizeof buf, stdin) и затем обрезать '\\n': buf[strcspn(buf, \"\\n\")] = '\\0';",
  },
  {
    id: "c-unsafe-string",
    languages: C_CPP,
    test: /(?<![\w.])(strcpy|strcat|sprintf|vsprintf)\s*\(/,
    severity: "major",
    category: "security",
    title: "Запись строки без ограничения длины",
    message: "strcpy/strcat/sprintf пишут столько, сколько пришло, — классическая причина переполнения буфера.",
    suggestion: "snprintf(dst, sizeof dst, ...) или std::string / std::format в C++.",
  },
  {
    id: "c-scanf-s",
    languages: C_CPP,
    target: "text",
    test: /(?<![\w.])[fs]?scanf\s*\([^"]*"[^"]*%s/,
    severity: "major",
    category: "security",
    title: "scanf(\"%s\") без ширины поля",
    message: "Спецификатор %s без ширины читает неограниченное число символов в буфер фиксированного размера.",
    suggestion: "Укажите ширину на 1 меньше размера буфера: scanf(\"%15s\", name) для char name[16].",
  },
  {
    id: "c-fflush-stdin",
    languages: C_CPP,
    test: /\bfflush\s*\(\s*stdin\s*\)/,
    severity: "major",
    category: "correctness",
    title: "fflush(stdin) — неопределённое поведение",
    message: "Стандарт C определяет fflush только для потоков вывода. На Linux вызов ничего не делает, программа ведёт себя по-разному на разных системах.",
    suggestion: "Дочитайте остаток строки: int c; while ((c = getchar()) != '\\n' && c != EOF) {}",
  },
  {
    id: "c-void-main",
    languages: C_CPP,
    test: /^\s*void\s+main\s*\(/,
    severity: "minor",
    category: "correctness",
    title: "main() должна возвращать int",
    message: "void main не соответствует стандарту C/C++: код возврата программы не определён.",
    suggestion: "int main(void) { ... return 0; }",
  },
  {
    id: "c-system",
    languages: C_CPP,
    test: /(?<![\w.])system\s*\(/,
    severity: "minor",
    category: "security",
    title: "Вызов system()",
    message: "system() запускает командную оболочку: код зависит от ОС, а при подстановке ввода пользователя возможна инъекция команд.",
    suggestion: "Уберите system(\"pause\")/system(\"cls\"); для запуска процессов используйте exec*/posix_spawn.",
  },
  {
    id: "cpp-raw-new",
    languages: ["cpp"],
    test: /(?:^|[^\w.])new\s+[A-Za-z_]/,
    skip: /make_unique|make_shared|unique_ptr|shared_ptr|operator\s+new/,
    severity: "minor",
    category: "memory",
    title: "Ручное выделение памяти через new",
    message: "Голый new без владельца не освобождается при исключении между new и delete.",
    suggestion: "std::make_unique<T>() / std::make_shared<T>() или контейнер std::vector.",
  },
  {
    id: "cpp-delete-pair",
    languages: ["cpp"],
    test: /(?:^|[^\w.])delete\s+(?!\[)[A-Za-z_]/,
    severity: "info",
    category: "memory",
    title: "Проверьте парность new[] / delete[]",
    message: "Если объект выделен через new[], освобождать его нужно через delete[] — иначе неопределённое поведение.",
    suggestion: "Для массивов используйте std::vector — освобождение станет автоматическим.",
  },
  {
    id: "c-strlen-loop",
    languages: C_CPP,
    test: /\bfor\s*\([^;]*;[^;]*\bstrlen\s*\(|\bwhile\s*\([^)]*\bstrlen\s*\(/,
    severity: "major",
    category: "complexity",
    title: "strlen() в условии цикла — скрытая O(N²)",
    message: "strlen проходит всю строку на каждой итерации, и линейный цикл становится квадратичным.",
    suggestion: "Вычислите длину один раз до цикла: const size_t n = strlen(s);",
  },
  {
    id: "c-goto",
    languages: C_CPP,
    test: /\bgoto\s+\w+\s*;/,
    severity: "minor",
    category: "architecture",
    title: "Использование goto",
    message: "goto ломает структурность потока управления. Исключение — единая точка очистки ресурсов в C.",
    suggestion: "Вынесите участок в функцию с ранним return или используйте RAII в C++.",
  },
  {
    id: "cpp-using-namespace",
    languages: ["cpp"],
    test: /\busing\s+namespace\s+std\s*;/,
    severity: "info",
    category: "architecture",
    title: "using namespace std",
    message: "Импорт всего пространства имён засоряет область видимости и приводит к конфликтам имён, особенно в заголовках.",
    suggestion: "Пишите std::vector, std::cout или импортируйте точечно: using std::cout;",
  },
  // ── Python ──
  {
    id: "py-bare-except",
    languages: ["python"],
    test: /^\s*except\s*:/,
    severity: "major",
    category: "correctness",
    title: "except: без типа перехватывает всё",
    message: "Голый except глотает KeyboardInterrupt, SystemExit и любые ошибки программы — отладка становится невозможной.",
    suggestion: "Перехватывайте конкретный тип: except ValueError as exc:",
  },
  {
    id: "py-mutable-default",
    languages: ["python"],
    test: /\bdef\s+\w+\s*\([^)]*=\s*(\[\s*\]|\{\s*\}|set\(\)|list\(\)|dict\(\))/,
    severity: "major",
    category: "correctness",
    title: "Изменяемое значение по умолчанию",
    message: "Значение по умолчанию создаётся один раз при определении функции и общее для всех вызовов.",
    suggestion: "def f(items=None): и внутри: items = [] if items is None else items",
  },
  {
    id: "py-eval",
    languages: ["python"],
    test: /(?<![\w.])(eval|exec)\s*\(/,
    severity: "critical",
    category: "security",
    title: "eval/exec — выполнение произвольного кода",
    message: "eval/exec выполняют строку как код: при недоверенном вводе это прямая уязвимость.",
    suggestion: "Для чисел — int()/float(), для литералов — ast.literal_eval, для формул — свой разбор.",
  },
  {
    id: "py-open-without-with",
    languages: ["python"],
    test: /^\s*[\w.]+\s*=\s*open\s*\(/,
    severity: "minor",
    category: "memory",
    title: "Файл открыт без with",
    message: "Без контекстного менеджера файл не закрывается при исключении — утечка дескриптора.",
    suggestion: "with open(path, encoding=\"utf-8\") as f: ...",
  },
  {
    id: "py-concat-loop",
    languages: ["python"],
    inLoop: true,
    test: /^\s*\w+\s*\+=\s*(?:[rbfu]{0,2}["']|str\()/i,
    severity: "minor",
    category: "complexity",
    title: "Склейка строк += в цикле",
    message: "Строки неизменяемы: каждое += копирует накопленный текст, в цикле это O(N²).",
    suggestion: "Собирайте части в список и соедините один раз: \"\".join(parts)",
  },
  {
    id: "py-range-len",
    languages: ["python"],
    test: /\bfor\s+\w+\s+in\s+range\s*\(\s*len\s*\(/,
    severity: "info",
    category: "readability",
    title: "range(len(...)) вместо enumerate",
    message: "Идиоматичный Python перебирает элементы напрямую — короче и без ошибок индексации.",
    suggestion: "for i, value in enumerate(items): ...",
  },
  {
    id: "py-global",
    languages: ["python"],
    test: /^\s*global\s+\w+/,
    severity: "minor",
    category: "architecture",
    title: "Изменение глобальной переменной",
    message: "global связывает функции через скрытое общее состояние: их трудно тестировать и переиспользовать.",
    suggestion: "Передавайте значение параметром и возвращайте результат.",
  },
  {
    id: "py-star-import",
    languages: ["python"],
    test: /^\s*from\s+\S+\s+import\s+\*/,
    severity: "minor",
    category: "readability",
    title: "import *",
    message: "Импорт всего модуля скрывает, откуда взялось имя, и может незаметно перекрыть ваши функции.",
    suggestion: "Импортируйте нужные имена явно: from math import sqrt, pi",
  },
  // ── JVM / .NET ──
  {
    id: "jvm-exit",
    languages: ["java", "kotlin", "scala"],
    test: /\bSystem\.exit\s*\(|\bexitProcess\s*\(/,
    severity: "minor",
    category: "architecture",
    title: "System.exit() в логике программы",
    message: "Жёсткое завершение JVM обрывает finally-блоки вызывающих и делает код нетестируемым.",
    suggestion: "Бросьте исключение и обработайте его в точке входа.",
  },
  {
    id: "catch-too-broad",
    languages: ["java", "kotlin", "scala", "csharp"],
    test: /\bcatch\s*\(\s*(?:\w+\s*:\s*)?(Throwable|Exception|Error|Object)\b/,
    severity: "minor",
    category: "correctness",
    title: "Перехват слишком общего исключения",
    message: "catch (Exception) скрывает ошибки программирования вроде NullPointerException.",
    suggestion: "Ловите конкретные типы, остальные пробрасывайте.",
  },
  {
    id: "string-concat-loop",
    languages: ["java", "kotlin", "csharp"],
    inLoop: true,
    test: /^\s*\w+\s*\+=\s*"|^\s*(\w+)\s*=\s*\1\s*\+\s*"/,
    severity: "minor",
    category: "complexity",
    title: "Склейка строк в цикле",
    message: "Каждое += создаёт новую строку и копирует старую — в цикле это O(N²).",
    suggestion: "StringBuilder / String.join / buildString { }.",
  },
  {
    id: "empty-catch",
    languages: ["csharp", "java", "kotlin", "javascript", "typescript", "php", "dart", "swift", "scala"],
    test: /\bcatch\s*(\([^)]*\))?\s*\{\s*\}/,
    severity: "major",
    category: "correctness",
    title: "Пустой блок catch",
    message: "Проглоченное исключение оставляет программу в неизвестном состоянии и не оставляет следов в логах.",
    suggestion: "Как минимум залогируйте ошибку; лучше — обработайте или пробросьте.",
  },
  // ── Go / Rust ──
  {
    id: "go-ignored-error",
    languages: ["go"],
    test: /(?:^|[\s,(])_\s*(?:,\s*\w+\s*)?:?=\s*[\w.]+\(|,\s*_\s*:?=\s*[\w.]+\(/,
    severity: "major",
    category: "correctness",
    title: "Ошибка проигнорирована через _",
    message: "В Go ошибка — это значение. Замена err на _ скрывает сбои ввода-вывода и разбора.",
    suggestion: "if err != nil { return fmt.Errorf(\"контекст: %w\", err) }",
  },
  {
    id: "go-panic",
    languages: ["go"],
    test: /(?<![\w.])panic\s*\(/,
    severity: "minor",
    category: "correctness",
    title: "panic() в обычном потоке",
    message: "panic роняет всю программу; в библиотечном коде ошибку принято возвращать.",
    suggestion: "Верните error вызывающему коду.",
  },
  {
    id: "rust-unwrap",
    languages: ["rust"],
    test: /\.unwrap\(\)|\.expect\(/,
    severity: "minor",
    category: "correctness",
    title: "unwrap()/expect() без обработки ошибки",
    message: "При None/Err поток завершится panic. Допустимо в тестах и прототипах.",
    suggestion: "Оператор ?, match, if let или unwrap_or_else.",
  },
  {
    id: "rust-unsafe",
    languages: ["rust"],
    test: /\bunsafe\s*\{/,
    severity: "major",
    category: "security",
    title: "Блок unsafe",
    message: "Внутри unsafe компилятор не гарантирует безопасность памяти — нужен обоснованный инвариант.",
    suggestion: "Добавьте комментарий // SAFETY: … или найдите безопасную абстракцию.",
  },
  // ── JS / TS / PHP ──
  {
    id: "js-var",
    languages: ["javascript", "typescript"],
    test: /^\s*var\s+\w+/,
    severity: "info",
    category: "style",
    title: "Объявление через var",
    message: "var виден во всей функции и «всплывает», что приводит к трудноуловимым ошибкам.",
    suggestion: "const по умолчанию, let — если значение меняется.",
  },
  {
    id: "js-loose-equality",
    languages: ["javascript", "typescript", "php"],
    test: /[^=!<>]==[^=]|!=[^=]/,
    severity: "minor",
    category: "correctness",
    title: "Нестрогое сравнение ==",
    message: "== приводит типы неявно: '0' == false даёт true.",
    suggestion: "Используйте === и !==.",
  },
  {
    id: "js-eval",
    languages: ["javascript", "typescript", "php", "ruby", "perl"],
    test: /(?<![\w.])eval\s*\(|\bnew\s+Function\s*\(/,
    severity: "critical",
    category: "security",
    title: "eval — выполнение строки как кода",
    message: "eval выполняет произвольный код: вектор инъекции и запрет оптимизаций движка.",
    suggestion: "JSON.parse, таблица функций или явный разбор.",
  },
  {
    id: "ts-any",
    languages: ["typescript"],
    test: /:\s*any\b|<any>|\bas\s+any\b/,
    severity: "minor",
    category: "correctness",
    title: "Тип any отключает проверку типов",
    message: "any пропускает ошибки, которые поймал бы компилятор, в рантайм.",
    suggestion: "unknown с сужением типа или точный интерфейс.",
  },
  {
    id: "js-console-log",
    languages: ["javascript", "typescript"],
    test: /\bconsole\.log\s*\(/,
    severity: "info",
    category: "style",
    title: "Отладочный console.log",
    message: "Отладочный вывод в сдаваемом коде — признак незавершённой работы.",
    suggestion: "Удалите или замените настраиваемым логгером.",
  },
  {
    id: "php-sql-injection",
    languages: ["php"],
    target: "text",
    test: /["'][^"']*\b(SELECT|INSERT|UPDATE|DELETE)\b[^"']*\$\w+|\bmysql_query\s*\(/i,
    severity: "critical",
    category: "security",
    title: "Возможная SQL-инъекция",
    message: "Переменная подставляется прямо в текст SQL-запроса.",
    suggestion: "PDO и подготовленные выражения: $stmt = $pdo->prepare('... WHERE id = ?'); $stmt->execute([$id]);",
  },
  // ── Shell / SQL ──
  {
    id: "shell-unquoted-var",
    languages: ["shell"],
    target: "text",
    test: /\b(rm|cp|mv|cat|cd|ls)\s+(?:-\w+\s+)*[^"'\n]*\$\{?\w+\}?(\s|$)/,
    severity: "major",
    category: "correctness",
    title: "Переменная без кавычек в команде",
    message: "Пробелы и символы * в значении разобьют аргумент на части — например, rm удалит не те файлы.",
    suggestion: "Заключайте переменные в двойные кавычки: rm -- \"$file\"",
  },
  {
    id: "sql-select-star",
    languages: ["sql"],
    test: /\bSELECT\s+\*\s+FROM\b/i,
    severity: "info",
    category: "readability",
    title: "SELECT * вместо списка полей",
    message: "Выборка всех столбцов ломается при изменении схемы и тянет лишние данные.",
    suggestion: "Перечислите нужные столбцы явно.",
  },
  // ── Общие ──
  {
    id: "magic-number",
    languages: MAGIC_LANGS,
    test: /(?<![\w.$])\d{3,}(?![\w.])/,
    skip: /^\s*#\s*(define|include|if|elif|line|pragma)\b|\b(const|constexpr|final|enum|val|static\s+final|readonly)\b|^\s*(?:export\s+)?(?:let\s+|var\s+)?[A-Z][A-Z0-9_]*\s*(?::[^=]+)?=|\b(?:case|port)\b/,
    severity: "info",
    category: "readability",
    title: "Магическое число",
    message: "Число без имени не объясняет, откуда оно взялось; при изменении его придётся искать по всему коду.",
    suggestion: "Вынесите значение в именованную константу: #define MAX_N 1000 / const int kMaxN = 1000; / MAX_N = 1000",
  },
  {
    id: "todo",
    languages: ALL_CODE,
    target: "comment",
    test: /\b(TODO|FIXME|HACK|XXX)\b(?![-\w])/,
    severity: "info",
    category: "style",
    title: "Незакрытая пометка TODO/FIXME",
    message: "В сдаваемой работе не должно оставаться меток незавершённости.",
    suggestion: "Доделайте фрагмент или вынесите задачу в трекер.",
  },
];

const MAX_PER_RULE = 5;
const MAX_LINE_LENGTH = 120;
const MAX_FINDINGS = 120;

/* ═══════════════════════════ Память в C ═══════════════════════════ */

const ALLOC = /(?:^|[^\w.>])([A-Za-z_]\w*)\s*=\s*(?:\([^()]*\)\s*)?(malloc|calloc|realloc|strdup)\s*\(/;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function checkAllocations(lines: LexLine[], push: (f: Omit<AnalysisFinding, "filePath" | "origin">) => void) {
  const codeText = lines.map((l) => l.code).join("\n");
  lines.forEach((l, idx) => {
    const m = ALLOC.exec(l.code);
    if (!m) return;
    const v = escapeRe(m[1]);
    const fn = m[2];

    const window = [l.code, ...lines.slice(idx + 1).filter((x) => x.code.trim()).slice(0, 5).map((x) => x.code)].join("\n");
    const checked = new RegExp(
      `\\bif\\s*\\(\\s*!\\s*${v}\\b|\\b${v}\\s*[!=]=\\s*(NULL|nullptr|0)\\b|\\b(NULL|nullptr)\\s*[!=]=\\s*${v}\\b|\\bif\\s*\\(\\s*${v}\\s*\\)|\\bassert\\s*\\(\\s*${v}|\\bif\\s*\\(\\s*\\(\\s*${v}\\s*=`,
    ).test(window);
    if (!checked) {
      push({
        line: idx + 1,
        severity: "major",
        category: "memory",
        title: `Результат ${fn}() не проверяется на NULL`,
        message: `${fn} возвращает NULL, когда память закончилась. Обращение к ${m[1]} без проверки — неопределённое поведение.`,
        suggestion: `if (${m[1]} == NULL) { perror("${fn}"); return 1; }`,
      });
    }

    const freed = new RegExp(`\\bfree\\s*\\(\\s*(?:\\([^)]*\\)\\s*)?${v}\\s*\\)`).test(codeText);
    const escapes = new RegExp(`\\breturn\\s+${v}\\b|[\\w\\]]\\s*(?:->|\\.)\\s*\\w+\\s*=\\s*${v}\\b|=\\s*${v}\\s*;`).test(codeText);
    if (!freed && !escapes && fn !== "realloc") {
      push({
        line: idx + 1,
        severity: "major",
        category: "memory",
        title: `Память ${m[1]} не освобождается`,
        message: `В файле нет free(${m[1]}): блок из ${fn}() остаётся занятым до конца программы. В циклах и долгоживущих процессах это утечка.`,
        suggestion: `Освободите память, когда она больше не нужна: free(${m[1]}); ${m[1]} = NULL;`,
      });
    }
  });
}

/* ═══════════════════════════ Асимптотика ═══════════════════════════ */

const ORDER = ["O(1)", "O(log N)", "O(N)", "O(N log N)", "O(N^2)", "O(N^3)", "O(N^4+)", "O(2^N)"] as const;
type Estimate = (typeof ORDER)[number];
const nestedEstimate = (n: number): Estimate => (n === 2 ? "O(N^2)" : n === 3 ? "O(N^3)" : "O(N^4+)");

interface FileAnalysis {
  file: SourceFile;
  lines: LexLine[];
  loops: LoopInfo;
  functions: FunctionSpan[];
}

function estimateComplexity(analyses: FileAnalysis[]): SandboxReport["complexity"] {
  const hotspots: SandboxReport["complexity"]["hotspots"] = [];
  let worst = 0;
  const bump = (e: Estimate) => {
    worst = Math.max(worst, ORDER.indexOf(e));
  };

  for (const { file, lines, loops, functions } of analyses) {
    // Самая глубокая точка для каждого внешнего цикла.
    const deepest = new Map<number, { line: number; nesting: number }>();
    loops.nesting.forEach((n, idx) => {
      if (n >= 1) bump("O(N)");
      if (n < 2) return;
      const outerLine = loops.outer[idx];
      const prev = deepest.get(outerLine);
      if (!prev || n > prev.nesting) deepest.set(outerLine, { line: idx + 1, nesting: n });
    });
    for (const [outerLine, { line, nesting }] of deepest) {
      const estimate = nestedEstimate(nesting);
      bump(estimate);
      hotspots.push({
        file: file.path,
        line,
        estimate,
        reason: `Вложенность циклов: ${nesting}, внешний цикл — строка ${outerLine}. Если каждый проходит по входным данным, время растёт как ${estimate}.`,
      });
    }

    if (file.language === "python") {
      const text = lines.map((l) => l.code).join("\n");
      lines.forEach((l, idx) => {
        if (loops.nesting[idx] < 1) return;
        const m = /\bif\s+[\w.[\]]+\s+(?:not\s+)?in\s+([A-Za-z_]\w*)\s*:/.exec(l.code);
        if (!m) return;
        const isList = new RegExp(`\\b${m[1]}\\s*(?::\\s*list[^=]*)?=\\s*(\\[|list\\()`).test(text);
        if (!isList) return;
        bump("O(N^2)");
        hotspots.push({
          file: file.path,
          line: idx + 1,
          estimate: "O(N^2)",
          reason: `Проверка «in ${m[1]}» внутри цикла: поиск в списке линейный. Множество set() даёт O(1) на проверку.`,
        });
      });
    }

    if (/\bsort\s*\(|std::sort|\bsorted\s*\(|Arrays\.sort|Collections\.sort|\.sort\(/.test(lines.map((l) => l.code).join("\n"))) {
      bump("O(N log N)");
    }

    // Рекурсия с двумя и более самовызовами.
    for (const fn of functions) {
      const body = lines.slice(fn.bodyFrom, fn.bodyTo + 1).map((l) => l.code).join("\n");
      const calls = body.match(new RegExp(`(?<![\\w.$])${escapeRe(fn.name)}\\s*\\(`, "g")) ?? [];
      if (calls.length < 2) continue;
      // Мемоизация: декораторы прямо над функцией (@lru_cache) или кеш в теле.
      let decorators = "";
      for (let k = fn.startLine - 2; k >= 0 && /^\s*@/.test(lines[k].code); k -= 1) decorators += lines[k].code;
      const memoText = `${decorators}\n${lines.slice(fn.bodyFrom, fn.bodyTo + 1).map((l) => l.text).join("\n")}`;
      if (/\b(memo\w*|cache\w*|dp|lru_cache|functools\.cache)\b/i.test(memoText)) continue;
      // «Разделяй и властвуй» (сортировка слиянием, бинарные деревья): O(N log N), не экспонента.
      if (/\bmid\b|\bmiddle\b|\/\s*2\b|>>\s*1\b|\/\/\s*2\b|\bhalf\b|\[\s*:\s*\w+\s*\]|\[\s*\w+\s*:\s*\]|\b(left|right)\b/.test(body)) {
        bump("O(N log N)");
        continue;
      }
      bump("O(2^N)");
      hotspots.push({
        file: file.path,
        line: fn.startLine,
        estimate: "O(2^N)",
        reason: `${fn.name}() вызывает себя ${calls.length} раза без мемоизации: одни и те же подзадачи пересчитываются экспоненциально много раз.`,
      });
    }
  }

  hotspots.sort((a, b) => ORDER.indexOf(b.estimate as Estimate) - ORDER.indexOf(a.estimate as Estimate));
  return { estimate: ORDER[worst], hotspots: hotspots.slice(0, 12) };
}

/* ═══════════════════════════ Прогон ═══════════════════════════ */

const LANGUAGE_RULESETS: Record<string, string> = {
  "c/cpp": "C/C++: буферы, память, UB",
  python: "Python: исключения, ресурсы, идиомы",
  jvm: "Java/Kotlin/C#: исключения, строки",
  web: "JS/TS/PHP: типы, eval, инъекции",
  systems: "Go/Rust: ошибки, unsafe",
};

function rulesetsFor(files: SourceFile[]): string[] {
  const langs = new Set(files.map((f) => f.language));
  const out: string[] = [];
  if (langs.has("c") || langs.has("cpp")) out.push(LANGUAGE_RULESETS["c/cpp"]);
  if (langs.has("python")) out.push(LANGUAGE_RULESETS.python);
  if (["java", "kotlin", "csharp", "scala"].some((l) => langs.has(l))) out.push(LANGUAGE_RULESETS.jvm);
  if (["javascript", "typescript", "php"].some((l) => langs.has(l))) out.push(LANGUAGE_RULESETS.web);
  if (langs.has("go") || langs.has("rust")) out.push(LANGUAGE_RULESETS.systems);
  return out;
}

export function runStaticAnalysis(files: SourceFile[]): SandboxReport {
  const log: string[] = [
    `[engine] ${STATIC_ENGINE}: лексический разбор, правила и метрики. Код не компилируется и не запускается.`,
  ];
  const findings: AnalysisFinding[] = [];
  const ruleHits = new Map<string, number>();
  const analyses: FileAnalysis[] = [];
  const blockSeen = new Map<string, { file: string; line: number }>();

  let totalLines = 0;
  let commentLines = 0;
  let codeLines = 0;
  let duplicateBlocks = 0;

  for (const file of files) {
    const lines = lex(file.content, file.language);
    const loops = analyseLoops(file, lines);
    const functions = extractFunctions(file, lines);
    analyses.push({ file, lines, loops, functions });
    const add = (f: Omit<AnalysisFinding, "filePath" | "origin">) => findings.push({ ...f, filePath: file.path, origin: "heuristic" });

    totalLines += lines.length;
    let longLines = 0;
    let mixedIndentLine = 0;
    let mixedIndentCount = 0;

    lines.forEach((l, idx) => {
      const lineNo = idx + 1;
      const hasCode = l.code.trim().length > 0;
      if (l.isComment) commentLines += 1;
      else if (hasCode) codeLines += 1;

      if (l.raw.length > MAX_LINE_LENGTH && longLines < 3) {
        longLines += 1;
        add({
          line: lineNo,
          severity: "info",
          category: "readability",
          title: `Строка длиннее ${MAX_LINE_LENGTH} символов`,
          message: `Длина — ${l.raw.length} символов. Длинные строки плохо читаются на ревью и в диффах.`,
          suggestion: "Разбейте выражение или вынесите части в переменные с понятными именами.",
        });
      }
      const lead = l.raw.match(/^[ \t]*/)?.[0] ?? "";
      if (lead.includes("\t") && lead.includes(" ") && hasCode) {
        mixedIndentCount += 1;
        if (!mixedIndentLine) mixedIndentLine = lineNo;
      }

      for (const rule of RULES) {
        if (!rule.languages.includes(file.language)) continue;
        if (rule.inLoop && loops.nesting[idx] < 1) continue;
        const target = rule.target === "comment" ? l.comment : rule.target === "text" ? l.text : l.code;
        if (!target.trim() || !rule.test.test(target)) continue;
        if (rule.skip?.test(l.code)) continue;
        const hits = ruleHits.get(rule.id) ?? 0;
        if (hits >= MAX_PER_RULE) continue;
        ruleHits.set(rule.id, hits + 1);
        add({
          line: lineNo,
          severity: rule.severity,
          category: rule.category,
          title: rule.title,
          message: rule.message,
          suggestion: rule.suggestion,
        });
      }
    });

    if (mixedIndentLine) {
      add({
        line: mixedIndentLine,
        severity: "info",
        category: "style",
        title: "Отступы смешивают табы и пробелы",
        message: `Таких строк в файле — ${mixedIndentCount}. В разных редакторах выравнивание поедет, а в Python это может сменить смысл кода.`,
        suggestion: "Настройте редактор на единый стиль, например 4 пробела, и переформатируйте файл.",
      });
    }

    if (file.language === "c" || file.language === "cpp") checkAllocations(lines, add);

    // Дублирование: окно из 6 значимых строк кода (без комментариев).
    const significant = lines
      .map((l, i) => ({ key: l.code.trim().replace(/\s+/g, " "), i }))
      .filter((l) => l.key.length > 12);
    for (let i = 0; i + 5 < significant.length; i += 1) {
      const key = significant.slice(i, i + 6).map((l) => l.key).join("\n");
      const prev = blockSeen.get(key);
      if (!prev) {
        blockSeen.set(key, { file: file.path, line: significant[i].i + 1 });
        continue;
      }
      duplicateBlocks += 1;
      if (duplicateBlocks <= 3) {
        add({
          line: significant[i].i + 1,
          endLine: significant[i + 5].i + 1,
          severity: "major",
          category: "architecture",
          title: "Дублирование кода",
          message: `Шесть строк подряд повторяют фрагмент ${prev.file === file.path ? "" : `${prev.file}, `}строка ${prev.line}.`,
          suggestion: "Вынесите повторяющуюся логику в функцию с понятным именем и вызовите её в обоих местах.",
        });
      }
      i += 5; // не считаем один и тот же повтор шесть раз
    }

    // Баланс скобок — по коду без строк и комментариев.
    const label = languageLabel(file.language);
    if (languageFamily(file.language) === "c-like") {
      const code = lines.map((l) => l.code).join("\n");
      const open = (code.match(/\{/g) ?? []).length;
      const close = (code.match(/\}/g) ?? []).length;
      if (open !== close) {
        add({
          line: 1,
          severity: "critical",
          category: "correctness",
          title: "Фигурные скобки не сбалансированы",
          message: `Открывающих '{' — ${open}, закрывающих '}' — ${close}. Такой файл не скомпилируется.`,
          suggestion: "Найдите незакрытый блок; автоформатирование (clang-format, IDE) сразу покажет место.",
        });
        log.push(`[parse] ${file.path} (${label}, ${lines.length} стр.): скобки не сбалансированы — { ${open}, } ${close}`);
      } else {
        log.push(`[parse] ${file.path} (${label}, ${lines.length} стр.): структура блоков корректна, функций: ${functions.length}`);
      }
    } else {
      log.push(`[parse] ${file.path} (${label}, ${lines.length} стр.): разобран, функций: ${functions.length}`);
    }

    for (const fn of functions) {
      if (fn.lines > 60) {
        add({
          line: fn.startLine,
          endLine: fn.endLine,
          severity: "major",
          category: "architecture",
          title: `Функция ${fn.name}() слишком длинная — ${fn.lines} строк`,
          message: "Больше 60 строк — функция, скорее всего, делает несколько дел сразу, и её трудно тестировать.",
          suggestion: "Разбейте на 2–4 функции по шагам: ввод, обработка, вывод.",
        });
      }
      if (fn.maxDepth >= 4) {
        add({
          line: fn.startLine,
          endLine: fn.endLine,
          severity: "major",
          category: "readability",
          title: `Глубокая вложенность в ${fn.name}() — ${fn.maxDepth} уровня`,
          message: "Четыре и больше вложенных блоков резко повышают нагрузку на читателя.",
          suggestion: "Ранние выходы (guard clauses) или вынос вложенного блока в отдельную функцию.",
        });
      }
      if (fn.branches > 15) {
        add({
          line: fn.startLine,
          severity: "minor",
          category: "complexity",
          title: `Много ветвлений в ${fn.name}() — около ${fn.branches}`,
          message: "Каждое условие удваивает число сценариев, которые нужно проверить тестами.",
          suggestion: "Замените цепочки условий таблицей, словарём или отдельными функциями.",
        });
      }
    }
  }

  const commentRatio = totalLines > 0 ? commentLines / totalLines : 0;
  if (commentRatio < 0.03 && codeLines > 60) {
    findings.push({
      filePath: files[0]?.path ?? "project",
      line: 1,
      severity: "minor",
      category: "readability",
      title: "Почти нет комментариев",
      message: `Комментарии — ${(commentRatio * 100).toFixed(1)}% строк. В учебной работе стоит пояснить хотя бы инварианты и неочевидные решения.`,
      suggestion: "Опишите назначение каждой публичной функции и смысл нетривиальных условий.",
      origin: "heuristic",
    });
  }

  const complexity = estimateComplexity(analyses);
  for (const h of complexity.hotspots.slice(0, 6)) {
    findings.push({
      filePath: h.file,
      line: h.line,
      severity: h.estimate === "O(2^N)" ? "critical" : "major",
      category: "complexity",
      title: `Сложность участка ${h.estimate.replace("^2", "²").replace("^3", "³")}`,
      message: h.reason,
      suggestion:
        h.estimate === "O(2^N)"
          ? "Мемоизация или динамическое программирование сводят время к O(N)."
          : "Хеш-таблица, сортировка с двумя указателями или предподсчёт обычно дают O(N) или O(N log N).",
      origin: "heuristic",
    });
  }

  const allFunctions = analyses.flatMap((a) => a.functions.map((fn) => ({ ...fn, file: a.file.path })));
  const longest = allFunctions.reduce<(typeof allFunctions)[number] | null>((best, fn) => (!best || fn.lines > best.lines ? fn : best), null);
  const result = dedupeFindings(findings).slice(0, MAX_FINDINGS);
  log.push(`[rules] замечаний: ${result.length}, худшая оценка сложности: ${complexity.estimate}`);

  return {
    engine: STATIC_ENGINE,
    toolchain: ["Встроенный анализатор СинтексПруф 2.0", ...rulesetsFor(files), "Метрики: функции, вложенность, дубли, асимптотика"],
    metrics: {
      files: files.length,
      totalLines,
      codeLines,
      commentLines,
      commentRatio: Number(commentRatio.toFixed(4)),
      avgFunctionLength: allFunctions.length
        ? Number((allFunctions.reduce((s, f) => s + f.lines, 0) / allFunctions.length).toFixed(1))
        : 0,
      maxNestingDepth: allFunctions.reduce((m, f) => Math.max(m, f.maxDepth), 0),
      cyclomaticComplexity: allFunctions.reduce((s, f) => s + f.branches + 1, 0),
      longestFunction: longest ? { name: longest.name, lines: longest.lines, file: longest.file } : null,
      duplicateBlocks,
    },
    complexity,
    findings: result,
    log,
  };
}
