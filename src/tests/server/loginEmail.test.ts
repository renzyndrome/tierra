import { describe, it, expect } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  LOGIN_EMAIL_SUBJECT,
  buildLoginEmailHtml,
  buildLoginEmailText,
  linkValidity,
} from '../../server/email'

const params = {
  to: 'testa@example.com',
  firstName: 'Testa',
  link: 'https://app.example/auth/confirm?token_hash=abc&type=invite',
  validForSeconds: 3600,
}

describe('member login email', () => {
  it('has the exact plain text', () => {
    expect(LOGIN_EMAIL_SUBJECT).toBe('Quest Laguna account')
    expect(buildLoginEmailText(params)).toBe(
      [
        'Hello Testa,',
        '',
        'Quest Laguna account ready.',
        '',
        'Set password:',
        params.link,
        '',
        'Single use, valid 1 hour.',
        '',
        'Quest Laguna',
      ].join('\n'),
    )
  })

  it('has the same fragments in HTML, link escaped', () => {
    const html = buildLoginEmailHtml(params)
    for (const part of ['Hello Testa,', 'Quest Laguna account ready.', 'Set password:', 'Single use, valid 1 hour.']) {
      expect(html).toContain(part)
    }
    expect(html).toContain('href="https://app.example/auth/confirm?token_hash=abc&amp;type=invite"')
  })

  it('escapes inserted values', () => {
    const html = buildLoginEmailHtml({ ...params, firstName: '<b>x</b>', link: 'https://x/?a="><script>' })
    expect(html).not.toContain('<b>x</b>')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('&quot;&gt;&lt;script&gt;')
  })

  it('greets without a name', () => {
    expect(buildLoginEmailText({ ...params, firstName: '  ' }).split('\n')[0]).toBe('Hello,')
  })

  it('follows the copy rules', () => {
    for (const out of [buildLoginEmailHtml(params), buildLoginEmailText(params)]) {
      const text = out.replace(/<[^>]+>/g, ' ')
      expect(text).not.toMatch(/\b(you|your|we|our|please)\b|thank you/i)
      expect(text).not.toContain('\u2014')
    }
  })

  it.each([
    [86400, '1 day'],
    [259200, '3 days'],
    [3600, '1 hour'],
    [7200, '2 hours'],
    [600, '10 minutes'],
  ])('words %i seconds as %s', (seconds, words) => {
    expect(linkValidity(seconds)).toBe(words)
  })

  // WRITE_EMAIL_PREVIEW=1 writes the fake-data email next to the repository.
  it.runIf(process.env.WRITE_EMAIL_PREVIEW)('writes a preview', () => {
    const dir = resolve(process.cwd(), '../previews')
    mkdirSync(dir, { recursive: true })
    writeFileSync(resolve(dir, 'registration-login-email.html'), buildLoginEmailHtml(params))
  })
})
