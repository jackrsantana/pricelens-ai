// Assets binários (public/) versionados em base64 em assets/, porque o
// conector do GitHub só envia arquivos de texto. Restaura antes do build.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
mkdirSync('public', { recursive: true })
for (const name of readdirSync('assets').filter((n) => n.endsWith('.b64'))) {
  const out = 'public/' + name.slice(0, -4)
  writeFileSync(out, Buffer.from(readFileSync('assets/' + name, 'utf8'), 'base64'))
  console.log('asset restaurado:', out)
}
