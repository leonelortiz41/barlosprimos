import { useEffect, useRef } from 'react';

const URL_GUARDAR_RESPALDO = 'https://www.barlosprimos.com/api/respaldo-guardar';
const CLAVE_SYNC = import.meta.env.VITE_RESPALDO_SYNC_KEY || 'TU_CLAVE_DE_VERCEL';
const STORAGE_RESPALDO_LOCAL = 'barlosprimos_respaldo_vivo_v1';

const esPagado = (p) => Boolean(p?.pagado && p.pagado !== '0' && p.pagado !== 0);
const esEntregado = (p) => typeof p?.statu === 'string' && p.statu.startsWith('ENTREGADO_');

const extraerDetalleTexto = (detalleRaw) => {
  if (!detalleRaw) return '';
  if (typeof detalleRaw === 'string') {
    const limpio = detalleRaw.trim();
    if (!limpio) return '';
    try {
      const normalizado = limpio.includes('}{')
        ? `[${limpio.replace(/\}\s*\{/g, '},{')}]`
        : limpio.startsWith('[')
        ? limpio
        : `[${limpio}]`;
      const items = JSON.parse(normalizado);
      if (Array.isArray(items) && items.length > 0) {
        return items
          .map((i) => `${i.cantidad || 1}x ${i.hidden_nombre || i.nombre || 'Ítem'}`)
          .join(', ');
      }
    } catch {
      return limpio;
    }
    return limpio;
  }
  if (Array.isArray(detalleRaw)) {
    return detalleRaw
      .map((i) => `${i.cantidad || 1}x ${i.hidden_nombre || i.nombre || 'Ítem'}`)
      .join(', ');
  }
  return String(detalleRaw);
};

const calcularResumen = (pedidos = []) => {
  const montoEfectivo = pedidos
    .filter((p) => esPagado(p) && (p.pagado === 'EFECTIVO' || p.pagado === 1 || p.pagado === '1'))
    .reduce((acc, p) => acc + (parseFloat(p.importe) || 0), 0);

  const montoTransf = pedidos
    .filter((p) => p.pagado === 'TRANSF')
    .reduce((acc, p) => acc + (parseFloat(p.importe) || 0), 0);

  const totalCaja = montoEfectivo + montoTransf;
  const totalVentas = pedidos.reduce((acc, p) => acc + (parseFloat(p.importe) || 0), 0);
  const pendientesCount = pedidos.filter((p) => !esPagado(p) || !esEntregado(p)).length;

  return {
    totalPedidos: pedidos.length,
    pendientesCount,
    montoEfectivo,
    montoTransf,
    totalCaja,
    totalVentas
  };
};

const armarTextoPlano = (pedidos = [], horaTexto = '', resumen = null) => {
  const r = resumen || calcularResumen(pedidos);
  const lineas = [
    `BAR LOS PRIMOS - RESPALDO (${horaTexto})`,
    `Pedidos: ${r.totalPedidos} | Pendientes: ${r.pendientesCount}`,
    `Efectivo: $${r.montoEfectivo.toLocaleString('es-AR')} | Transf: $${r.montoTransf.toLocaleString('es-AR')} | Caja: $${r.totalCaja.toLocaleString('es-AR')}`,
    '----------------------------------------'
  ];

  pedidos.forEach((p) => {
    const pago = esPagado(p) ? p.pagado : 'SIN PAGAR';
    const entrega =
      p.statu === 'ENTREGADO_0'
        ? 'MOSTRADOR'
        : p.statu?.startsWith('ENTREGADO_')
        ? `REP: ${p.statu.replace('ENTREGADO_', '')}`
        : 'SIN ENTREGAR';

    const marcaPendiente = !esPagado(p) || !esEntregado(p) ? '[PENDIENTE] ' : '';
    const detalle = extraerDetalleTexto(p.detalle ?? p.pedido);

    lineas.push(
      `${marcaPendiente}#${p.id ?? 'S/N'} | ${p.cliente || 'S/N'} | $${(parseFloat(p.importe) || 0).toLocaleString('es-AR')} | ${pago} | ${entrega}`
    );
    if (detalle) {
      lineas.push(`   ${detalle}`);
    }
  });

  return lineas.join('\n');
};

export const useRespaldoVivo = (pedidos = []) => {
  const ultimoHashRef = useRef('');

  useEffect(() => {
    if (!Array.isArray(pedidos)) return;

    const snapshot = JSON.stringify(
      pedidos.map((p) => ({
        id: p.id,
        cliente: p.cliente,
        importe: p.importe,
        pagado: p.pagado,
        statu: p.statu,
        detalle: p.detalle ?? p.pedido
      }))
    );

    if (snapshot === ultimoHashRef.current) return;

    const timer = setTimeout(async () => {
      const ahora = new Date().toLocaleTimeString('es-AR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });

      const resumen = calcularResumen(pedidos);
      const payload = {
        actualizadoEn: new Date().toISOString(),
        horaLocal: ahora,
        cantidad: pedidos.length,
        resumen,
        textoPlano: armarTextoPlano(pedidos, ahora, resumen),
        pedidos
      };

      try {
        localStorage.setItem(STORAGE_RESPALDO_LOCAL, JSON.stringify(payload));
      } catch {
        // Ignorar si no hay espacio
      }

      try {
        const resp = await fetch(URL_GUARDAR_RESPALDO, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-sync-key': CLAVE_SYNC
          },
          body: JSON.stringify(payload)
        });

        if (resp.ok) {
          ultimoHashRef.current = snapshot;
        }
      } catch {
        // Silencioso para no interrumpir al cajero si hay microcorte de internet
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, [pedidos]);
};