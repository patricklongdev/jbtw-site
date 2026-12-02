/**
 * Typographic quotes and apostrophes for photo captions and credits, applied at render time (the stored text keeps straight quotes).
 * Idempotent: text that already has curly quotes is left alone.
 */
const OPEN_AFTER = /[\s(\[{<—–‘“-]/;

export function smartQuotes(text, prev = '') {
  let out = '';
  const dec = text.replace(/&quot;/g, '"').replace(/&#0*39;|&#x27;|&apos;/gi, "'");
  for (let i = 0; i < dec.length; i++) {
    const c = dec[i];
    const before = i === 0 ? prev : dec[i - 1];
    const next = dec[i + 1] ?? '';
    if (c === '"') out += !before || OPEN_AFTER.test(before) ? '“' : '”';
    else if (c === "'") {
      if (/\d/.test(next) && /^\d\d?s?\b/.test(dec.slice(i + 1)) && (!before || OPEN_AFTER.test(before))) out += '’';   // 'the '70s
      else out += !before || OPEN_AFTER.test(before) ? '‘' : '’';                                                  // opening quote, else apostrophe / closing
    } else out += c;
  }
  return out;
}

/** The same for an HTML fragment: only text outside tags is changed; the previous character is tracked across tags. */
export function smartQuotesHtml(html) {
  let prev = '';
  return html.split(/(<[^>]*>)/).map((part) => {
    if (part.startsWith('<')) return part;
    const t = smartQuotes(part, prev);
    if (t) prev = t[t.length - 1];
    return t.replace(/&(?!(?:amp|lt|gt|quot|#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;').replace(/</g, '&lt;');
  }).join('');
}
