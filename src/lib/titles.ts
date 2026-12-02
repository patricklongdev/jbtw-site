/**
 * Italicise the two book titles in text where EVERY mention refers to the book (publication blurbs, home teasers,
 * gallery captions). Not for text that also uses the title for the web site or the project: edit those by hand.
 * The text is HTML-escaped first; the result is for `set:html`.
 */
export function emphasiseBookTitles(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/(Justice\s+behind\s+the\s+Walls|Prisoners\s+of\s+Isolation)/gi, '<em>$1</em>');
}
