// Marks a blockquote as verse when its paragraphs contain hard line breaks (a poem or stanza: the MDX writes one
// "> line\" per verse line). The class is styled in public/styles/global.css (blockquote.verse).
export default function rehypeVerse() {
  const hasBr = (node) => (node.children || []).some((c) => (c.type === 'element' && c.tagName === 'br') || hasBr(c));
  const walk = (node) => {
    if (node.type === 'element' && node.tagName === 'blockquote' && hasBr(node)) {
      const cls = node.properties?.className;
      node.properties = { ...(node.properties || {}), className: [...(Array.isArray(cls) ? cls : cls ? [cls] : []), 'verse'] };
    }
    (node.children || []).forEach(walk);
  };
  return (tree) => walk(tree);
}
