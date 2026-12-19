// Chave pública VAPID para o navegador se inscrever no push.
import { pushConfigured } from './_push.js'

export default function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' })
  return res.status(200).json({
    configured: pushConfigured(),
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
  })
}
