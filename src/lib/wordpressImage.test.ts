import { describe, expect, it } from 'vitest'
import { wordpressDisplayUrl, wordpressUploadPath } from './wordpressImage'

describe('wordpress images', () => {
  it('allows only uploads on the staging host and points them at the cached path', () => {
    const path = '/wp-content/uploads/2024/05/indy.jpg'
    expect(wordpressUploadPath(`https://thefastestsectorcom.wpcomstaging.com${path}`)).toBe(path)
    expect(wordpressDisplayUrl(`https://thefastestsectorcom.wpcomstaging.com${path}`)).toBe(
      `/img?src=${encodeURIComponent(path)}`,
    )
    expect(wordpressUploadPath('https://evil.example/wp-content/uploads/a.jpg')).toBeNull()
    expect(wordpressUploadPath('/wp-content/uploads/../secret.jpg')).toBeNull()
    expect(wordpressDisplayUrl('/media/local.jpg')).toBe('/media/local.jpg')
  })
})
