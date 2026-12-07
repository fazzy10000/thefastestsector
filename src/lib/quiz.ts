export const TRUE_FALSE_OPTIONS = ['True', 'False'] as const

export function isTrueFalseQuestion(question: { options?: string[] }): boolean {
  const options = question.options
  if (!options || options.length !== 2) return false
  return options[0]?.trim() === TRUE_FALSE_OPTIONS[0] && options[1]?.trim() === TRUE_FALSE_OPTIONS[1]
}

/** Shared save rule: 2–4 non-blank options and a correct answer inside that list. */
export function quizQuestionShapeError(question: unknown, index: number): string | null {
  const label = `Question ${index + 1}`
  if (!question || typeof question !== 'object') return `${label}: is invalid.`
  const options = (question as { options?: unknown }).options
  if (!Array.isArray(options)) return `${label}: options are required.`
  if (options.length < 2 || options.length > 4) return `${label}: use 2 to 4 options.`
  if (options.some((option) => typeof option !== 'string' || !option.trim())) {
    return `${label}: every option needs text.`
  }
  const correctIndex = (question as { correctIndex?: unknown }).correctIndex
  if (!Number.isInteger(correctIndex) || (correctIndex as number) < 0 || (correctIndex as number) >= options.length) {
    return `${label}: pick a correct answer.`
  }
  return null
}
