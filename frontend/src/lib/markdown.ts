/** GitHub-flavoured Markdown → sanitized HTML (tables, task lists, syntax highlighting, anchors). */
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdownLang from "highlight.js/lib/languages/markdown";
import nginx from "highlight.js/lib/languages/nginx";
import plaintext from "highlight.js/lib/languages/plaintext";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { Marked } from "marked";
import { markedHighlight } from "marked-highlight";

const LANGS = { bash, css, diff, dockerfile, go, ini, java, javascript, json, markdown: markdownLang, nginx, plaintext,
  powershell, python, rust, sql, typescript, xml, yaml };
for (const [name, lang] of Object.entries(LANGS)) hljs.registerLanguage(name, lang);
hljs.registerAliases(["sh", "shell", "zsh", "console"], { languageName: "bash" });
hljs.registerAliases(["yml", "k8s", "helm"], { languageName: "yaml" });
hljs.registerAliases(["ts", "tsx"], { languageName: "typescript" });
hljs.registerAliases(["js", "jsx"], { languageName: "javascript" });
hljs.registerAliases(["toml", "env", "conf", "hcl", "tf", "terraform"], { languageName: "ini" });
hljs.registerAliases(["html", "svg"], { languageName: "xml" });
hljs.registerAliases(["py"], { languageName: "python" });
hljs.registerAliases(["ps1", "pwsh"], { languageName: "powershell" });
hljs.registerAliases(["text", "txt"], { languageName: "plaintext" });

const md = new Marked(
  markedHighlight({
    emptyLangClass: "hljs",
    langPrefix: "hljs language-",
    highlight(code, lang) {
      const l = hljs.getLanguage(lang) ? lang : "plaintext";
      return hljs.highlight(code, { language: l }).value;
    },
  }),
  { gfm: true, breaks: false },
);

const slug = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    const href = node.getAttribute("href") ?? "";
    if (!href.startsWith("#")) { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer"); }
  }
  if (node.tagName === "INPUT") node.setAttribute("disabled", "");
});

export function renderMarkdown(src: string): string {
  const html = md.parse(src, { async: false }) as string;
  const clean = DOMPurify.sanitize(html, { ADD_ATTR: ["target"], FORBID_TAGS: ["style", "form"], USE_PROFILES: { html: true } });
  // heading anchors (after sanitizing: ids are derived from already-clean text)
  const seen = new Map<string, number>();
  return clean.replace(/<h([1-6])>(.*?)<\/h\1>/g, (_, n, inner) => {
    let id = `md-${slug(inner) || "section"}`;
    const c = seen.get(id) ?? 0;
    seen.set(id, c + 1);
    if (c) id += `-${c}`;
    return `<h${n} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${n}>`;
  });
}

export const MD_TEMPLATE = `# Title

Short summary of what this note is for.

## Steps

1. First step
2. Second step

## Checklist

- [x] Done item
- [ ] Open item

| Service | Port | Notes |
|---------|------|-------|
| api     | 8080 | internal only |

\`\`\`bash
kubectl get pods -n my-namespace
\`\`\`

> **Tip:** use \`Ctrl+S\` to save, \`Ctrl+B\` / \`Ctrl+I\` for bold / italic.
`;
