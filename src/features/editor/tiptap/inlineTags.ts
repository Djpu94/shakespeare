import { Mark, mergeAttributes } from "@tiptap/core";

/**
 * Marca que se guarda como etiqueta HTML en línea: Markdown no tiene sintaxis
 * propia para super y subíndice, pero admite `<sup>` y `<sub>` (el subrayado
 * de TipTap ya se guarda como `<u>`). El compilador conoce las tres.
 */
function inlineTag(name: "superscript" | "subscript", tag: "sup" | "sub", excludes: string) {
  const pattern = new RegExp(`^<${tag}>([^\\n]+?)</${tag}>`);
  return Mark.create({
    name,
    excludes,
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes), 0],
    parseMarkdown: (token, helpers) => helpers.applyMark(name, helpers.parseInline(token.tokens ?? [])),
    renderMarkdown: (node, helpers) => `<${tag}>${helpers.renderChildren(node)}</${tag}>`,
    markdownTokenizer: {
      name,
      level: "inline",
      start: (src: string) => src.indexOf(`<${tag}>`),
      tokenize(src, _tokens, lexer) {
        const match = pattern.exec(src);
        return match ? { type: name, raw: match[0], text: match[1]!, tokens: lexer.inlineTokens(match[1]!) } : undefined;
      },
    },
  });
}

export const Superscript = inlineTag("superscript", "sup", "superscript subscript");
export const Subscript = inlineTag("subscript", "sub", "superscript subscript");
