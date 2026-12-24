import react from '@vitejs/plugin-react'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Dev only: the app POSTs your project here so there is always a backup file next to the code.
const autosave = () => ({
  name: 'handfont-autosave',
  configureServer(server: any) {
    server.middlewares.use('/__autosave', (req: any, res: any) => {
      if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
      let body = ''
      req.on('data', (c: Buffer) => (body += c))
      req.on('end', () => {
        try {
          JSON.parse(body)
          const dir = resolve(__dirname, '../../data')
          mkdirSync(dir, { recursive: true })
          const lang = /lang=([a-z]+)/.exec(req.url ?? '')?.[1] ?? 'fa'
          writeFileSync(resolve(dir, lang === 'fa' ? 'project.autosave.json' : `project.autosave.${lang}.json`), body)
          res.statusCode = 204
        } catch {
          res.statusCode = 400
        }
        res.end()
      })
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the app from /<repo>/, so the release build sets VITE_BASE
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), autosave()],
})
