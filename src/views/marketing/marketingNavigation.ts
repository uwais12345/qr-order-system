export function isSubPageRoute(page: string) {
  return page.startsWith('/') && page !== '/';
}

export function landingDestination(key: string, page: string) {
  if (key === '') return isSubPageRoute(page) ? '/' : '#top';
  if (key === 'company') return '/about';
  if (key === 'features') return '/features';
  if (key === 'how-it-works') return '/how-it-works';
  if (!isSubPageRoute(page)) return '#' + key;
  if (key === 'pricing') return '/pricing';
  return '/#' + key;
}
