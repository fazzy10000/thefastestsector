export type NewsHubTab = 'news' | 'results' | 'features'

export const NEWS_HUB_COPY: Record<NewsHubTab, { title: string; description: string }> = {
  news: {
    title: 'News',
    description:
      'The latest motorsport news from Formula 1, Feeder Series, F1 Academy, IndyCar, Formula E and more.',
  },
  results: {
    title: 'Results',
    description:
      'The latest race results from Formula 1, Feeder Series, F1 Academy, IndyCar, Formula E and more.',
  },
  features: {
    title: 'Features',
    description:
      'In-depth features and analysis from Formula 1, Feeder Series, F1 Academy, IndyCar, Formula E and more.',
  },
}

/** News-hub title and intro for a tab query. Unknown values stay on News. */
export function newsHubCopy(tab: string | null | undefined): { title: string; description: string } {
  if (tab === 'results' || tab === 'features') return NEWS_HUB_COPY[tab]
  return NEWS_HUB_COPY.news
}
