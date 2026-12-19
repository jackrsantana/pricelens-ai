// Gera src-bundle.b64 (src/ em JSON+gzip+base64) para deploy via conector Vercel.
import { gzipSync } from 'node:zlib'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const bundle = {}
for (const name of readdirSync('src')) bundle[`src/${name}`] = readFileSync(`src/${name}`, 'utf8')
const b64 = gzipSync(JSON.stringify(bundle)).toString('base64')
writeFileSync('src-bundle.b64', b64)
// Partes p/ upload individual no deploy (limite de argumento do conector)
for (let i = 0; i * 40000 < b64.length; i++)
  writeFileSync(`src-bundle-${i + 1}.b64`, b64.slice(i * 40000, (i + 1) * 40000))
console.log('src-bundle.b64 gerado em', Math.ceil(b64.length / 40000), 'partes')
