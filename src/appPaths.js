export function appPath(path, baseUrl = '/') {
  const basePath = baseUrl.replace(/\/+$/, '');
  const routePath = path.startsWith('/') ? path : `/${path}`;
  return `${basePath}${routePath}` || '/';
}

export function stripBasePath(pathname, baseUrl = '/') {
  const basePath = baseUrl.replace(/\/+$/, '');
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';

  if (!basePath) return normalizedPath;
  if (normalizedPath === basePath) return '/';
  if (normalizedPath.startsWith(`${basePath}/`)) {
    return normalizedPath.slice(basePath.length) || '/';
  }
  return normalizedPath;
}
