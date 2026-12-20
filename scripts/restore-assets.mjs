// Assets binários (public/) versionados em base64 em assets/, porque o
// conector do GitHub só envia arquivos de texto. Restaura antes do build.
// Arquivo grande pode vir fatiado: nome.ext.b64.part01, .part02, ...
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
mkdirSync('public', { recursive: true })
const names = readdirSync('assets')
const groups = new Map()
for (const name of names) {
  const part = name.match(/^(.+\.b64)\.part(\d+)$/)
  if (part) {
    if (!groups.has(part[1])) groups.set(part[1], [])
    groups.get(part[1]).push(name)
  } else if (name.endsWith('.b64')) groups.set(name, [name])
}
for (const [base, parts] of groups) {
  const out = 'public/' + base.slice(0, -4).replace(/__/g, '/')
  mkdirSync(out.split('/').slice(0,-1).join('/'), { recursive: true })
  const b64 = parts.sort().map((n) => readFileSync('assets/' + n, 'utf8')).join('')
  writeFileSync(out, Buffer.from(b64, 'base64'))
  console.log('asset restaurado:', out)
}
