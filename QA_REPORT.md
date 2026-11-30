# QA report — ciclo 01 (2026-11-25)

Base revisada: fe9ef6c. Entorno: exclusivamente pruebas autorizado. Las 12/12 pruebas Docker previas son antecedentes, no se repitieron en este ciclo.

| Prueba | Esperado | Obtenido | Estado |
| --- | --- | --- | --- |
| Catálogo de revendedores y minorista | Un producto ficticio visible | Uno en cada catálogo | PASS SQL |
| Carrito de 2 unidades | Disponible | true | PASS SQL |
| Carrito de 11 unidades con stock 10 | Rechazar | false | PASS SQL |
| Visitante anónimo | Sin acceso directo a ventas ni perfiles | Sin permisos de lectura | PASS SQL |
| Usuario SQL sin identidad | Sin acceso privado | 0 perfiles/productos/cuentas visibles | PASS SQL |
| Panel administrador | Datos accesibles a admin autorizado | Dashboard no nulo; búsqueda con 1 resultado | PASS SQL, identidad de prueba simulada |
| Venta directa V2, 2 x 150000 | Total 300000, margen 204000 | Ambos coinciden | PASS SQL |
| Reserva | Físico 10, reservado 2, disponible 8 | Coincide | PASS SQL |
| Entrega y cobro | Físico 8, reservado 0, ingreso 300000 | Coincide | PASS SQL |
| Reintento de entrega | No duplicar cobro ni stock | Físico 8, ingreso 300000 | PASS SQL |
| Devolución | Físico 10, saldo 0 | Coincide | PASS SQL |
| ROLLBACK | Sin nuevas ventas, clientes, reservas o cobros | 0; stock inicial 10 | PASS SQL |

Evidencia: consultas de solo lectura y ejecución transaccional de los procedimientos que usa la aplicación, contra el entorno autorizado; resultados detallados conservados en el informe privado. El rollback no garantiza restituir secuencias no transaccionales. No se ejecutaron pruebas de navegador en este ciclo, ni se simuló una revisión independiente. Falta prueba de autenticación con revendedores, imágenes, comisiones por API, concurrencia, rendimiento con carga y regresiones completas. No se aprueba producción.

## Ciclo 02 — 2026-11-25

| Prueba | Esperado | Obtenido | Estado |
| --- | --- | --- | --- |
| Compra borrador | Stock 10, total 144000 | Coincide | PASS SQL |
| Confirmación | Stock 13, un ingreso y un pago | Coincide | PASS SQL |
| Reconfirmación | Stock 13 y pago único | Coincide | PASS SQL |
| Retiro superior a stock | Rechazo | Rechazado | PASS SQL |
| Saldo inicial duplicado | Rechazo | Rechazado | PASS SQL |
| Retiro que afecta reservas | Rechazo | Rechazado | PASS SQL |
| Gasto de 25000 | Egreso único | Coincide | PASS SQL |
| Anulación de gasto | Saldo 0 | Coincide | PASS SQL |
| Repetición de anulación | Sin duplicación | Original y reverso | PASS SQL |
| Apertura caja | 100000 | Coincide | PASS SQL |
| Transferencia interna | Caja 70000, banco 30000, total 100000 | Coincide | PASS SQL |
| Cierre de caja | 65000, ajuste -5000 | Coincide | PASS SQL |
| Limpieza posterior | 0 operaciones nuevas, stock 10, reservas 0 | Coincide | PASS SQL |

Pruebas con contexto SQL administrativo simulado y rollback; no acreditan sesión web ni concurrencia real. La política de disponibilidad de fondos requiere confirmación comercial. Pendientes pruebas con dos revendedores, imágenes, navegador, carga y auditoría independiente. Sin aprobación de producción.


## Continuación del ciclo 02 — verificación y regresión (2026-11-25)

Base recibida y comprobada: `908e77e`. Responsable de implementación y documentación: agente principal. Revisión independiente parcial: agentes `frontend_qa` (frontend/regresión) y `review_security` (seguridad estática). Esta revisión no equivale a auditoría integral ni aprobación de producción.

| Prueba | Esperado | Obtenido | Estado / evidencia |
| --- | --- | --- | --- |
| Identidad del destino | Proyecto de pruebas autorizado activo | Identidad exacta cotejada con la indicada por el propietario; activo | PASS, conector de administración |
| Estado comercial previo | Un producto ficticio, físico 10, reservado 0, disponible 10; ninguna operación de pruebas remanente | Coincide; 0 ventas, compras, gastos y movimientos financieros | PASS SQL de solo lectura; confirma estado actual, no repite las operaciones históricas |
| Almacenamiento | Dos buckets de imágenes disponibles | No existen buckets | BLOQUEADO, consulta SQL de metadatos; no se crearon metadatos manualmente |
| Identidades QA | Dos revendedores ficticios | No existen; total de revendedores 0 | BLOQUEADO, consulta SQL de solo lectura |
| Funciones de gestión de revendedores | Disponibles para el flujo oficial | Ambas funciones activas | PASS configuración; no prueba creación ni autenticación |
| Editar producto agregando fotos | Guardar nuevas filas de galería | Reproducción local falla por desbordamiento del orden; tipo integer corroborado en Staging | FAIL reproducido en API real con transporte simulado; corregido en rama |
| Regresión de galería | Órdenes válidos después del máximo, sin perder fotos existentes | 8 casos aprobados | PASS local, `node --test tests/product-gallery.test.mjs` |
| Regresión automatizada | Pruebas locales sin fallos | 44/44 aprobadas, incluidas las 8 nuevas | PASS local, `node --test tests/*.test.mjs`; incluye mocks y contratos estáticos, no E2E |
| Compilar admin/reventa y tienda | Ambas compilaciones completas | Ambas aprobadas | PASS local, `npm run build` y `npm run build:store`; sin despliegue |
| Lint | Análisis ejecutable | Falta configuración ESLint compatible con la versión 9 | BLOQUEADO, defecto previo; `npm run lint` |
| Acceso SQL sin identidad a saldos y recibos de comisiones | Rechazo por autorización | Tres funciones rechazaron con los errores previstos | PASS SQL con rol authenticated y claims vacíos, transacción revertida; no prueba sesión real |
| Detalle de comisiones | Función invocable por el frontend autorizado | Permiso de ejecución faltante en Staging | FAIL funcional de permisos; pendiente conciliación y prueba de roles; no se ampliaron permisos |
| Navegador Staging | Acceso al panel para ejecutar flujos reales | Redirección a acceso del alojamiento; revisión automática denegó observar ese destino | BLOQUEADO por acceso; no se completaron pruebas web |

### Corrección implementada y límites

`src/lib/api.js` agrega imágenes después del mayor `sort_order` existente, usa NULLS LAST y verifica el límite de integer antes de subir las nuevas imágenes de galería. Los casos incluyen galería vacía, órdenes discontinuos, eliminación previa, orden nulo, último integer válido, desbordamiento, fallo de lectura y edición sin fotos nuevas. La prueba ejecuta la función API real empaquetada con transporte Supabase simulado.

La corrección está en código de QA, sin despliegue a Staging. Las operaciones de archivos y filas siguen sin ser atómicas; otros fallos pueden dejar archivos huérfanos o cambios parciales. Dos ediciones concurrentes aún pueden asignar órdenes iguales. Estas limitaciones no se consideran resueltas por esta corrección.

### Pendientes y acceso necesario

- Acceso al control del alojamiento para continuar desde el panel de Staging. No quitar protección ni solicitar contraseñas en el chat.
- Crear los buckets mediante el servicio oficial de Storage, con límites de tamaño y tipos de imagen; validar lectura, carga y permisos negativos.
- Crear dos revendedores por el flujo oficial; ejecutar autenticación real, aislamiento, comisiones y revocación de acceso.
- Conciliar permisos específicos y migraciones de Staging antes de validar detalle de comisiones.
- Resolver la configuración de lint; ejecutar concurrencia y carga con datos representativos una vez disponibles los fixtures oficiales. No hay benchmark ni prueba de carga en esta continuación.
- Completar los puntos de la revisión parcial de seguridad y auditoría final. El asesor mantiene advertencias sobre funciones privilegiadas y protección de contraseñas; las advertencias no se contabilizan automáticamente como vulnerabilidades confirmadas.

No se repitieron las compras/caja históricas; se verificó el estado actual documentado. No hubo escrituras persistentes en la base de datos, cuentas creadas ni objetos de Storage agregados. La política comercial de saldos negativos permanece sin cambios. No se modificó main ni producción.

## Ciclo 02 — cuentas oficiales y API real (2026-11-27)

Base de código: `254fbf4`. Ejecutor: agente principal. Revisor independiente del permiso, definiciones desplegadas y código de prueba: `review_security` (no ejecutó Auth ni modificó datos). Se verificó de nuevo la identidad exacta del proyecto de Staging antes de escribir. Las entradas anteriores describen sus fechas respectivas; los bloqueos de acceso y creación de cuentas/buckets quedaron superados en esta continuación.

| Prueba | Esperado | Obtenido | Estado / evidencia |
| --- | --- | --- | --- |
| Panel web administrativo | Sesión válida y sección Revendedores accesible | Dashboard y lista accesibles desde Chrome conectado | PASS navegador; no equivale a E2E completo |
| Alta oficial de dos revendedores ficticios | Perfiles activos vinculados a Auth | El propietario creó A/B desde el formulario; ambos activos y confirmados | PASS navegador + SQL, sin crear cuentas por SQL |
| Buckets de catálogo ficticio | Dos públicos con límites de imágenes | Ambos creados desde el Dashboard oficial, JPEG/PNG/WebP y 5242880 bytes | PASS configuración navegador + SQL; 0 objetos, carga aún pendiente |
| Detalle de comisiones | Wrapper invocable por clientes autorizados | Concedido únicamente EXECUTE de la firma revisada; anon y helpers siguen restringidos | PASS SQL antes/después; migración versionada |
| Matriz SQL de roles | A/B consultan lo propio; se deniega otro revendedor, admin e inactivos | Coincide, con rol authenticated efectivo; desactivación temporal revertida | PASS SQL simulado, separado de Auth real |
| Login real de A y B | Auth acepta las credenciales y getUser valida cada identidad | Dos identidades distintas verificadas | PASS API real, 2 comprobaciones |
| Perfiles propios y ajenos | Propio activo visible; ajeno invisible | Coincide para A y B | PASS API real, 4 comprobaciones |
| Datos bancarios ficticios distintos | Cada uno ve su fila; el otro no | Filas ficticias sembradas visibles solo al propietario | PASS API real, 4 comprobaciones; evita prueba vacía |
| Comisiones | Consulta propia y saldo permitidos; otro ID y admin denegados | Coincide para A y B | PASS API real, 8 comprobaciones; aún sin ventas/liquidaciones de comisión |
| Helpers internos | Sin ejecución directa de clientes | Denegados en ambas identidades | PASS API real, 2 comprobaciones |
| Cierre de sesiones QA | Revocar solo las sesiones creadas por esta ejecución | SignOut local exitoso; 0 sesiones QA restantes | PASS API + SQL; sesión administrativa de Chrome conservada |
| Limpieza | Retirar solo fixtures creados, preservar cuentas oficiales | 0 filas bancarias de prueba, stock 10/reservado 0, 0 ventas/compras/gastos/movimientos, 0 objetos | PASS SQL posterior; cuentas A/B siguen activas |
| Regresión local | Mantener pruebas anteriores sin fallos | 44/44 aprobadas | PASS local; no se repitieron builds sin cambio del código de aplicación |

**API real: 20/20 comprobaciones aprobadas.** El ejecutor usó SDK oficial, clave publicable y sesiones independientes en memoria; no usó service_role ni sesiones extraídas del navegador. El script opt-in `tests/staging-reseller-api.mjs` recibe configuración y credenciales por stdin, fija la identidad de Staging mediante huella, rechaza claves privilegiadas y oculta errores/secretos en salida. Las credenciales no forman parte del repositorio ni de este informe.

La migración `supabase/migrations/20261127164733_qa_restore_commission_detail_execute.sql` coincide con la versión registrada en Staging. Restaura el permiso específico ya previsto en la migración de Operación Comercial V2; no modifica las funciones ni abre sus helpers. Se volvió a consultar el asesor de seguridad tras el cambio; continúa pendiente la revisión funcional completa de las advertencias previas. La conciliación de otras diferencias históricas de Staging sigue pendiente.

No se publican identificadores privados ni evidencia sensible. Las filas de prueba representaron datos bancarios ficticios en la aplicación, sin abrir cuentas financieras ni mover dinero. Las pruebas de desactivación son SQL reversible; no acreditan revocación de un JWT previo en uso.

Pendientes: carga/visualización/eliminación real de imágenes y sus permisos; comisiones con ventas ficticias distintas, liquidación y reintentos; navegación y flujos E2E de los revendedores; cuentas desactivadas con sesión previa; concurrencia y carga representativa; lint y auditoría final. La corrección anterior de galería todavía no se desplegó. Sin cambios de main, producción ni política de fondos negativos.

## Ciclo 02 — banco, comisiones y Storage (continuación, 2026-11-27)

Base recibida: `f7d55e4`. Se agregó primero un PNG sintético de 16 × 16 píxeles, sin datos personales (`101062c`), para pruebas de archivos. Identidad de Staging nuevamente comprobada antes de operar. No se alteraron destinos comerciales.

### Comisiones con datos distintos — SQL reversible

Ejecutor: `review_security`; revisión de evidencia y consulta por el agente principal. Archivo reproducible: `tests/staging-commission.sql`. Se usaron procedimientos desplegados con rol SQL authenticated e identidades simuladas; esto NO sustituye la ejecución por Auth/API o navegador. La provisión de metadatos bancarios ficticios se hizo como operador dentro de la misma transacción, por el permiso faltante detectado antes de esta corrección.

| Escenario | Esperado y obtenido | Estado |
| --- | --- | --- |
| Cálculo y reserva | A: 1 × 150000, comisión 50000; B: 2 × 170000, comisión 140000; físico 10, reservado 3, disponible 7 | PASS SQL |
| Precio bajo mayorista | Precio 99999 rechazado, sin tercera venta | PASS SQL |
| Entrega y repetición | Físico 7, reservado 0; solo 2 ingresos, total 490000 | PASS SQL |
| Aislamiento con ventas presentes | Cada revendedor ve su venta y monto; ID ajeno rechazado en ambos sentidos | PASS SQL |
| Liquidación cruzada inválida | Venta de B rechazada en liquidación de A; sin pago creado | PASS SQL |
| Pagos pendientes | Pagos 50000/140000; A disponible 0 y en liquidación 50000 | PASS SQL |
| Pago y repetición | Solo 2 egresos, total 190000; saldo de caja 300000; no duplicación al reconfirmar | PASS SQL |
| Comprobantes propios | Un comprobante propio por cuenta; ajeno invisible; pagado A 50000/B 140000 | PASS SQL |

ROLLBACK y verificación posterior: stock 10/0/10 y sin ventas, clientes, pagos, bancos ficticios ni movimientos financieros adicionales. Las secuencias pueden avanzar aunque se revierta la transacción. El saldo de caja de la prueba no se presenta como ganancia neta.

### Banco y permisos — API real

Se reprodujo el fallo del formulario: authenticated tenía SELECT pero carecía de INSERT/UPDATE en bank_accounts. Se revisaron políticas, trigger y ausencia de recursión antes de corregirlo. La migración `20261127171841_qa_restore_bank_writes_active_profiles.sql`, aplicada solo a Staging y alineada con su historial, restaura únicamente INSERT/UPDATE y restringe las tres políticas propias al revendedor activo. Mantiene las políticas administrativas, sin conceder DELETE ni acceso anónimo.

Ejecutor: agente principal; revisor de migración y prueba: `review_security`. `tests/staging-bank-api.mjs` recibe credenciales en la primera línea de stdin y comandos de sincronización posteriores; fija Staging, usa clave publicable, memoria y salida filtrada. El operador desactiva/reactiva únicamente el perfil ficticio A entre fases, sin extraer ni reemplazar su token.

| Prueba | Esperado | Obtenido / evidencia |
| --- | --- | --- |
| Dos logins, crear y editar datos propios | Éxito y persistencia correcta | PASS API real |
| Leer/editar/insertar datos ajenos, reasignar propietario | Sin lectura ni cambios cruzados | PASS API real; estado confirmado |
| DELETE propio y operaciones anónimas | Denegados | PASS API real |
| Token existente tras desactivar A | Sin lectura, edición ni inserción propia; B sigue operativa | PASS API real |
| Reactivar A sin renovar su token | Lectura y edición propias recuperadas; datos previos intactos | PASS API real |

**26/26 comprobaciones API aprobadas.** El primer intento del ejecutor se detuvo porque exigía exclusivamente el código RLS para una inserción ajena; el trigger existente la rechazó antes. Se verificó el texto exacto del guard, se ajustó la expectativa a los dos rechazos legítimos y se limpiaron sus fixtures antes de la ejecución completa. No se modificó el servidor para cambiar ese rechazo.

La prueba acredita actualización inmediata de la autorización de datos, no revocación de Auth. Las sesiones usadas se cerraron. No se certifica inmutabilidad de todos los campos de auditoría de la fila.

### Archivos y regresión

- **8/8 comprobaciones de Storage por API real** (`tests/staging-storage-api.mjs`): dos logins y seis intentos de subir PNG válido (A, B y anónimo en ambos buckets), todos rechazados con 403. La ejecución final usa carpetas legítimas main/categories. No se crearon objetos; sesiones cerradas.
- La carga/visualización/eliminación positiva por administrador sigue pendiente. El PNG se visualizó desde GitHub y el propietario proporcionó su ruta local. Se abrió el selector real de imagen principal, pero la extensión de Chrome rechazó setFiles porque falta Allow access to file URLs. No se cambió ese permiso; se verificó placeholder original, main_image_url nulo y cero objetos tras el intento. La descarga automática previa también había fallado.
- Sigue pendiente conciliar el borrado administrativo de product-images y la limpieza de archivos huérfanos en flujos de producto/cancelación. No se crearon políticas de Storage adicionales sin prueba positiva.
- Se corrigió el guard de limpieza de retail-assets para aceptar únicamente origen, bucket y carpeta propios, rechazando rutas ajenas o con traversal. **8 pruebas nuevas locales**, ejecutando el API real con transporte simulado; no equivalen a borrado real de Storage.
- Se agregó configuración ESLint 9 y dependencia explícita fijada; corregidos 16 errores existentes sin desactivar reglas. **Lint: 0 errores, 16 advertencias de hooks aún visibles**. No se cambiaron hooks en esta pasada.
- **Regresión local: 52/52 aprobadas.** Ambas compilaciones aprobadas; build administrativo repetido tras el guard de archivos. Salidas generadas no incluidas en Git. Ejecutor de código/configuración: `frontend_qa`; revisión del diff por el agente principal.

### Muestra acotada de lecturas

`tests/staging-read-load.mjs` limita el destino a Staging y solo consulta el catálogo anónimo. Datos: un producto ficticio; 3 peticiones simultáneas. Tiempos de API medidos desde el ejecutor, incluyendo red:

| Muestra | Consultas medidas | Calentamiento separado | Errores | p50 | p95 |
| --- | --- | --- | --- | --- | --- |
| Inicial | 12 | 0 | 0 | 126 ms | 7640 ms |
| Posterior | 12 | 3 | 0 | 118 ms | 6274 ms |

Una ejecución directa de EXPLAIN ANALYZE del catálogo registró 2,617 ms de ejecución y 0,068 ms de planificación. No alcanza para atribuir los picos de API a una capa específica. Investigar latencia de cola/red/servicio; no aprobar rendimiento ni extrapolar capacidad a miles de usuarios con esta muestra. No se probó todavía concurrencia de escrituras o últimas unidades.

### Estado al limpiar y pendientes

Verificación final: físico 10, reservado 0, disponible 10; ambas cuentas QA activas; 0 sesiones QA, bancos ficticios, ventas, clientes, lotes/pagos de comisión, movimientos financieros y objetos de Storage. Se preservó el movimiento inicial de inventario preexistente.

Pendientes: permiso de archivos de la extensión para prueba positiva de imágenes, archivos huérfanos/borrado administrativo, sesiones web de revendedores y flujos E2E, ciclo de comisiones por API/navegador, concurrencia de escrituras, carga representativa y análisis de latencia, advertencias de hooks y auditoría final. Las correcciones frontend no se desplegaron; solo la migración bancaria se aplicó a Staging. Main, producción y política comercial de fondos negativos intactos.


## Ciclo 02 — imágenes reales desde Chrome (2026-11-27)

Base de código: `fa27e46`. Ejecutor: agente principal. Proyecto Staging comprobado nuevamente por su identidad y estado saludable. El propietario habilitó el acceso de la extensión a archivos locales; el selector pudo usar el PNG sintético versionado. No se desplegaron cambios de frontend. `review_security` revisó la coherencia de esta evidencia narrada; no observó el navegador de forma independiente.

| Prueba | Esperado | Obtenido | Estado / evidencia |
| --- | --- | --- | --- |
| Selección de PNG principal | Vista previa válida | Imagen completa de 16 × 16 píxeles desde el archivo local | PASS navegador |
| Guardar producto y cargar imagen pública | Persistencia y lectura pública | Imagen completa 16 × 16 en lista administrativa y catálogo público, incluida URL de transformación de imagen | PASS navegador; URL del bucket de Staging |
| Retirar imagen principal | Restaurar referencia original | Guardado sin imagen; main_image_url nulo y catálogo con placeholder | PASS navegador + SQL |
| Limpieza automática de imagen de producto | Archivo retirado al quitar referencia | El PNG permaneció en Storage | FALLA funcional observada; limpiado mediante Dashboard oficial |
| Categoría ficticia con imagen | Carga y persistencia | Creada; tras cerrar y reabrir el editor, la imagen pública seguía completa en 16 × 16 | PASS navegador; bucket retail-assets |
| Quitar imagen y guardar categoría | Referencia y objeto retirados | Mensaje de actualización exitosa, image_url nulo y objeto ausente en SQL | PASS navegador + SQL; código desplegado existente |
| Borrar categoría ficticia desde interfaz | Retirar solo el fixture | El diálogo nativo de confirmación bloqueó el control de Chrome; no se completó la operación | BLOQUEADO por control de navegador; no acredita fallo del servidor |

El PNG de producto y el marcador de carpeta vacío agregado por el Dashboard se retiraron con la API oficial de Storage a través de su interfaz. Verificación posterior: **0 objetos en Storage**. No se borraron metadatos de storage.objects mediante SQL. La prueba confirma cargas administrativas positivas en ambos buckets; no certifica galerías, banners, límites MIME/tamaño ni el guard nuevo de limpieza, que sigue sin desplegarse.

**Limpieza pendiente:** quedó únicamente el registro de la categoría ficticia `QA C02 imagen temporal` (slug `qa-c02-imagen-temporal`), sin imagen ni productos asociados. Los intentos de limpieza SQL solicitaban confirmación y no se ejecutaron; la fila sigue presente. No declarar limpieza total hasta verificar su retiro. Stock físico 10, reservado 0, disponible 10; producto nuevamente sin imagen. La edición actualiza su marca temporal normal.

La limitación anterior del selector de archivos está resuelta. Sigue pendiente la limpieza automática de productos, el borrado E2E de categoría, las sesiones web de revendedores y comisiones por API/navegador, concurrencia, carga representativa y auditoría integral. Main, producción y política comercial de fondos negativos permanecen sin cambios.


## Cierre de limpieza de imágenes — 2026-11-27

El propietario confirmó el borrado manual de la categoría ficticia desde Chrome. El agente principal verificó después mediante SQL de solo lectura: 0 categorías (incluido el slug de prueba), 0 objetos de Storage, producto sin imagen principal, stock físico 10 / reservado 0 / disponible 10; 0 ventas, clientes, bancos y movimientos financieros; ambos perfiles QA activos. Queda cerrado el residuo indicado en la entrada anterior. Esto acredita el resultado tras intervención manual, no la automatización del diálogo de confirmación.


## Imagen principal — corrección preparada en código QA (2026-11-27)

El fallo observado en la prueba anterior motivó una corrección acotada al retiro o reemplazo de la imagen principal. Implementación: `frontend_qa`; revisión independiente de fuente y pruebas: `review_security`; integración y documentación: agente principal.

- El API lee la referencia anterior cuando se cambia la imagen, guarda el producto y completa las operaciones de galería antes de intentar retirar el archivo anterior. Si el campo de imagen se omite, se conserva.
- Solo se considera para borrado una URL pública canónica del bucket y carpeta propios, verificada contra la URL generada por el SDK. URLs externas, otros buckets/carpetas, referencias ambiguas o rutas normalizadas se conservan.
- Antes de retirar el archivo se comprueban referencias principales y de galería en páginas ordenadas; se usan recuentos exactos para detectar resultados truncados o incompletos. Los alias públicos reconocidos de un mismo objeto se conservan.
- Si falla la lectura o limpieza, o Storage devuelve una lista vacía sin confirmar el archivo retirado, el resultado incluye una advertencia segura de que el producto ya está guardado. El formulario muestra esa advertencia después de guardar los otros detalles y evita presentar el caso como un guardado fallido que deba repetirse.

**Límite de despliegue:** el código no se desplegó. La política actual de Storage sigue sin permitir DELETE administrativo para product-images; no se modificaron permisos. Por ello no se acredita aún el borrado positivo del producto con esta implementación.

La propuesta exploratoria `docs/qa/product-main-image-cleanup-policy.proposed.sql` no está en las migraciones ni se aplicó. Sus **20/20 casos de expresión SQL de solo lectura** coinciden con lo esperado; no son pruebas de RLS desplegado, autenticación ni API. La propuesta puede conservar demasiados archivos si existe una URL desconocida y no resuelve asignaciones concurrentes de referencias. No se recomienda aplicarla automáticamente. Hace falta acordar el contrato de referencias y la sincronización antes de habilitar el borrado.

Siguen fuera de alcance la limpieza general de galerías, archivos subidos cuando falla el guardado, cancelaciones y eliminación completa del producto. No se promete atomicidad entre base de datos y Storage ni reconocimiento de redirecciones o mapeos CDN arbitrarios. La limpieza manual confirmada al inicio de esta continuación permanece cerrada. Sin cambios de base de datos, permisos, main, producción o política de saldos negativos en esta pasada.


Validación final de esta corrección: **13/13 pruebas nuevas** del API con transporte simulado (cambio y retiro, fallo al guardar, campo omitido, candidatos ajenos/ambiguos, referencias compartidas y alias, paginación >500, límite del servidor de 100 filas, recuento ausente, fallos de lectura y respuesta vacía/error de borrado). `review_security` repitió estas 13 pruebas y aprobó el alcance de fuente; la ampliación de orígenes solo conserva más referencias, sin ampliar candidatos de borrado. **Regresión local 65/65**, lint **0 errores / 16 advertencias de hooks previas**, build administrativo aprobado (2,35 s; salida temporal fuera de Git). La tienda minorista no importa estos módulos; no se repitió su build. Diff sin errores de formato. Estas verificaciones locales no sustituyen el flujo desplegado.

## Ciclo 02 · 29 de noviembre de 2026 · Borrado de imagen principal en Staging

**Aprobado en Staging para reemplazar y quitar la imagen principal.** La rama QA partió de `d7cea05`. El despliegue manual del panel pasó de `fe9ef6c` a `e5c0946`. Se verificaron el proyecto de alojamiento, su dominio, el commit servido y el origen de Storage. La migración registrada es `20261129221252_qa_retire_product_main_images.sql`.

El formulario guarda el cambio de imagen solo si la referencia que vio el administrador al abrir la ficha sigue vigente. PostgreSQL serializa por archivo las nuevas referencias y el retiro. Cuenta las referencias principales y de galería, categoría, ambas imágenes de banner, miniatura de ayuda y comprobante de comisión. La API de Storage elimina los bytes después del retiro confirmado en la base.

| Prueba y entorno | Esperado | Observado |
| --- | --- | --- |
| Regresión local | Suite y compilaciones aprobadas | 67/67 pruebas. Compilaron admin y tienda. Lint con 0 errores y 16 advertencias previas. |
| Instalación en Staging | Incorporar la imagen preexistente | Ensayo de migración y prueba SQL con ROLLBACK verificado. La instalación definitiva reconoció la foto con una referencia. Se repitió la regresión SQL reversible tras la instalación. |
| Permisos, alias y reintentos, identidades SQL simuladas | Conservar archivos compartidos y restringir el retiro | Se protegió un alias transformado de galería; se rechazaron el retiro por revendedor y la reasignación de una clave retirada. Repetir la preparación fue seguro. Anónimo carecía de permiso para invocarla. |
| PNG desde Chrome, verificado en SQL | Cargar y mostrar una foto, reemplazarla y retirar la anterior | Carga inicial con el formulario previo al despliegue. El panel corregido abrió esa imagen de 16 px y la reemplazó con una carga nueva. La lista mostró la nueva foto de 16 px. Quedaron 0 objetos con la clave anterior, 1 con la nueva y la referencia correcta en el producto. |
| Dos editores web | Rechazar la edición atrasada | Tras el reemplazo desde la primera pestaña, la segunda intentó quitar la foto original. El formulario pidió recargar y la foto ganadora siguió asociada y presente en Storage. |
| Archivo compartido por dos productos, Chrome + SQL | Conservarlo hasta que se quite la última referencia | Al quitarlo del primer producto desde el formulario, el segundo conservó su foto, con 1 referencia y 1 objeto. Tras quitarla del segundo producto, ambas referencias eran nulas y el bucket estaba vacío. |
| Dos conexiones PostgreSQL simultáneas de Staging | Resolver correctamente ambos órdenes | Un bloqueo testigo confirmó que las transacciones se solapaban. La referencia de galería que llegó primero produjo `shared`. El retiro que llegó primero rechazó la asignación tardía. Clave sintética sin archivo físico. |
| Limpieza en Staging | Restituir el producto inicial y retirar los fixtures | 1 producto original sin foto, stock físico/reservado/disponible 10/0/10, 0 ventas, 0 filas de galería y 0 objetos de Storage. Se retiraron el producto temporal, su SKU y la clave simulada. Permanecen las dos marcas de retiro de los PNG borrados, que impiden reutilizar sus claves. |

**Responsables.** `frontend` implementó el guardado y las regresiones. `database` implementó la migración y probó los permisos y la concurrencia en PostgreSQL 17 local. `review` revisó independientemente el código y el SQL, repitió las 67 pruebas de Node y aprobó la instalación en Staging. El agente principal ejecutó las regresiones, los builds, el despliegue y las verificaciones de navegador, SQL y Storage en Staging.

**Límites.** Una carga que pierde la carrera antes de asociarse al producto puede dejar un archivo nuevo sin referencia. Una interrupción entre el retiro y el borrado físico puede requerir reintentar la eliminación. El contrato reconoce rutas de Storage; una redirección externa que reescribe toda la ruta queda fuera de ese contrato. La limpieza general de galerías y banners y las demás pruebas del Ciclo 02 siguen pendientes.

## Ciclo 02 · 29 de noviembre de 2026 · Revendedores A/B y reintento de entrega

Staging verificado en `e5c0946`, con la rama QA recibida en `549f72e`. Al inicio había dos perfiles QA activos, 0 ventas, 0 movimientos de caja y 1 movimiento de inventario previo. Se prepararon dos ventas confirmadas con los procedimientos comerciales, un producto y una caja exclusivos de esta prueba. El alta de datos se hizo por SQL. El cambio a «En camino», la entrega y el reintento se hicieron desde la web administrativa.

| Escenario | Esperado | Observado |
| --- | --- | --- |
| Entregar A con las 3 unidades físicas reservadas (1 de A y 2 de B) | Consumir la unidad reservada de A y cobrarla | **FALLA en la web.** El tablero mostró un error de stock. En una transacción de diagnóstico revertida, el mismo procedimiento produjo SQLSTATE 23514 en la restricción de stock disponible. Se mantuvieron ambas ventas en camino, stock 3/3/0 y 0 ingresos; el único movimiento del producto era la apertura. |
| Entrega válida de A y repetición desde una pestaña que aún mostraba «En camino» | Un solo cobro y una sola salida | Tras añadir 3 unidades al producto ficticio, ambos clics recibieron «Pedido actualizado». Antes y después del segundo envío se verificaron los mismos valores: 1 ingreso de ₲150.000, 1 movimiento de −1 y 1 evento de entrega para A; stock físico 5, reservado 2. |
| Entrega válida y repetición de B | Un solo cobro y una sola salida | Ambas pestañas llegaron a «Entregado 2». Para B quedaron 1 ingreso de ₲340.000, 1 movimiento de −2 y 1 evento de entrega. Total de los dos pedidos: ₲490.000, 3 unidades despachadas y stock de prueba 3/0/3. |
| Entregas de domingo | Quedar fuera de la comisión disponible | La web administrativa mostró el aviso de 2 entregas en domingo, disponible ₲0 para ambos y 0 lotes. |
| Aislamiento con comisiones disponibles, SQL con identidades simuladas | Cada identidad recibe una sola venta y su propia comisión | Después de la prueba dominical se fechó **solo la entrega de los dos pedidos ficticios** en sábado. A obtuvo únicamente PED-000008 y ₲50.000; B únicamente PED-000009 y ₲140.000. Coincidieron lista de ventas, lista de comisiones y saldo. |
| Panel web autenticado de A y B | Repetir las dos lecturas con sus propias sesiones | **Pendiente de inicio de sesión interactivo.** La evidencia SQL anterior no acredita lo que ve cada revendedor en su navegador. |
| Limpieza y regresión | Retirar exclusivamente los fixtures tras la prueba web | El guion de limpieza completó el ensayo con ROLLBACK. Los fixtures se conservan en Staging para las sesiones A/B; al cierre se debe ejecutar y verificar la limpieza definitiva. Regresión local 67/67. |

**Reproducción.** Los guiones optativos `tests/staging-c02-reseller-web-{setup,saturday,cleanup}.sql` comprueban las identidades de los fixtures y usan transacciones. El ensayo de alta con ROLLBACK y el alta definitiva pueden avanzar la secuencia de números de venta. La entrada adicional de 3 unidades se hizo sobre el producto exclusivo con el motivo `C02-WEB-AB retry buffer`. El ajuste de fecha es preparación de datos de prueba y conserva los tiempos de cobro y de inventario. Esta pasada prueba el reintento de la entrega existente; no evalúa el reenvío del alta de una venta ni realiza pagos de comisiones.

**Autoría.** El agente principal ejecutó las pruebas web y las consultas de verificación. `database` preparó los guiones y revisó la relación entre reservas y stock disponible. `frontend` revisó las rutas y las acciones de la interfaz. `review` contrastó los guiones y la evidencia de forma independiente. Esa revisión no observó el navegador.

## 29 de noviembre de 2026 · Rediseño del portal de reventa y administración

La versión `5cdbc1b` incorpora la portada, el catálogo, las fichas, los materiales de publicación y la navegación de ambos paneles en la rama QA. El portal conserva el acceso por rol. Los guardados se almacenan por navegador y contienen únicamente identificadores de productos.

| Prueba | Esperado | Resultado y evidencia |
| --- | --- | --- |
| Catálogo y ficha en Chrome | Encontrar por nombre sin tildes, combinar filtros, ordenar, abrir fotos y regresar a la selección | Aprobado con productos ficticios. Se comprobó la persistencia al recargar, quitar un guardado y la sincronización entre dos pestañas. |
| Material para publicar | Copiar el título y el precio sugerido del producto elegido | Aprobado con el portapapeles real de Chrome. El precio sugerido de 13.000 Gs. estaba presente y el mayorista de 10.000 Gs. quedó fuera. También pasaron el precio ausente, la copia manual y el reintento tras un error al cargar. |
| Cuenta y panel del revendedor | Acceder a la recuperación, reconocer un enlace vencido y pasar de pedidos a ventas | Aprobado con un servicio simulado. La prueba de las dos sesiones personales de Staging sigue documentada en la sección anterior. |
| Administración | Abrir la búsqueda por teclado, elegir un resultado y trabajar con pedidos en móvil | Aprobado. La búsqueda descartó una respuesta atrasada. Se verificaron el foco y Escape, el filtro de Operación de hoy, la transición del pedido elegido y el guardado de una meta con datos ficticios. |
| Tamaños de pantalla | Mantener accesibles los controles y evitar desbordes horizontales | Aprobado en los recorridos medidos a 320, 390, 768, 1366 y 1440 px. |
| Regresión y compilación | Conservar pruebas y generar ambas aplicaciones | 72 de 72 pruebas Node aprobadas. Compilaron el portal y la tienda minorista. ESLint informó 0 errores y 16 advertencias de hooks preexistentes. |
| Entrega | Ver el resultado y poder navegar sin operar sobre la tienda comercial | Rama QA actualizada en GitHub. Se recorrieron las dos vistas locales, incluida la búsqueda del admin. El servicio de Vercel rechazó el destino explícito `preview`. La revisión automática rechazó el envío sin destino por posible uso del entorno de producción. No se creó un despliegue remoto. |

**Ejecución y revisión.** El agente principal implementó la portada, las páginas de apoyo, los materiales y el panel de reventa. `frontend` implementó el catálogo y la ficha. `database` implementó la interfaz administrativa. `review` ejecutó 25 grupos de comprobaciones independientes en Chrome con datos ficticios. Las pruebas de navegador reproducibles de catálogo y admin están en `tests/reseller-catalog-browser.mjs` y `tests/admin-workspace-browser.mjs`.

**Imagen de portada.** La escena de las cajas es una ilustración fotográfica generada con ImageGen. Las dos versiones WebP se sirven desde `src/assets/despacho-640.webp` y `src/assets/despacho-1280.webp`.

<details>
<summary>Prompt de la imagen de portada</summary>

Photorealistic editorial still life for the Camaraza Store reseller homepage. Landscape 3:2 photograph, close low angle of three kraft corrugated shipping boxes at a small Paraguayan merchant's packing bench. Large front box in crisp focus with a single strip of matte vermilion packing tape printed in plain ivory condensed bold uppercase letters reading exactly CAMARAZA, once across the front face. Side of rough torn tape, gently imperfect folded cardboard, authentic cardboard grain. Other boxes crop in naturally. Rich dark olive wall behind, warm natural daylight from the left casting one distinct angled shadow. A subtle workaday scene photographed on 35mm, light grain; spare, striking, warm. No people, extra labels, graphic overlays, watermark or added text. Center the frontal branded parcel so the image works at square and landscape crops.

</details>

## 29 de noviembre de 2026 · Publicación del rediseño en Staging

Se desplegó manualmente el commit `a791f84` con el destino explícito `staging` de Vercel. Es la interfaz revisada en `5cdbc1b` con su informe. Se comprobó el proyecto dedicado, la base de QA incluida en el JavaScript compilado y el estado `READY` antes de asignar el dominio habitual de Staging. Se verificó la asignación por ID después del cambio.

| Comprobación | Esperado | Observado |
| --- | --- | --- |
| Catálogo, Chrome autorizado con vista de 390 × 844 | Cargar productos de QA y abrir filtros | Aprobado. Se mostraron dos productos de prueba y se abrieron los controles de categoría y stock. El contenido cabía en el ancho disponible. |
| Admin, Chrome con sesión administrativa de QA y la misma vista | Abrir el resumen y navegar desde el menú móvil | Aprobado. El resumen mostró sus indicadores y el menú abrió la navegación con el acceso a Operación de hoy. Se cerró el menú sin modificar pedidos. |
| Entrada desde un navegador nuevo | Respetar el acceso protegido de Vercel | Aprobado. El navegador llegó al ingreso de Vercel. Para probar desde otro dispositivo se requiere una cuenta autorizada en el proyecto. |

El agente principal ejecutó el despliegue y las pruebas. `review` corroboró de forma independiente el proyecto, la rama, el commit y el destino de Vercel. La publicación se limitó al proyecto y al dominio de Staging.


## Ciclo 02 · 30 de noviembre de 2026 · Entregas reservadas y sesiones reales A/B

**Dos correcciones aplicadas exclusivamente a la base de Staging; Auth/API real 22/22 aprobado.** Se recibió la rama QA en `0c28387`, posterior al último commit informado en esta conversación. El informe y el historial de Staging ya registraban el cierre de imágenes del día anterior; no se rehízo esa migración ni se volvió a atribuir su prueba de navegador a esta ejecución.

El dominio de Staging servía `df46ba1`, una versión posterior de la interfaz. El JavaScript servido se comprobó contra el origen de la base autorizada. Esta pasada conserva ese despliegue: no reemplaza la interfaz por un commit anterior ni modifica main o los proyectos comerciales. La sesión de ejecución local no inició; las comprobaciones Node se ejecutaron en un sandbox temporal del proyecto dedicado de Staging.

### Entrega cuando todo el stock está reservado

Migración aplicada e historial alineado: `20261130071100_qa_consume_reserved_stock_before_delivery_decrement.sql`. Se cambia únicamente el orden del consumo de la reserva y el decremento físico, dentro de la misma transacción y conservando el bloqueo del producto. No se relajan restricciones ni se cambian permisos o cobros.

| Comprobación | Esperado | Resultado |
| --- | --- | --- |
| Reproducción anterior con 3 físicas / 3 reservadas / 0 disponibles | Identificar el fallo observado en la web anterior | FALLA reproducida: SQLSTATE 23514 al descontar la unidad antes de liberar su reserva; transacción revertida |
| Entrega A de 1 unidad | Preservar las 2 unidades de B y registrar un cobro | PASS SQL: 2/2/0; reserva A consumida, B activa; un ingreso de 150000 |
| Entrega B de 2 unidades | Consumir exactamente las restantes | PASS SQL: 0/0/0; dos egresos de inventario, suma -3; dos ingresos, suma 490000 |
| Reintentar ambas entregas | Conservar stock y los mismos movimientos y eventos | PASS SQL, comparados también sus identificadores dentro de la transacción |
| Retiro manual de stock reservado, tercera reserva y operación por revendedor | Rechazar sin efectos parciales | PASS SQL |

`tests/staging-reserved-delivery.sql`: **7/7 grupos aprobados**, ejecutados nuevamente desde el archivo final. Rol authenticated efectivo con identidades SQL simuladas; no se presenta como Auth o navegador. Todos los datos ficticios de este guion hicieron ROLLBACK. Las secuencias de ventas pueden avanzar.

### Lectura de ventas sin ficha de cliente

Se detectó mediante Auth real que `get_my_sales` devolvía cero filas para las dos ventas ficticias preexistentes, aunque sus propietarios y comisiones eran correctos. Ambas tenían customer_id nulo, permitido en una venta de retiro sin WhatsApp. La consulta anterior exigía un cliente mediante INNER JOIN.

Migración aplicada: `20261130082532_qa_preserve_sales_without_customer_row.sql`. Se conserva la venta propia con LEFT JOIN y se usa el snapshot cuando falta el cliente. El teléfono permanece enmascarado o nulo. Se mantienen rol activo, propiedad, firma, filtros, límites y concesiones.

`tests/staging-sales-without-customer.sql`: fallo anterior reproducido y **7/7 grupos SQL posteriores aprobados**. Cubren snapshot sin teléfono, snapshot con teléfono enmascarado, cliente vinculado, aislamiento A/B, rechazo de administrador y ausencia de identidad. Se reforzaron las expectativas nulas con IS DISTINCT FROM. El primer ensayo posterior intentaba invocar directamente un helper privado y recibió 42501; se corrigió el guion para comprobar los ítems proyectados y la ausencia de permiso directo, sin ampliar permisos del servidor.

**Distinción de interfaz:** las pantallas recientes usan `get_my_operation_sales_v2`, que ya contempla clientes nulos. El fallo se atribuye al endpoint anterior; no se declara un fallo observado en esas pantallas.

### Auth/API real con ventas pobladas

`tests/staging-reseller-populated-api.mjs`: **22/22 comprobaciones aprobadas**, con clave publicable, credenciales por stdin, sesiones independientes en memoria y salida filtrada.

- A y B iniciaron sesión y getUser validó identidades distintas y perfiles activos.
- Cada uno recibió una sola venta propia: A de 1 unidad con comisión 50000; B de 2 unidades con comisión 140000.
- Coincidieron la lista y el detalle del endpoint usado por la interfaz, la lista anterior corregida, el detalle de comisiones y el saldo disponible.
- El detalle de una venta ajena devolvió cero filas; la consulta directa de esa venta quedó oculta. La comisión ajena y la operación administrativa se rechazaron con los errores esperados.
- SignOut local completado; consulta posterior confirmó **0 sesiones QA**.

Esto acredita Auth y API, no recorridos web autenticados ni pagos o liquidaciones de comisiones. Se preservaron las fechas sintéticas de los fixtures previos; no son entregas históricas ejecutadas por esta pasada.

### Revisión, regresión y cierre

`delivery_fix` preparó las dos migraciones y las regresiones. `delivery_review` revisó independientemente SQL, permisos, bloqueos y pruebas, y repitió **72/72 pruebas Node** de la rama QA. El agente principal reprodujo los fallos, aplicó las migraciones, ejecutó las regresiones SQL y las sesiones Auth/API. La revisión no observó un navegador. Los helpers conservaron su ACL y search_path; no se otorgaron permisos nuevos.

Regresión Node del agente principal: **72/72**. Lint: **0 errores y 16 advertencias de hooks previas**. No hubo cambios de código de interfaz en esta pasada ni se requirió un despliegue de frontend. Los avisos previos del asesor y la auditoría integral permanecen pendientes. La instalación de dependencias informó 10 avisos de vulnerabilidad (1 moderado y 9 altos), aún sin clasificar para el uso de la aplicación; no se ejecutó una actualización automática.

**Estado posterior:** cero productos y cuentas de los nuevos fixtures de esta pasada, cero clientes nuevos, cero objetos de Storage y cero sesiones QA. El producto original conserva 10/0/10. Se preservaron el producto ficticio previo C02 WEB AB (3/0/3) y sus dos ventas, preparados en la continuación anterior para los recorridos web; no se declara limpieza total de aquel ciclo.

**Pendientes concretos:** Chrome no estuvo disponible desde el contexto actual de ChatGPT; no se repitieron recorridos web A/B ni las entregas corregidas desde la interfaz. La carrera de dos conexiones se preparó y revisó, pero no se ejecutó: el ensayo previo de limpieza no devolvió un resultado verificable y no se iniciaron sus fixtures persistentes. Siguen pendientes concurrencia real, liquidación por API/navegador, carga representativa, limpieza de los fixtures web previos y auditoría final. Main, producción y política de caja negativa sin cambios.
