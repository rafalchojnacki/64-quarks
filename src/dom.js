// DOM lookup helper for elements the page must contain. A renamed or removed id fails here, at the
// lookup, with the id in the message, instead of as a null dereference later. Optional elements
// should keep using getElementById and check the result for null.

export function byId(id, root = document) {
  const el = root.getElementById(id);
  if (!el) throw new Error('Missing element #' + id);
  return el;
}
