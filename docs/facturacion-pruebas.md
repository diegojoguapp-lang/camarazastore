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

## e-Kuatia en el panel

En **Finanzas → Facturación → e-Kuatia** podés tocar **Probar XML con un ejemplo** aun sin certificado ni datos del local. El borrador usa el número simulado 0000001. Se genera en ese dispositivo, sin reservar un número ni transmitir el archivo. Usá **Emisor** para ingresar los datos de la unipersonal y **Datos del local** para registrar teléfono, número de casa, departamento, ciudad y actividad según la constancia. La fecha de inicio del timbrado de prueba se puede agregar después. Si otra persona guardó mientras estabas editando, volvé a abrir la pestaña y revisá sus cambios.

Para revisar una operación en particular, elegí **Comprobantes → venta entregada y cobrada → Revisar para e-Kuatia**. Si faltan datos del comprador, usá el formulario de facturación de la venta. Indicá la modalidad de venta y, si tiene RUC, el tipo de contribuyente. Para reventa hay que confirmar el destinatario y el monto. Podés completar el IVA de líneas pendientes, incluido el envío, solo para ese borrador. La vista de simulación redondea a guaraníes, el XML desglosa el IVA incluido por línea con hasta ocho decimales.

El borrador de una venta contiene datos privados. No lo subas a validadores externos. Los campos de nombre del emisor y descripción del primer artículo llevan la leyenda del ambiente de prueba. Los datos de timbrado y el CSC de prueba siguen la [guía de pruebas de la DNIT, sección 2](https://www.dnit.gov.py/documents/20123/424160/Guia%2Bde%2BPruebas%2Bpara%2Be-kuatia.pdf/715a15bf-d866-afe3-49e2-c10e05242c95?t=1770659877488).

## Consulta de RUC

El diagnóstico en `scripts/sifen-prueba.mjs` ejecuta únicamente una consulta de RUC por SOAP con certificado cliente al ambiente de prueba. No se ejecuta desde el navegador. No tiene acceso a ventas ni al entorno fiscal de producción.

Configurá las variables en un proceso privado del servidor, sin prefijo VITE ni archivos del proyecto. `SIFEN_TEST_PFX` es la ruta absoluta al PKCS#12 fuera del repositorio, `SIFEN_TEST_PASSWORD` su contraseña, `SIFEN_TEST_RUC` un RUC de prueba sin dígito verificador y `SIFEN_TEST_ID` el siguiente número secuencial de la consulta (hasta 15 dígitos). Ejecutá `node scripts/sifen-prueba.mjs`. La salida se limita al resultado de la consulta. El código 0502 indica una coincidencia de RUC, no la aprobación de una factura.

Referencia técnica para la consulta de RUC, [Manual técnico de la DNIT, versión 150, secciones 8 y 9.6](https://www.dnit.gov.py/documents/20123/420592/Manual%2BT%C3%A9cnico%2BVersi%C3%B3n%2B150.pdf/e706f7c7-6d93-21d4-b45b-5d22d07b2d22?t=1687362295907.pdf).

## Ensayo privado de factura al contado en guaraníes

La herramienta `scripts/sifen-ensayo.mjs` está separada de la web. Solo prepara una canasta fija de prueba. Nunca recibe identificadores de ventas, borradores del navegador ni credenciales del panel. El destino de red está limitado a SIFEN TEST.

1. Usá Node 24, las dependencias del proyecto y Python 3 con `lxml` y `cryptography`. Indicá en `SIFEN_TEST_PYTHON` la ruta del ejecutable y en `SIFEN_TEST_XSD` la carpeta absoluta externa con [siRecepDE_v150.xsd](https://ekuatia.set.gov.py/sifen/xsd/siRecepDE_v150.xsd) y sus dependencias. Se necesitan DE_v150.xsd, DE_Types_v150.xsd, xmldsig-core-schema.xsd, Paises_v100.xsd, Departamentos_v141.xsd, Monedas_v150.xsd y Unidades_Medida_v141.xsd. La validación es local. Antes de probar, revisá la [documentación y notas vigentes de DNIT](https://www.dnit.gov.py/web/e-kuatia/documentacion-tecnica).
2. Con esas variables, ejecutá `node --test tests/sifen*.test.mjs`. Usa un certificado temporal y respuestas simuladas. Sin la carpeta de esquemas se omite la segunda validación en Python.
3. Usá una única carpeta privada y persistente fuera del repositorio y de carpetas sincronizadas, con permisos exclusivos del operador. Asigná la ruta absoluta a `SIFEN_TEST_DIR`. En e-Kuatia, con emisor y local completos, descargá **Configuración para el servidor de pruebas → Descargar perfil** y guardá `perfil.json` allí. Verificá `environment` igual a `TEST`, `issuer` y `profile`. Agregá en la raíz `buyer` con `type` (ci o ruc), `document` y `name` de un receptor autorizado para pruebas, `options` con `presence` (1 presencial, 2 electrónica, 4 a domicilio) y `taxpayer` si es RUC (1 física, 2 jurídica). Definí `firstSerial` como entero con el siguiente número libre de prueba para ese punto.
4. Inyectá `SIFEN_TEST_PFX` y `SIFEN_TEST_PASSWORD` en el proceso privado. Nunca uses prefijos VITE, argumentos de consola, el chat o la base de datos de la web para guardar claves. Ejecutá `node scripts/sifen-ensayo.mjs inspect`. Comprueba par RSA, vigencia, usos y coincidencia del RUC de la unipersonal. La confianza en la cadena y la revocación siguen pendientes de validación externa.
5. Ejecutá `node scripts/sifen-ensayo.mjs prepare ensayo-01`. Reserva la numeración local y el CDC en una transacción, firma el XML, crea el QR y verifica esquema, contenido firmado y firma. Repetir la misma referencia devuelve el registro existente. Con `receipt ensayo-01` obtenés una impresión HTML local y con `status ensayo-01` ves el historial. Protegé y respaldá `sifen-test.sqlite` porque conserva los XML y la secuencia. No copies el registro a otro emisor ni inicies otro registro para el mismo punto.
6. Solo con habilitación y autorización para probar, activá `SIFEN_TEST_NETWORK=SOLO_TEST` en el proceso privado. Usá `node scripts/sifen-ensayo.mjs submit ensayo-01` una vez. Un lote recibido (0300) queda pendiente. Esperá diez minutos y consultá con `poll ensayo-01`. Si se perdió la respuesta inicial y falta el número de lote, usá `lookup ensayo-01` para consultar el CDC. Para cada comando usá el mismo prefijo `node scripts/sifen-ensayo.mjs`. Desactivá la red al terminar.

Una respuesta ambigua bloquea el reenvío. Revisá los códigos de la consulta antes de decidir cualquier corrección. Encontrar el CDC por consulta tampoco convierte una prueba en emisión. No cambies la referencia ni borres el registro para reintentar un documento dudoso.

## Pendiente antes de emitir

Validar con el certificado real y la habilitación de pruebas, contrastar con SIFEN los documentos y los eventos de la guía y revisar con el contador las condiciones fiscales. El panel sigue en simulación, incluidas anulaciones y notas de crédito. Quedan separados para una etapa posterior el servicio privado de producción, la numeración fiscal, la custodia y entrega de DTE aprobados y el enlace con Caja. Ninguna simulación se convierte automáticamente en factura.
