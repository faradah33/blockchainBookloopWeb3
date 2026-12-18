export const PUBLIC_CATALOG_PAGE_SIZE = 18;

export function sortPublicBooks(books) {
  return [...books].sort((left, right) => (
    (Number(right.year) || 0) - (Number(left.year) || 0)
    || String(left.title || '').localeCompare(String(right.title || ''), 'id-ID')
    || String(left.id || '').localeCompare(String(right.id || ''), 'id-ID')
  ));
}

export function getPublicCatalogPageCount(bookCount) {
  return Math.ceil(bookCount / PUBLIC_CATALOG_PAGE_SIZE);
}

export function getPublicCatalogPage(books, page) {
  if (!Number.isInteger(page) || page < 1) return [];
  const start = (page - 1) * PUBLIC_CATALOG_PAGE_SIZE;
  return books.slice(start, start + PUBLIC_CATALOG_PAGE_SIZE);
}
