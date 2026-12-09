import { describe, expect, it } from 'vitest'
import { newsHubCopy } from './newsHubCopy'

describe('newsHubCopy', () => {
  it('keeps the news title and intro when the tab is missing or unknown', () => {
    const news = newsHubCopy(null)
    expect(news.title).toBe('News')
    expect(news.description).toBe(
      'The latest motorsport news from Formula 1, Formula E, IndyCar, F1 Academy, feeder series and more.',
    )
    expect(newsHubCopy(undefined)).toEqual(news)
    expect(newsHubCopy('')).toEqual(news)
    expect(newsHubCopy('standings')).toEqual(news)
  })

  it('uses a results title and intro on the results tab', () => {
    expect(newsHubCopy('results')).toEqual({
      title: 'Results',
      description:
        'The latest race results from Formula 1, Formula E, IndyCar, F1 Academy, feeder series and more.',
    })
  })

  it('uses a features title and intro on the features tab', () => {
    expect(newsHubCopy('features')).toEqual({
      title: 'Features',
      description:
        'In-depth features and analysis from Formula 1, Formula E, IndyCar, F1 Academy, feeder series and more.',
    })
  })
})
