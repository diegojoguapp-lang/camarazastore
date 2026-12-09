---
name: camaraza-diseno
description: Diseñar y revisar interfaces del proyecto Camaraza Store. Usar en cambios visuales de administración, Caja, pedidos web y finanzas, y al preparar maquetas que deban coincidir con las vistas implementadas.
---

# Diseño de Camaraza

Partí de una tarea del operador. Identificá el registro activo, la decisión que debe tomar y el dato que necesita para tomarla. Una ficha de producto empieza por identidad y disponibilidad. Un cobro empieza por el artículo y termina en el importe recibido.

Usá los tokens de `src/styles/commercialWorkspaces.css`. Papel cálido para la página, blanco para la superficie editable, salvia para una zona agrupada y terracota para selección o acción primaria. Usá DM Sans, números tabulares y una jerarquía corta. Escribí acciones en español de Paraguay con un verbo preciso.

Conservá etiquetas visibles, foco con teclado, contraste y estados de carga, vacío, conflicto y error. En escritorio, aprovechá el ancho para comparar datos relacionados. En móvil, apilá lectura y acción en el mismo orden. Probá importes largos, nombres de varias líneas y resultados vacíos.

Elegí la guía de la sección antes de cambiar su flujo. Productos cubre la cola y la ficha. Caja cubre el cobro y el ticket. Ventas cubre los pedidos. Finanzas cubre cuentas y movimientos. Están en las carpetas hermanas `camaraza-productos`, `camaraza-caja`, `camaraza-ventas` y `camaraza-finanzas`.

Para preparar maquetas, renderizá componentes reales con datos ficticios. Verificá teclado, ancho de escritorio y teléfono. Identificá los flujos probados con datos de ejemplo y distinguí la vista de pantalla del comprobante impreso.
