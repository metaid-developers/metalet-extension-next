#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const distDir = path.join(rootDir, 'dist')
const pkgPath = path.join(rootDir, 'package.json')
const distManifestPath = path.join(distDir, 'manifest.json')

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
if (!fs.existsSync(distManifestPath)) {
  console.error('Error: dist/manifest.json not found. Run `yarn bm` first.')
  process.exit(1)
}

const manifest = JSON.parse(fs.readFileSync(distManifestPath, 'utf8'))
if (manifest.version !== pkg.version) {
  console.error(`Error: version mismatch — package.json=${pkg.version}, dist/manifest.json=${manifest.version}`)
  process.exit(1)
}

const outName = process.argv[2] || `metalet-${manifest.version}.zip`
const outPath = path.isAbsolute(outName) ? outName : path.join(rootDir, outName)

if (fs.existsSync(outPath)) {
  fs.unlinkSync(outPath)
}

execFileSync('zip', ['-qr', outPath, '.'], { cwd: distDir, stdio: 'inherit' })

const stat = fs.statSync(outPath)
console.log(`Packed ${path.relative(rootDir, outPath)} (${(stat.size / 1024 / 1024).toFixed(2)} MB, v${manifest.version})`)
