// Share the exact candidate list with the route preload so Chrome reuses it.
const photo = (width: number) =>
  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=' + width + '&q=85';

export const diningImage = {
  src: photo(1200),
  srcSet: [480, 800, 1200, 1600, 1920].map(w => photo(w) + ' ' + w + 'w').join(', '),
};
export const loginImage = { ...diningImage, sizes: '(max-width: 767px) 100vw, 400px' };
