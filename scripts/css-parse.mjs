// Minimal, dependency-free CSS block parser shared by the generated style layers.

export function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Minimal block parser: returns [{type:'rule', selector, body}] and
// [{type:'at', prelude, children}] nodes.
export function parse(css) {
  let i = 0;
  function parseBlock() {
    const nodes = [];
    while (i < css.length) {
      let start = i;
      let depthParen = 0;
      let quote = null;
      while (i < css.length) {
        const ch = css[i];
        if (quote) { if (ch === '\\') { i += 2; continue; } if (ch === quote) quote = null; i++; continue; }
        if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
        if (ch === '(') depthParen++;
        else if (ch === ')') depthParen--;
        else if (depthParen === 0 && (ch === '{' || ch === ';' || ch === '}')) break;
        i++;
      }
      if (i >= css.length) break;
      const prelude = css.slice(start, i).trim();
      const ch = css[i];
      if (ch === '}') { i++; return nodes; }
      if (ch === ';') { i++; continue; }
      i++; // '{'
      if (prelude.startsWith('@')) {
        if (/^@(media|supports|layer)\b/i.test(prelude)) {
          nodes.push({ type: 'at', prelude, children: parseBlock() });
        } else {
          skipBlock();
        }
      } else {
        const bodyStart = i;
        skipBlock();
        nodes.push({ type: 'rule', selector: prelude, body: css.slice(bodyStart, i - 1) });
      }
    }
    return nodes;
  }
  function skipBlock() {
    let depth = 1;
    let quote = null;
    while (i < css.length && depth > 0) {
      const ch = css[i];
      if (quote) { if (ch === '\\') { i += 2; continue; } if (ch === quote) quote = null; i++; continue; }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') depth--;
      i++;
    }
  }
  return parseBlock();
}
