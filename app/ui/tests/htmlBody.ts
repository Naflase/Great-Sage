// The page as the UI tests mount it: the markup between <body> and </body>, without its <script>
// elements. Plain string search, so no tag-matching regex in the tests (CodeQL js/bad-tag-filter);
// same result as the former `.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "")
// .replace(/<script[\s\S]*?<\/script>/g, "")` on our own pages.

/** The markup inside <body> (after the last `<body>`, up to the first `</body>`), scripts removed. */
export function bodyMarkup(html: string): string {
  let body = html;
  const open = body.lastIndexOf("<body>");
  if (open !== -1) body = body.slice(open + "<body>".length);
  const close = body.indexOf("</body>");
  if (close !== -1) body = body.slice(0, close);
  let out = "";
  let from = 0;
  for (let start = body.indexOf("<script"); start !== -1; start = body.indexOf("<script", from)) {
    const end = body.indexOf("</script>", start + "<script".length);
    if (end === -1) break;
    out += body.slice(from, start);
    from = end + "</script>".length;
  }
  return out + body.slice(from);
}
