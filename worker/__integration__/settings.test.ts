import { SELF, env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { SiteSettingsResponseSchema, parseContract } from '../../src/lib/contracts'
import { extractSessionCookie, seedAdminUser } from './setup'

describe('Worker + D1 integration: site settings', () => {
  it('returns empty brand descriptor and mission for a legacy settings row', async () => {
    await env.DB.prepare(
      `INSERT INTO settings (id, data_json) VALUES ('site', ?)
       ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
    )
      .bind(JSON.stringify({ siteName: 'The Fastest Sector' }))
      .run()

    const res = await SELF.fetch('https://thefastestsector.com/api/settings')
    expect(res.status).toBe(200)
    const body = parseContract(
      SiteSettingsResponseSchema,
      await res.json(),
      'GET /api/settings (legacy)',
    )
    expect(body.settings.brandDescriptor).toBe('')
    expect(body.settings.ourMission).toBe('')
    expect(body.settings.contactIntro).toBe('')
    expect(body.settings.siteName).toBe('The Fastest Sector')
  })

  it('round-trips brand descriptor and mission for an admin', async () => {
    const admin = await seedAdminUser({
      id: 'settings-admin',
      email: 'settings-admin@tfs.local',
    })
    const loginRes = await SELF.fetch('https://thefastestsector.com/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: admin.password }),
    })
    expect(loginRes.status).toBe(200)
    const cookie = extractSessionCookie(loginRes.headers.get('Set-Cookie'))

    const putRes = await SELF.fetch('https://thefastestsector.com/api/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        brandDescriptor: 'Motorsport, unpacked.',
        ourMission: 'Tell the stories between the sectors.',
        contactIntro: 'Questions and story ideas are welcome.',
      }),
    })
    expect(putRes.status).toBe(200)

    const stored = await env.DB.prepare('SELECT data_json FROM settings WHERE id = ?')
      .bind('site')
      .first<{ data_json: string }>()
    expect(JSON.parse(stored?.data_json || '{}')).toMatchObject({
      brandDescriptor: 'Motorsport, unpacked.',
      ourMission: 'Tell the stories between the sectors.',
      contactIntro: 'Questions and story ideas are welcome.',
    })

    // Staff requests skip the public edge cache, so this reads the row just saved.
    const getRes = await SELF.fetch('https://thefastestsector.com/api/settings', {
      headers: { Cookie: cookie },
    })
    expect(getRes.status).toBe(200)
    const body = parseContract(
      SiteSettingsResponseSchema,
      await getRes.json(),
      'GET /api/settings (round-trip)',
    )
    expect(body.settings.brandDescriptor).toBe('Motorsport, unpacked.')
    expect(body.settings.ourMission).toBe('Tell the stories between the sectors.')
    expect(body.settings.contactIntro).toBe('Questions and story ideas are welcome.')
  })
})
