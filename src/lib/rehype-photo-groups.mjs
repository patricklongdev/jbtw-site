// Wraps consecutive <PhotoWidget group="x"> blocks that share a group id into one <PhotoGroup> (a row of thumbnails, see
// PhotoGroup.astro). photos.py writes the group attribute when two or more photos share one anchor. The group's common
// thumbnail height is the smallest thumbnail height in the group (so no thumbnail is ever enlarged); it is passed down as `height`.
import { readFileSync } from 'node:fs';
const manifest = JSON.parse(readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8'));
const attrOf = (n, name) => (n.attributes || []).find((a) => a.type === 'mdxJsxAttribute' && a.name === name)?.value;
const isWidget = (n) => n && n.type === 'mdxJsxFlowElement' && n.name === 'PhotoWidget';
const blank = (n) => n && n.type === 'text' && !n.value.trim();

function wrapRuns(kids) {
  const out = [];
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    const g = isWidget(n) ? attrOf(n, 'group') : null;
    if (!g) { out.push(n); continue; }
    const run = [n];
    let j = i + 1;
    while (j < kids.length) {
      let k = j;
      while (k < kids.length && blank(kids[k])) k++;
      if (k < kids.length && isWidget(kids[k]) && attrOf(kids[k], 'group') === g) { run.push(kids[k]); j = k + 1; } else break;
    }
    const heights = run.map((w) => manifest.files[manifest.photos[attrOf(w, 'id')]]?.thumb?.height).filter(Boolean);
    const attributes = [{ type: 'mdxJsxAttribute', name: 'data-group', value: g }];
    if (heights.length) attributes.push({ type: 'mdxJsxAttribute', name: 'height', value: String(Math.min(...heights)) });
    out.push({ type: 'mdxJsxFlowElement', name: 'PhotoGroup', attributes, children: run });
    i = j - 1;
  }
  return out;
}

export default function rehypePhotoGroups() {
  const walk = (node) => {
    if (!node.children || node.name === 'PhotoGroup') return;   // a wrapped group is final (recursing would wrap it again)
    node.children = wrapRuns(node.children);
    node.children.forEach(walk);
  };
  return (tree) => walk(tree);
}
