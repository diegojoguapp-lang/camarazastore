# Facturación en Camaraza

## Ensayo sin ventas reales

En **Finanzas → Facturación → Probar con un ejemplo**, elegí Cliente final, Mayorista o Reventa. Usá los datos ficticios incluidos, simulá e imprimí o guardá en PDF. Al cerrar se descarta el ejemplo. El total de 220.000 Gs. ya incluye los 15.000 Gs. de IVA estimado. La impresión muestra la advertencia de prueba y no tiene valor fiscal.

## Preparación de datos

- En **Emisor**, administración registra un local con su establecimiento y punto de expedición. No ingreses contraseñas ni archivos de firma en estos campos.
- En **IVA por producto**, seleccioná artículos y asigná la tasa confirmada con el contador. Se puede volver a dejar sin definir. El envío aparece por separado si fue cobrado. Si una línea no tiene tasa, elegila para la prueba. Los importes de venta se conservan.
- En **Ventas web**, abrí un pedido confirmado del equipo y guardá los datos de facturación. Se pide cédula o RUC con su dígito y el nombre o razón social. El correo es opcional. La validación comprueba el formato. La búsqueda de administración consulta únicamente datos guardados en Camaraza.
- En **Caja**, marcá la opción de preparar una prueba al cobrar, o abrí un ticket propio. En administración también se puede abrir la venta. Para repetir una impresión, abrí el mismo comprobante. No repitas el cobro.
- En **Reventa**, verificá destinatario e importe. La prueba usa el total abonado, incluido el envío, sin descontar comisiones. Revisá con el contador a quién corresponde facturar en cada modalidad antes de habilitar la emisión.
- El listado toma el mes de cobro en Paraguay. Las pruebas hechas sobre ventas cobradas quedan guardadas, con los datos vigentes al simular. El sistema conserva una por venta y permite a administración registrar una anulación o una nota de crédito total de prueba con motivo. Los ajustes se excluyen de los totales vigentes. El CSV es para control interno.

Las pruebas no cobran, devuelven dinero, cambian el inventario ni generan asientos. Una devolución de mercadería se gestiona en el circuito comercial. El ticket habitual y el ensayo son documentos distintos.

## Verificación técnica antes de la integración

El diagnóstico en `scripts/sifen-prueba.mjs` ejecuta únicamente una consulta de RUC por SOAP con certificado cliente al ambiente de prueba. No se ejecuta desde el navegador. No tiene acceso a ventas ni al entorno fiscal de producción.

Configurá las variables en un proceso privado del servidor, sin prefijo VITE ni archivos del proyecto. `SIFEN_TEST_PFX` es la ruta absoluta al PKCS#12 fuera del repositorio, `SIFEN_TEST_PASSWORD` su contraseña, `SIFEN_TEST_RUC` un RUC de prueba sin dígito verificador y `SIFEN_TEST_ID` el siguiente número secuencial de la consulta (hasta 15 dígitos). Ejecutá `node scripts/sifen-prueba.mjs`. La salida se limita al resultado de la consulta. El código 0502 indica una coincidencia de RUC, no la aprobación de una factura.

Antes de emitir hacen falta la habilitación, los datos tributarios y el certificado correspondientes. Queda integrar el armado del XML de cada documento, firma, validación, numeración, envío y seguimiento, almacenamiento del resultado, KuDE con QR y eventos fiscales. Verificar los esquemas y notas técnicas vigentes y probar los rechazos, cortes, reintentos y duplicados antes de activar el circuito fiscal. Las pruebas guardadas nunca deben convertirse automáticamente en emisiones.

Referencia técnica para la consulta de RUC, [Manual técnico de la DNIT, versión 150, secciones 8 y 9.6](https://www.dnit.gov.py/documents/20123/420592/Manual%2BT%C3%A9cnico%2BVersi%C3%B3n%2B150.pdf/e706f7c7-6d93-21d4-b45b-5d22d07b2d22?t=1687362295907.pdf).
