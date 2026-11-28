"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import type { OnMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import type { Severity } from "@/lib/types";
import { monacoLanguage } from "@/lib/languages";
import { originLabel } from "@/lib/review-types";

/** Monaco грузится только на клиенте — на сервере рисуем скелетон. */
const MonacoEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.Editor), {
  ssr: false,
  loading: () => (
    <div className="space-y-2.5 p-6" aria-label="Загрузка редактора">
      {Array.from({ length: 16 }).map((_, i) => (
        <div key={i} className="skeleton h-3" style={{ width: `${40 + ((i * 13) % 50)}%` }} />
      ))}
    </div>
  ),
});

export interface EditorMarker {
  id: number;
  line: number;
  endLine: number | null;
  severity: Severity;
  title: string;
  message: string;
  suggestion: string | null;
  origin: string;
}

const SEVERITY_TO_MONACO: Record<Severity, number> = {
  critical: 8, // MarkerSeverity.Error
  major: 4, // Warning
  minor: 2, // Info
  info: 1, // Hint
};

const RULER_COLOR: Record<Severity, string> = {
  critical: "#ff7a93",
  major: "#f2b45a",
  minor: "#8ea6f2",
  info: "#c9a6b6",
};

/** Больше маркеров за раз Monaco рисует с просадкой — остальное видно в панели. */
const MAX_RENDERED_MARKERS = 250;
const THEME = "proof-film";

export function CodeViewer({
  path,
  language,
  content,
  markers,
  activeLine,
}: {
  path: string;
  language: string;
  content: string;
  markers: EditorMarker[];
  activeLine: number | null;
}) {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof import("monaco-editor") | null>(null);
  const decorationsRef = useRef<editor.IEditorDecorationsCollection | null>(null);

  const applyAnnotations = (current: EditorMarker[]) => {
    const monaco = monacoRef.current;
    const ed = editorRef.current;
    const model = ed?.getModel();
    if (!monaco || !ed || !model) return;
    const lineCount = model.getLineCount();
    const clamped = current.filter((m) => m.line >= 1 && m.line <= lineCount).slice(0, MAX_RENDERED_MARKERS);

    monaco.editor.setModelMarkers(
      model,
      "sinteksproof",
      clamped.map((m) => {
        const endLine = Math.max(m.line, Math.min(m.endLine ?? m.line, lineCount));
        return {
          startLineNumber: m.line,
          endLineNumber: endLine,
          startColumn: 1,
          endColumn: model.getLineMaxColumn(endLine),
          severity: SEVERITY_TO_MONACO[m.severity],
          message: `${m.title}\n\n${m.message}${m.suggestion ? `\n\nКак исправить: ${m.suggestion}` : ""}`,
          source: `СинтексПруф, ${originLabel(m.origin)}`,
        };
      }),
    );

    decorationsRef.current?.clear();
    decorationsRef.current = ed.createDecorationsCollection(
      clamped.map((m) => {
        const endLine = Math.max(m.line, Math.min(m.endLine ?? m.line, lineCount));
        return {
          range: new monaco.Range(m.line, 1, endLine, 1),
          options: {
            isWholeLine: true,
            className: `sr-line-${m.severity}`,
            glyphMarginClassName: `sr-glyph-${m.severity}`,
            glyphMarginHoverMessage: { value: `**${m.title}**\n\n${m.message}` },
            overviewRuler: { color: RULER_COLOR[m.severity], position: 4 },
          },
        };
      }),
    );
  };

  const handleMount: OnMount = (ed, monaco) => {
    editorRef.current = ed;
    monacoRef.current = monaco as typeof import("monaco-editor");

    monaco.editor.defineTheme(THEME, {
      base: "vs-dark",
      inherit: true,
      rules: [
        { token: "comment", foreground: "6b7388", fontStyle: "italic" },
        { token: "keyword", foreground: "a9b8f5" },
        { token: "string", foreground: "9fd7b8" },
        { token: "number", foreground: "f2b45a" },
        { token: "type", foreground: "c9a6b6" },
      ],
      colors: {
        "editor.background": "#12141b",
        "editor.lineHighlightBackground": "#1a1d27",
        "editorLineNumber.foreground": "#4b5266",
        "editorLineNumber.activeForeground": "#c8d3ff",
        "editorGutter.background": "#12141b",
        "editorIndentGuide.background1": "#1f2330",
        "editor.selectionBackground": "#2b3552",
        "editorCursor.foreground": "#c8d3ff",
        "scrollbarSlider.background": "#d8dce61f",
        "scrollbarSlider.hoverBackground": "#d8dce633",
      },
    });
    monaco.editor.setTheme(THEME);
    // handleMount вызывается после коммита: замыкание видит пропсы этого рендера.
    applyAnnotations(markers);

    if (activeLine) {
      ed.revealLineInCenter(activeLine);
      ed.setPosition({ lineNumber: activeLine, column: 1 });
    }
  };

  useEffect(() => {
    // applyAnnotations читает только ref-ы, поэтому в зависимостях его нет.
    applyAnnotations(markers);
  }, [markers, path, content]);

  useEffect(() => {
    if (activeLine && editorRef.current) {
      editorRef.current.revealLineInCenter(activeLine);
      editorRef.current.setPosition({ lineNumber: activeLine, column: 1 });
      // Фокус не забираем: иначе горячие клавиши j/k уходят в редактор.
    }
  }, [activeLine]);

  // Освобождаем модель при уходе со страницы, чтобы не копить память.
  useEffect(
    () => () => {
      try {
        decorationsRef.current?.clear();
        editorRef.current?.getModel()?.dispose();
      } catch {
        /* Monaco уже выгружен */
      }
      editorRef.current = null;
      monacoRef.current = null;
    },
    [],
  );

  const lineCount = content.split("\n").length;
  const heavy = lineCount > 2000 || content.length > 120_000;

  return (
    <MonacoEditor
      height="100%"
      path={path}
      language={monacoLanguage(language)}
      value={content}
      onMount={handleMount}
      theme={THEME}
      options={{
        readOnly: true,
        domReadOnly: true,
        glyphMargin: true,
        fontSize: 13,
        lineHeight: 21,
        fontFamily: "var(--font-jetbrains), ui-monospace, Menlo, monospace",
        fontLigatures: false,
        minimap: heavy ? { enabled: false } : { enabled: true, renderCharacters: false, maxColumn: 70 },
        scrollBeyondLastLine: false,
        smoothScrolling: false,
        cursorSmoothCaretAnimation: "off",
        cursorBlinking: "solid",
        renderLineHighlight: "line",
        padding: { top: 16, bottom: 24 },
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
        overviewRulerBorder: false,
        stickyScroll: { enabled: false },
        hover: { delay: 250 },
        renderValidationDecorations: "on",
        occurrencesHighlight: "off",
        selectionHighlight: false,
        links: false,
      }}
    />
  );
}
