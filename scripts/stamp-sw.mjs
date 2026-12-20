// Carimba a versão do build no service worker publicado (dist/sw.js).
// Todo deploy gera um sw.js diferente do anterior, então o navegador do
// PWA instalado detecta a atualização e o app recarrega na versão nova —
// mesmo quando o deploy não mexeu no sw.js em si.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

const file = 'dist/sw.js'
if (!existsSync(file)) { console.warn('stamp-sw: dist/sw.js não existe, pulando'); process.exit(0) }
const index = existsSync('dist/index.html') ? readFileSync('dist/index.html', 'utf8') : ''
const hash = createHash('sha256').update(index).digest('hex').slice(0, 10)
const stamp = `${Date.now().toString(36)}-${hash}`
const sw = readFileSync(file, 'utf8')
if (!sw.includes('__BUILD_VERSION__')) { console.warn('stamp-sw: marcador não encontrado'); process.exit(0) }
writeFileSync(file, sw.replaceAll('__BUILD_VERSION__', stamp))
console.log('sw.js carimbado:', stamp)
