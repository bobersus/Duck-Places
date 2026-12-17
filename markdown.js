// Both the public page and the private editor use the same Markdown rules.
(() => {
  const md = window.markdownit({ html: false, breaks: true });
  const escape = md.utils.escapeHtml;
  md.validateLink = url => /^(?:https:\/\/|\/(?![\\/])|#)/i.test(url);

  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    const src = token.attrGet('src');
    const label = escape(renderer.renderInlineAsText(token.children, options, env));
    if (!/^(?:https:\/\/|\/assets\/)/i.test(src)) return label;
    if (/\.(mp4|webm)$/i.test(src.split(/[?#]/)[0])) {
      return '<video controls playsinline preload="metadata" src="' + escape(src) +
        '" aria-label="' + (label || 'Video') + '"></video>';
    }
    return '<img loading="lazy" decoding="async" src="' + escape(src) + '" alt="' + label + '">';
  };

  function plainText(children) {
    return children.map(token => {
      if (token.type === 'text' || token.type === 'code_inline') return token.content;
      if (token.type === 'softbreak' || token.type === 'hardbreak') return '\n';
      return '';
    }).join('').trim();
  }

  function render(body) {
    const env = {};
    const tokens = md.parse(body, env);
    const sections = [];
    const ids = new Map();
    const paragraphs = [];
    let words = 0;
    tokens.forEach((token, index) => {
      if (token.type !== 'inline') return;
      const text = plainText(token.children);
      if (!text) return;
      words += text.split(/\s+/).length;
      const opening = tokens[index - 1];
      if (opening?.type !== 'heading_open') {
        paragraphs.push(text);
        return;
      }
      // The article title owns h1. Keep fragment IDs stable across revisions.
      if (opening.tag === 'h1') opening.tag = tokens[index + 1].tag = 'h2';
      const slug = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'heading';
      const base = 'section-' + slug;
      let id = base;
      let i = ids.get(base) || 1;
      while (ids.has(id)) id = base + '-' + ++i;
      ids.set(base, i);
      ids.set(id, 1);
      opening.attrSet('id', id);
      sections.push({ id, text, level: Number(opening.tag.slice(1)) });
    });
    return {
      html: md.renderer.render(tokens, md.options, env),
      sections,
      excerpt: paragraphs.join('\n').slice(0, 600),
      minutes: Math.max(1, Math.ceil(words / 220))
    };
  }

  window.DuckMarkdown = { render };
})();
