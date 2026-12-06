/** Interactive hub sections. Shared with the worker so the first HTML matches the page. */
export const INTERACTIVE_SECTIONS = [
  { key: 'quizzes', title: 'Quizzes', description: 'Test your motorsport knowledge across all series.' },
  { key: 'games', title: 'Games', description: 'Fifteen mini-games: reactions, pit stops, flags, strategy and memory.' },
  { key: 'polls', title: 'Fan Polls', description: 'Cast your vote and see what other fans think.' },
  { key: 'predictions', title: 'Predictions', description: 'Make your predictions before each race weekend.' },
  { key: 'rankings', title: 'Championship Standings', description: 'Live championship tables across the series we cover.' },
  { key: 'challenges', title: 'Challenges', description: 'Compete in seasonal challenges and win prizes.' },
] as const

export type InteractiveSectionKey = (typeof INTERACTIVE_SECTIONS)[number]['key']

export function interactiveSection(key: string) {
  return INTERACTIVE_SECTIONS.find((section) => section.key === key) ?? null
}
