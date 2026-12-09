---
name: camaraza-caja
description: Diseñar o revisar el punto de venta y los turnos de Camaraza. Usar para escaneo, retiros, cobros, vuelto, ticket térmico y controles del cajero.
---

# Caja de Camaraza

Consultá `../camaraza-diseno/SKILL.md` y trabajá desde `src/pages/RegisterSales.jsx`, `Cashier.jsx` y `admin/CashAdmin.jsx`.

El cajero trabaja dentro de Caja. Conservá los controles de turno, pantalla completa y sesión en su propio espacio. Mostrá la operación activa junto al área de lectura o búsqueda y el total junto a los medios de pago. La foto ayuda a confirmar la coincidencia al cargar un artículo.

Diferenciá venta de mostrador de cobro de un pedido existente. En retiro, recuperá el pedido original por número o celular. Al ingresar efectivo, mantené miles visibles y actualizá vuelto o faltante durante la escritura. En transferencia, la confirmación de recepción debe quedar explícita.

Conservá navegación con teclado, los atajos que anuncia la interfaz y la recuperación de cobro tras una interrupción. Usá estilos de pantalla separados de impresión. Verificá el ticket térmico negro y su talón de transferencia, cuando corresponda. Para revisión visual usá ventas ficticias y el diálogo de impresión local.
