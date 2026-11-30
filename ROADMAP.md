# Roadmap de QA — Camaraza Store 3.0

## Etapa 1: preparación y control
- [x] Esquema de prueba restaurado y verificación estructural previa.
- [x] Compilación web de prueba y control de acceso.
- [x] Inicio de sesión administrativo de prueba comprobado.
- [x] Venta directa V2, reserva, cobro, reintento y devolución probados transaccionalmente.
- [x] Revisar configuración de almacenamiento y crear contenedores de imágenes usando el servicio oficial (2026-11-27; prueba de objetos pendiente).
- [ ] Completar matriz de permisos por operación y pruebas de separación de roles.

## Etapa 2: flujos de extremo a extremo
- [x] Crear dos revendedores ficticios por el flujo oficial y confirmar aislamiento por API real (2026-11-27; E2E UI y ventas de comisión aún pendientes).
- Crear y editar producto, cargar imágenes, alta de cliente, compra, venta, caja, comisión, devolución, reportes y cierre de sesión.
- Probar concurrencia: últimas unidades, doble envío, cobro repetido, edición desactualizada.
- Verificar ambos entornos web (admin/reventa y minorista) sin contactar números reales.

## Etapa 3: calidad y rendimiento
- Automatizar pruebas de API y navegador en entorno autorizado, con fixtures exclusivamente ficticios.
- Verificar compilación y lint; capturar tiempos p50/p95, planes de consultas y pruebas con volúmenes representativos.
- Corregir defectos prioritarios, repetir regresiones y obtener revisión independiente.

## Etapa 4: revisión de entrega
- Documentar rollback, backup, migraciones y criterios de aceptación.
- No autorizar producción hasta que todos los bloqueos relevantes estén cerrados y exista autorización específica.

## Progreso ciclo 02
- [x] Compra, ingreso y pago con reintento secuencial.
- [x] Controles de stock negativo y reservado.
- [x] Gasto, anulación, transferencia y cierre de caja.
- [ ] Validar política de fondos disponibles.
- [ ] Repetir flujos desde navegador, con cuentas QA y concurrencia real.

## Continuación 2026-11-27
- [x] Comisión, liquidación y reintentos con ventas diferentes, SQL reversible.
- [x] Permisos de banco conciliados y restringidos a propietarios activos.
- [x] Banco con Auth/API real, separación entre revendedores y sesión existente durante desactivación.
- [x] Negativas de carga en ambos buckets por API real.
- [x] Lint operativo y regresión local ampliada a 52 pruebas.
- [x] Muestra pequeña de lecturas concurrentes; sin aprobación de rendimiento.
- [ ] Carga positiva y limpieza de imágenes en UI, ciclo E2E/API de comisiones y últimas unidades concurrentes.
- [ ] Investigar picos de latencia y probar volumen representativo.


## Imágenes — avance 2026-11-27
- [x] Carga administrativa positiva en ambos buckets y lectura pública del PNG ficticio.
- [x] Retirar imagen retail guardada y comprobar borrado de su archivo.
- [x] Cerrar limpieza del registro ficticio de categoría: borrado manual por propietario y ausencia verificada por SQL.
- [x] Validar reemplazo y retiro de imágenes principales en Staging, incluido el uso compartido y la edición concurrente (2026-11-29).
- [ ] Validar el ciclo completo de carga y limpieza de galerías y banners.

## Avance 2026-11-30
- [x] Entrega reservada corregida y lectura de ventas sin ficha de cliente verificada.
- [x] Sesiones Auth/API A/B con ventas y comisiones presentes, aislamiento y permisos negativos.
- [ ] Repetir los recorridos web y las entregas corregidas desde una sesión Chrome conectada.
- [ ] Concurrencia real, liquidaciones y carga; no acreditadas por la regresión SQL secuencial.
