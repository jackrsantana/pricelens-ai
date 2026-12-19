// Deploy via conector da Vercel tem limite de tamanho de argumento:
// src/ vai comprimido em src-bundle.b64 e é descompactado aqui, antes do build.
// Gere o bundle com: node scripts/pack-src.mjs
import { gunzipSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const b64 = existsSync('src-bundle.b64')
  ? readFileSync('src-bundle.b64', 'utf8')
  : readdirSync('.').filter((n) => /^src-bundle-\d+\.b64$/.test(n)).sort()
      .map((n) => readFileSync(n, 'utf8')).join('')
const bundle = JSON.parse(gunzipSync(Buffer.from(b64, 'base64')).toString('utf8'))
for (const [path, content] of Object.entries(bundle)) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
console.log('src descompactado:', Object.keys(bundle).join(', '))
