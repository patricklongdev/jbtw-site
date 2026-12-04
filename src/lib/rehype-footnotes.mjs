// Splits a book page's MDX into two parts so the layout can render prev/next BETWEEN them, in real document order
// (no CSS reordering, no client script): the text, and the footnotes.
//
// The scraper's MDX ends footnoted pages with a thematic break, a "## Notes" heading and the footnote paragraphs.
// This plugin wraps the text in <ChapterBody> and, when that Notes block exists, wraps the heading and footnotes
// in <ChapterNotes> (the thematic break is dropped: the notes section draws its own hairline). Both are components
// supplied by src/components/ChapterContent.astro, which renders Content once per part. Pages with no Notes block
// are only wrapped in <ChapterBody>, so their output is unchanged.
const text = (n) => (n.children || []).map((c) => (c.type === 'text' ? c.value : text(c))).join('');
const flow = (name, children) => ({ type: 'mdxJsxFlowElement', name, attributes: [], children });

export default function rehypeFootnotes() {
  return (tree) => {
    const kids = tree.children;
    const isHr = (n) => n.type === 'element' && n.tagName === 'hr';
    let at = -1;
    for (let i = kids.length - 2; i >= 0; i--) {
      if (!isHr(kids[i])) continue;
      let j = i + 1;
      while (j < kids.length && kids[j].type === 'text' && !kids[j].value.trim()) j++;
      const h = kids[j];
      if (h && h.type === 'element' && h.tagName === 'h2' && text(h).trim() === 'Notes') { at = i; break; }
    }
    if (at < 0) { tree.children = [flow('ChapterBody', kids)]; return; }
    const notes = kids.slice(at + 1).filter((n, k, a) => !(n.type === 'text' && !n.value.trim() && k === 0));
    tree.children = [flow('ChapterBody', kids.slice(0, at)), flow('ChapterNotes', notes)];
  };
}
