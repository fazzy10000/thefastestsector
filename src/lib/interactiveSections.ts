/** Interactive hub sections. Shared with the worker so the first HTML matches the page. */
export const INTERACTIVE_SECTIONS = [
  { key: 'quizzes', title: 'Quizzes', description: 'Test your motorsport knowledge across all series.' },
  { key: 'polls', title: 'Fan Polls', description: 'Cast your vote and see what other fans think.' },
  { key: 'predictions', title: 'Predictions', description: 'Make your predictions before each race weekend.' },
] as const

export type InteractiveSectionKey = (typeof INTERACTIVE_SECTIONS)[number]['key']

export function interactiveSection(key: string) {
  return INTERACTIVE_SECTIONS.find((section) => section.key === key) ?? null
}
