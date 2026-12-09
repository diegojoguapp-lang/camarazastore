---
name: camaraza-finanzas
description: Diseñar o revisar Cuentas y Movimientos del admin de Camaraza. Usar en pantallas de saldos, efectivo en turno, transferencias internas, búsqueda y trazabilidad de cobros.
---

# Finanzas de Camaraza

Usá `../camaraza-diseno/SKILL.md` y `src/pages/admin/FinanceAdmin.jsx` como referencia. Elegí la vista según la pregunta: dónde está el dinero, o qué operación lo movió.

En Cuentas, reuní saldo total, ingresos y egresos del período. Mostrá tesorería y efectivo en turnos como partes del mismo saldo. En Movimientos, conservá hora local con segundos, operador, cuenta, origen y enlace al pedido cuando corresponda.

Alineá montos a la derecha. Acompañá verde y rojo con signo y encabezado de columna. Identificá las transferencias internas por sus dos cuentas y conservá la trazabilidad del turno.

Comprobá el tránsito de un pedido desde el detalle hasta sus cobros filtrados y el regreso a todos los movimientos. Probá búsquedas vacías y montos altos. Usá datos ficticios para las maquetas y respetá el acceso exclusivo de administración.
