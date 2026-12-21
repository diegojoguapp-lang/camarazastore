import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { homeHtml } from './scripts/storefront-html.mjs'
import { publicRetail } from './scripts/storefront-public.mjs'
import { STORE_ORIGIN } from './src/storefront/config.js'

export default defineConfig({
  plugins: [react(), {
    name: 'retail-root-entry',
    enforce: 'post',
    async transformIndexHtml(html, ctx) {
      let categories = []
      if (ctx.bundle && process.env.VITE_SUPABASE_URL) {
        categories = await publicRetail('categories').catch(() => {
          console.warn('Portada sin enlaces de categorías iniciales. Se cargarán al abrir la tienda.')
          return []
        })
      }
      return homeHtml(html, categories)
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = (req.url || '').split('?')[0]
        if (path === '/' || path === '/productos' || path.startsWith('/producto/') || path.startsWith('/categoria/')) req.url = '/storefront.html'
        next()
      })
    },
    generateBundle(_options, bundle) {
      const html = bundle['storefront.html']
      if (!html) this.error('No se genero la entrada del storefront.')
      html.fileName = 'index.html'
      bundle['index.html'] = html
      delete bundle['storefront.html']
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: 'User-agent: *\nAllow: /\nSitemap: ' + STORE_ORIGIN + '/sitemap.xml\n'
      })
    }
  }],
  build: {
    outDir: 'dist-store',
    rollupOptions: {
      input: 'storefront.html'
    }
  }
})
