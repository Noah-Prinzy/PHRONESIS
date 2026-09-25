import { Resolver } from 'node:dns'
import { request } from 'node:https'
import type { LookupFunction } from 'node:net'
import { env } from '../env.js'

// Ugandan ISPs' DNS won't resolve Meta's domains, so Meta's address is looked
// up through public resolvers instead (the connection itself is unaffected).
const resolver = new Resolver()
resolver.setServers(['1.1.1.1', '8.8.8.8'])
const lookup: LookupFunction = (hostname, options, callback) => {
  resolver.resolve4(hostname, (error, addresses) => {
    if (error || !addresses.length) return callback(error ?? new Error(`No address for ${hostname}`), '', 4)
    if (options.all) return (callback as any)(null, addresses.map((address) => ({ address, family: 4 })))
    callback(null, addresses[0], 4)
  })
}

function post(url: string, token: string, body: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        lookup,
        timeout: 10_000,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (text += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
      }
    )
    req.on('timeout', () => req.destroy(new Error('timed out')))
    req.on('error', reject)
    req.end(JSON.stringify(body))
  })
}

/**
 * Sign-in codes over WhatsApp, through Meta's Cloud API. Codes go out as an
 * approved "authentication" template (the only kind WhatsApp lets a business
 * start a conversation with): "<code> is your verification code." with a
 * Copy code button.
 *
 * Returns false when WhatsApp isn't set up, or Meta refuses; the caller then
 * falls back.
 */
export async function sendCodeOnWhatsApp(phoneNumber: string, code: string): Promise<boolean> {
  const wa = env.whatsapp
  if (!wa) return false
  try {
    const res = await post(`https://graph.facebook.com/${wa.apiVersion}/${wa.phoneNumberId}/messages`, wa.token, {
      messaging_product: 'whatsapp',
      to: phoneNumber.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: wa.codeTemplate,
        language: { code: wa.codeTemplateLanguage },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    })
    if (res.status >= 200 && res.status < 300) return true
    console.error(`WhatsApp refused the code (${res.status}):`, res.text)
  } catch (error) {
    console.error('WhatsApp unreachable:', error)
  }
  return false
}
