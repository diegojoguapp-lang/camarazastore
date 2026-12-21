# Camaraza Store - Storefront cliente final

## Builds

Reventa/Admin actual:

```bash
npm run build
```

Genera `dist/` usando `index.html` y `src/main.jsx`.

Cliente final:

```bash
npm run build:store
```

Genera `dist-store/index.html` usando `storefront.html` y `src/storefront/main.jsx`.
El plugin `retail-root-entry` de `vite.store.config.js` renombra la entrada compilada.
La raiz `/` sirve la tienda; no hay que visitar `/storefront.html`.
Los estilos retail estan en `src/storefront/storefront.css`, separados del Admin.

## Segundo proyecto Vercel

1. En Vercel: Add New > Project > importar el MISMO repositorio actual como un segundo proyecto.
2. Root Directory: raiz de este repositorio (no la subcarpeta legacy `camaraza-store/`). Framework Preset: Vite.
3. En Build and Output Settings, activar Override: Build Command `npm run build:store`; Output Directory `dist-store`.
4. Install Command: `npm ci`. No usar `npm run build` para el segundo proyecto.
5. Cargar las mismas variables publicas de Supabase que usa el proyecto actual para los entornos Preview y Production:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_WHATSAPP_NUMBER` si se usa como fallback.
6. Mantener `camarazareventa.com` en el deployment actual de reventa/admin.
7. Mantener las reglas de `vercel.json` por dominio. En `www.camarazastore.com`, la función `api/store.js` genera las respuestas del catálogo, las categorías, las fichas y el mapa del sitio. Reventa conserva la entrada `/index.html`.
8. Cuando se autorice el deployment, comprobar en Preview `/` y abrir/recargar `/producto/<slug-real>` directamente.
9. El dominio canónico es `www.camarazastore.com`. El dominio sin www debe redirigir hacia él.
10. Aplicar en el proveedor DNS los registros que Vercel indique para ese proyecto. No copiar valores DNS de ejemplos ni mover el dominio de Reventa.
11. Probar productos publicados, precios minoristas, carrito persistente, agotados, precio cambiado y WhatsApp en celular antes de usar el dominio definitivo.

Referencia oficial: [Vite en Vercel](https://vercel.com/docs/frameworks/frontend/vite).

## Prueba local

```powershell
npm run build:store
npx --no-install vite preview --config vite.store.config.js --host 127.0.0.1 --port 4174
```

Abrir `http://127.0.0.1:4174/`. Para desarrollo:

```powershell
npx --no-install vite --config vite.store.config.js --host 127.0.0.1 --port 5174
```

## Datos compartidos

Ambos deployments usan el mismo Supabase y las mismas tablas de productos, imagenes e inventario.

El storefront cliente final V2 consume RPCs publicas sanitizadas:

- `public.get_retail_home_v2()`
- `public.get_retail_categories_v2()`
- `public.get_retail_catalog_v2(text, text, numeric, numeric, boolean, text)`
- `public.get_retail_product_v2(text)`
- `public.validate_retail_cart(jsonb)`

La tienda utiliza las versiones públicas V3 de inicio, categorías, catálogo y producto. El navegador conserva compatibilidad con V2. La función de Vercel utiliza exclusivamente V3 y la clave anónima. La portada y las demás páginas comparten los metadatos de `src/storefront/metadata.js`. Vite compila la portada, los recursos y `robots.txt`. No agregar un archivo estático `sitemap.xml` al resultado de la compilación porque tendría prioridad sobre la ruta dinámica.

La caché de la tienda pública dura hasta 60 segundos para el HTML y 5 minutos para el mapa. El navegador vuelve a consultar precios y disponibilidad. Un producto retirado responde 404 y una interrupción del catálogo responde 503. Las búsquedas y vistas personales se excluyen del índice.

Probar el HTML inicial y el mapa con `node --test tests/storefront-seo.test.mjs`. La vista previa de Vite por sí sola muestra la interfaz, sin las rutas de Vercel. Después de publicar, comprobar en el dominio canónico `/sitemap.xml`, `/productos`, una categoría y una ficha real con y sin JavaScript. Confirmar que reventa mantiene su propia interfaz.

El catalogo de reventa consume RPCs sanitizadas separadas:

- `public.get_reseller_catalog()`
- `public.get_reseller_product(text)`

## Seguridad

El cliente final no tiene rutas de login, panel ni admin. Las RPC retail no devuelven costo, precio mayorista, comision, proveedor, SKU, stock reservado ni datos financieros.
La clave anon es publica: NO identifica un dominio. El catalogo de reventa sigue siendo publico y sus RPC pueden ser consultadas desde cualquier cliente anon. Separar deployments no convierte precios mayoristas ya publicos en secretos. Esta fase no cambia esa regla existente.

Antes de desplegar el segundo dominio, ejecutar en Supabase la migracion:

```text
supabase/20260820_macro_phase_3_storefront_channels.sql
```

La experiencia Storefront V2 requiere ejecutar manualmente `supabase/20260908_storefront_v2.sql` despues de las migraciones anteriores y antes de publicar el frontend nuevo. No se ejecuto aqui.

Solo variables `VITE_*` publicas indicadas arriba; jamas service role, contrasenas o claves privadas en frontend. No se modifico `.env`.

## Carrito y WhatsApp

El carrito usa localStorage. No crea pedidos ni reserva stock. Cada compra valida publicacion, precio y disponibilidad actual mediante `validate_retail_cart`. Si falta un producto, se agoto, cambio el precio o bajo el stock, requiere revision antes de abrir WhatsApp. Un error de red bloquea el envio.
El total usa precios minoristas revalidados. WhatsApp se resuelve desde `social_links` (`network = 'whatsapp'`), con `VITE_WHATSAPP_NUMBER` como fallback existente. El enlace abre en la misma pestaña para evitar bloqueos de ventanas despues de una llamada asincrona.
El stock puede cambiar despues de esta validacion: WhatsApp NO es una reserva ni una venta confirmada.
