export function getApiRequestUrl(path, baseUrl, {
  production = false,
  pageOrigin = '',
} = {}) {
  const configuredBase = typeof baseUrl === 'string' ? baseUrl.trim() : '';
  if (!configuredBase) {
    if (production) {
      throw new Error(
        'Backend API belum dikonfigurasi. Set VITE_BOOKLOOP_API_BASE_URL ke origin backend.',
      );
    }
    return path;
  }

  let backendUrl;
  try {
    backendUrl = new URL(configuredBase);
  } catch {
    throw new Error('VITE_BOOKLOOP_API_BASE_URL harus berupa URL origin backend yang valid.');
  }

  if (
    !['http:', 'https:'].includes(backendUrl.protocol)
    || backendUrl.username
    || backendUrl.password
    || backendUrl.pathname !== '/'
    || backendUrl.search
    || backendUrl.hash
  ) {
    throw new Error('VITE_BOOKLOOP_API_BASE_URL harus berupa origin saja, tanpa path atau kredensial.');
  }
  if (production && backendUrl.protocol !== 'https:') {
    throw new Error('Backend BookLoop produksi harus menggunakan HTTPS.');
  }

  if (production && pageOrigin) {
    const pageUrl = new URL(pageOrigin);
    const isGitHubPages = pageUrl.hostname === 'github.io'
      || pageUrl.hostname.endsWith('.github.io');
    if (isGitHubPages && backendUrl.origin === pageUrl.origin) {
      throw new Error('Backend API tidak boleh diarahkan ke domain GitHub Pages.');
    }
  }

  return new URL(path, backendUrl.origin).toString();
}
