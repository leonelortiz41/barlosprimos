import React, { useState, useEffect, useMemo } from 'react';
import {
  X, Printer, FileDown, Trash2, Calendar, Bike, AlertTriangle, Coins
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api } from '../../services/api.js';
import { obtenerPedidosBorrados } from '../../services/historialBorrados.js';

const formatoPesos = (valor) => `$${(parseFloat(valor) || 0).toLocaleString('es-AR')}`;

const escaparHtml = (valor) =>
  String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const obtenerTurnoActual = (fechaIso = '') => {
  const ahora = new Date();
  const hoyIso = ahora.toISOString().split('T')[0];

  if (fechaIso && fechaIso !== hoyIso) {
    return 'MEDIO DIA';
  }
  return ahora.getHours() < 16 ? 'MEDIO DIA' : 'NOCHE';
};

const claveSencilloStorage = (fecha, turno) =>
  `bar_los_primos_sencillo_inicial_${fecha}_${turno.replace(/\s+/g, '_')}`;

const leerSencilloGuardado = (fecha, turno) => {
  try {
    const raw = localStorage.getItem(claveSencilloStorage(fecha, turno));
    const n = parseFloat(raw ?? '0');
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
};

const guardarSencillo = (fecha, turno, valor) => {
  try {
    const n = Math.max(0, parseFloat(valor) || 0);
    localStorage.setItem(claveSencilloStorage(fecha, turno), String(n));
  } catch {
    // Ignorar si localStorage no está disponible
  }
};

const parsearNumeroMonto = (raw) => {
  const limpio = String(raw ?? '').replace(/\s+/g, '').trim();
  if (!limpio) return 0;

  let normalizado = limpio;
  if (limpio.includes(',') && limpio.includes('.')) {
    normalizado =
      limpio.lastIndexOf(',') > limpio.lastIndexOf('.')
        ? limpio.replace(/\./g, '').replace(',', '.')
        : limpio.replace(/,/g, '');
  } else if (limpio.includes(',')) {
    const partes = limpio.split(',');
    normalizado =
      partes.length === 2 && partes[1].length <= 2
        ? `${partes[0].replace(/\./g, '')}.${partes[1]}`
        : limpio.replace(/,/g, '');
  }

  const n = parseFloat(normalizado);
  return Number.isFinite(n) ? n : 0;
};

const parsearMontosPago = (pedido) => {
  const importe = Math.max(0, parseFloat(pedido?.importe) || 0);
  const raw = pedido?.pagado;
  const esEntregado = Boolean(
    pedido?.statu && String(pedido.statu).startsWith('ENTREGADO_')
  );

  if (!raw || raw === '0' || raw === 0 || raw === false) {
    return { efectivo: 0, transferencia: 0, pendiente: importe };
  }

  if (raw === 'EFECTIVO' || raw === 1 || raw === '1' || raw === true) {
    return { efectivo: importe, transferencia: 0, pendiente: 0 };
  }

  const texto = String(raw).trim().toUpperCase();

  if (texto === 'PENDIENTE' || texto === 'SIN PAGAR') {
    return { efectivo: 0, transferencia: 0, pendiente: importe };
  }

  if (texto === 'TRANSF') {
    return { efectivo: 0, transferencia: importe, pendiente: 0 };
  }

  if (texto.startsWith('MIXTO') || texto.startsWith('PARCIAL')) {
    const matchTransf = texto.match(/TRANSF\s+([\d.,]+)/);
    const matchEfec = texto.match(/EFEC(?:TIVO)?\s+([\d.,]+)/);
    const matchResta = texto.match(/RESTA\s+([\d.,]+)/);

    const transferencia = matchTransf ? parsearNumeroMonto(matchTransf[1]) : 0;
    let efectivo = matchEfec ? parsearNumeroMonto(matchEfec[1]) : 0;

    let pendiente = 0;
    if (texto.startsWith('PARCIAL')) {
      const restaCalculada = matchResta
        ? parsearNumeroMonto(matchResta[1])
        : Math.max(0, importe - (efectivo + transferencia));

      if (esEntregado) {
        efectivo += restaCalculada;
        pendiente = 0;
      } else {
        pendiente = restaCalculada;
      }
    }

    return { efectivo, transferencia, pendiente };
  }

  return { efectivo: 0, transferencia: 0, pendiente: 0 };
};

const obtenerMedioPago = (p) => {
  const raw = p?.pagado;
  if (!raw || raw === '0' || raw === 0) return 'PENDIENTE';
  const texto = String(raw).trim().toUpperCase();
  if (texto === 'PENDIENTE' || texto === 'SIN PAGAR') return 'PENDIENTE';
  if (texto === 'TRANSF') return '[TRANSF]';
  if (raw === 'EFECTIVO' || raw === 1 || raw === '1') return 'EFECTIVO';
  return texto;
};

const ordenarPedidosAscendente = (lista = []) => {
  return [...lista].sort((a, b) => {
    const idA = parseInt(a?.id, 10);
    const idB = parseInt(b?.id, 10);
    if (!Number.isNaN(idA) && !Number.isNaN(idB) && idA !== idB) {
      return idA - idB;
    }
    return 0;
  });
};

const ordenarBorradosAscendente = (lista = []) => {
  return [...lista].sort((a, b) => {
    const idA = parseInt(a?.id, 10);
    const idB = parseInt(b?.id, 10);
    if (!Number.isNaN(idA) && !Number.isNaN(idB) && idA !== idB) {
      return idA - idB;
    }
    const tsA = parseInt(String(a?.uid || '').split('-').pop(), 10) || 0;
    const tsB = parseInt(String(b?.uid || '').split('-').pop(), 10) || 0;
    return tsA - tsB;
  });
};

const BotonCierreCaja = ({ pedidos = [], onBorrarTodo }) => {
  const hoyInicial = new Date().toISOString().split('T')[0];
  const [modalAbierto, setModalAbierto] = useState(false);
  const [fechaManual, setFechaManual] = useState(hoyInicial);
  const [observaciones, setObservaciones] = useState('');
  const [sencilloInicial, setSencilloInicial] = useState(() =>
    leerSencilloGuardado(hoyInicial, obtenerTurnoActual(hoyInicial))
  );
  const [valorComisionBase, setValorComisionBase] = useState(0);
  const [enviandoPDF, setEnviandoPDF] = useState(false);
  const [reiniciandoDia, setReiniciandoDia] = useState(false);
  const [pedidosBorrados, setPedidosBorrados] = useState([]);

  const turno = useMemo(() => obtenerTurnoActual(fechaManual), [fechaManual]);

  useEffect(() => {
    setSencilloInicial(leerSencilloGuardado(fechaManual, turno));
  }, [fechaManual, turno]);

  const handleCambioSencillo = (e) => {
    const limpio = String(e.target.value ?? '').replace(/[^\d.]/g, '');
    const numero = limpio === '' ? 0 : Math.max(0, parseFloat(limpio) || 0);
    setSencilloInicial(numero);
    guardarSencillo(fechaManual, turno, numero);
  };

  // 1. CARGAR COMISIÓN DE REPARTIDORES DESDE DB Y BORRADOS LOCALES
  useEffect(() => {
    if (modalAbierto) {
      setPedidosBorrados(obtenerPedidosBorrados());

      const cargarConfig = async () => {
        try {
          const res = await api.getConfig();
          const listaConfigs = Array.isArray(res.data) ? res.data : (res.data?.data || []);
          const config = listaConfigs.find((c) => c.tipo === 'comision');
          if (config) setValorComisionBase(parseFloat(config.valor) || 0);
        } catch (err) {
          console.error('Error cargando comisión repartidores:', err);
        }
      };
      cargarConfig();
    }
  }, [modalAbierto]);

  // 2. LÓGICA DE DINERO, TRANSFERENCIAS Y PENDIENTES
  const esEntregado = (p) => typeof p?.statu === 'string' && p.statu.startsWith('ENTREGADO_');

  const tieneSaldoPendiente = (p) => {
    const { pendiente } = parsearMontosPago(p);
    return pendiente > 0.01;
  };

  const pedidosConPendientes = useMemo(() => {
    return ordenarPedidosAscendente(pedidos)
      .map((p) => {
        const faltaPago = tieneSaldoPendiente(p);
        const faltaEntrega = !esEntregado(p);
        if (!faltaPago && !faltaEntrega) return null;

        const faltantes = [];
        if (faltaPago) faltantes.push('sin pagar');
        if (faltaEntrega) faltantes.push('sin entregar');

        return {
          ...p,
          faltantesTexto: faltantes.join(' y ')
        };
      })
      .filter(Boolean);
  }, [pedidos]);

  const totalesCaja = useMemo(() => {
    return pedidos.reduce(
      (acc, p) => {
        const importe = parseFloat(p.importe) || 0;
        const desglose = parsearMontosPago(p);

        acc.bruto += importe;
        acc.efectivo += desglose.efectivo;
        acc.transferencia += desglose.transferencia;
        acc.pendiente += desglose.pendiente;
        if (desglose.transferencia > 0) acc.cantTransf += 1;
        return acc;
      },
      { bruto: 0, efectivo: 0, transferencia: 0, pendiente: 0, cantTransf: 0 }
    );
  }, [pedidos]);

  const montoEfectivo = totalesCaja.efectivo;
  const montoTransf = totalesCaja.transferencia;
  const cantTransf = totalesCaja.cantTransf;
  const totalImportesPedidos = totalesCaja.bruto;
  const pendienteCobro = totalesCaja.pendiente;
  const efectivoEsperadoEnCaja = (parseFloat(sencilloInicial) || 0) + montoEfectivo;

  const parsearDetalle = (detalleRaw) => {
    if (!detalleRaw) return [];
    if (Array.isArray(detalleRaw)) return detalleRaw;
    if (typeof detalleRaw !== 'string') return [];

    const limpio = detalleRaw.trim();
    if (!limpio) return [];

    try {
      const normalizado = limpio.includes('}{')
        ? `[${limpio.replace(/\}\s*\{/g, '},{')}]`
        : limpio.startsWith('[')
        ? limpio
        : `[${limpio}]`;
      const data = JSON.parse(normalizado);
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };

  const contarProductosPedido = (p) => {
    const items = parsearDetalle(p.pedido ?? p.detalle);
    if (items.length > 0) {
      return items.reduce((acc, item) => acc + (Math.max(1, parseInt(item.cantidad, 10) || 1)), 0);
    }
    const cantCampo = parseInt(p.cantidad, 10);
    return !Number.isNaN(cantCampo) && cantCampo > 0 ? cantCampo : 1;
  };

  const obtenerTextoDetallePedido = (p) => {
    const items = parsearDetalle(p.pedido ?? p.detalle);
    if (items.length > 0) {
      return items
        .map((i) => `${i.cantidad || 1}x ${i.hidden_nombre || i.nombre || 'Ítem'}`)
        .join(', ');
    }
    return typeof p.detalle === 'string' && p.detalle.trim() !== '' ? p.detalle : '-';
  };

  const cuentasRepartidores = useMemo(() => {
    const ordenados = ordenarPedidosAscendente(pedidos);
    const mapa = {};

    ordenados.forEach((p) => {
      if (p.statu?.startsWith('ENTREGADO_') && p.statu !== 'ENTREGADO_0') {
        const nombre = p.statu.replace('ENTREGADO_', '').trim() || 'Sin nombre';
        const productosCant = contarProductosPedido(p);
        const importePedido = parseFloat(p.importe) || 0;
        const extraPedido = parseFloat(p.pago_repartidor) || 0;

        if (!mapa[nombre]) {
          mapa[nombre] = {
            repartidor: nombre,
            viajes: 0,
            productos: 0,
            importePedidos: 0,
            pagosExtras: 0
          };
        }

        mapa[nombre].viajes += 1;
        mapa[nombre].productos += productosCant;
        mapa[nombre].importePedidos += importePedido;
        mapa[nombre].pagosExtras += extraPedido;
      }
    });

    return Object.values(mapa).map((item) => {
      const comisionProductos = item.productos * valorComisionBase;
      const totalPagar = comisionProductos + item.pagosExtras;
      return {
        ...item,
        comisionProductos,
        totalPagar
      };
    });
  }, [pedidos, valorComisionBase]);

  const confirmarSiHayPendientes = (accionTexto) => {
    if (pedidosConPendientes.length === 0) return true;
    const resumen = pedidosConPendientes
      .slice(0, 8)
      .map((p) => `#${p.id ?? 'S/N'} ${p.cliente || 'S/N'} (${p.faltantesTexto})`)
      .join('\n');
    const extra =
      pedidosConPendientes.length > 8
        ? `\n...y ${pedidosConPendientes.length - 8} más.`
        : '';

    return window.confirm(
      `⚠️ HAY ${pedidosConPendientes.length} PEDIDO(S) PENDIENTE(S):\n\n${resumen}${extra}\n\n¿Querés continuar con "${accionTexto}" de todas formas?`
    );
  };

  const imprimirCuentaRepartidor = (cuenta) => {
    if (!cuenta) return;
    const ventana = window.open('', '_blank');
    if (!ventana) {
      alert('Permití las ventanas emergentes en el navegador para imprimir el ticket.');
      return;
    }

    ventana.document.write(`
      <html>
        <head>
          <style>
            @page { margin: 0; }
            body {
              font-family: 'Courier New', monospace;
              width: 175px;
              padding: 4px 2px 42px 2px;
              margin: 0;
              color: #000;
              background: #fff;
              text-transform: lowercase;
              font-weight: 900;
              font-size: 12px;
            }
            .header {
              text-align: center;
              border-bottom: 2px dashed #000;
              padding-bottom: 5px;
              margin-bottom: 8px;
            }
            .resumen-linea {
              display: flex;
              justify-content: space-between;
              padding: 4px 0;
              font-size: 12px;
              border-bottom: 1px dotted #000;
            }
            .total-caja {
              margin-top: 10px;
              border: 2px solid #000;
              padding: 6px;
              text-align: center;
            }
            .corte-final {
              margin-top: 28px;
              padding-top: 8px;
              border-top: 2px dashed #000;
              text-align: center;
              font-size: 11px;
              letter-spacing: 1px;
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div style="font-size: 16px;">bar los primos</div>
            <div style="font-size: 11px; margin-top: 2px;">cuenta repartidor</div>
            <div style="font-size: 14px; margin-top: 4px;">${escaparHtml(cuenta.repartidor)}</div>
            <div style="font-size: 10px; margin-top: 2px;">fecha: ${escaparHtml(fechaManual)} · turno ${escaparHtml(turno)}</div>
          </div>

          <div>
            <div class="resumen-linea">
              <span>viajes:</span>
              <span>${cuenta.viajes}</span>
            </div>
            <div class="resumen-linea">
              <span>productos:</span>
              <span>${cuenta.productos}</span>
            </div>
            <div class="resumen-linea">
              <span>comision c/u:</span>
              <span>${formatoPesos(valorComisionBase)}</span>
            </div>
            ${
              cuenta.pagosExtras > 0
                ? `<div class="resumen-linea"><span>extras:</span><span>${formatoPesos(cuenta.pagosExtras)}</span></div>`
                : ''
            }
          </div>

          <div class="total-caja">
            <div style="font-size: 10px;">a pagar repartidor</div>
            <div style="font-size: 20px; margin-top: 2px;">${formatoPesos(cuenta.totalPagar)}</div>
          </div>

          <div class="corte-final">- - - - - - - - - - - -</div>

          <script>
            window.onload = () => {
              window.onafterprint = () => {
                setTimeout(() => window.close(), 200);
              };
              window.print();
              setTimeout(() => {
                if (!window.closed) window.close();
              }, 3000);
            };
          </script>
        </body>
      </html>
    `);
    ventana.document.close();
  };

  // 3. GENERACIÓN DE PDF (DETALLE DE PEDIDOS PRIMERO EN ORDEN ASCENDENTE)
  const descargarPDFReporte = async () => {
    if (enviandoPDF) return;
    if (!confirmarSiHayPendientes('enviar y descargar el Reporte PDF')) return;

    setEnviandoPDF(true);

    try {
      const pedidosAscendentes = ordenarPedidosAscendente(pedidos);
      const borradosAscendentes = ordenarBorradosAscendente(obtenerPedidosBorrados());
      const totalAnuladoActual = borradosAscendentes.reduce(
        (acc, b) => acc + (parseFloat(b.importe) || 0),
        0
      );

      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.width;
      const pageHeight = doc.internal.pageSize.height;

      doc.setFillColor(20, 20, 20);
      doc.rect(0, 0, pageWidth, 36, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(19);
      doc.setFont(undefined, 'bold');
      doc.text('BAR LOS PRIMOS - CIERRE DE CAJA', 14, 16);

      doc.setFontSize(10);
      doc.setFont(undefined, 'normal');
      doc.setTextColor(240, 240, 240);
      doc.text(`Fecha: ${fechaManual}`, 14, 26);
      doc.text(`Turno: ${turno}`, 56, 26);
      doc.text(`Sencillo inicial: ${formatoPesos(sencilloInicial)}`, 96, 26);
      doc.text(`Pedidos: ${pedidosAscendentes.length}`, 166, 26);

      doc.setTextColor(0, 0, 0);

      autoTable(doc, {
        startY: 42,
        head: [['SENCILLO INICIAL', 'EFECTIVO VENTAS', 'EFEC. EN CAJA', 'TRANSFERENCIAS', 'PENDIENTE', 'VENTA TOTAL']],
        body: [[
          formatoPesos(sencilloInicial),
          formatoPesos(montoEfectivo),
          formatoPesos(efectivoEsperadoEnCaja),
          `${formatoPesos(montoTransf)} (${cantTransf})`,
          formatoPesos(pendienteCobro),
          formatoPesos(totalImportesPedidos)
        ]],
        theme: 'grid',
        headStyles: { fillColor: [30, 30, 30], textColor: [255, 255, 255], fontSize: 8, halign: 'center' },
        bodyStyles: { fontSize: 9.5, fontStyle: 'bold', textColor: [0, 0, 0], halign: 'center' }
      });

      let yActual = doc.lastAutoTable.finalY + 12;
      doc.setFontSize(11.5);
      doc.setFont(undefined, 'bold');
      doc.text('1. DETALLE DE PEDIDOS', 14, yActual);

      const filasPedidos = pedidosAscendentes.map((p) => {
        let entrega = 'S/D';
        if (p.statu === 'ENTREGADO_0') {
          entrega = 'MOSTRADOR';
        } else if (p.statu?.startsWith('ENTREGADO_')) {
          entrega = p.statu.replace('ENTREGADO_', '');
        }

        const detalleTexto = obtenerTextoDetallePedido(p);
        const medioPago = obtenerMedioPago(p);

        return [
          `#${p.id ?? 'S/N'} / ${p.cliente || 'S/N'}`,
          detalleTexto || '-',
          entrega,
          medioPago,
          formatoPesos(p.importe)
        ];
      });

      if (filasPedidos.length > 0) {
        filasPedidos.push([
          'TOTAL',
          `${pedidosAscendentes.length} pedidos (${cantTransf} TRANSF)`,
          '',
          '',
          formatoPesos(totalImportesPedidos)
        ]);
      }

      autoTable(doc, {
        startY: yActual + 3,
        head: [['PEDIDO / CLIENTE', 'DETALLE', 'ENTREGA', 'PAGO', 'IMPORTE']],
        body: filasPedidos.length > 0 ? filasPedidos : [['-', 'Sin pedidos en esta jornada', '-', '-', formatoPesos(0)]],
        theme: 'grid',
        headStyles: { fillColor: [30, 30, 30], textColor: [255, 255, 255], fontSize: 9 },
        styles: { fontSize: 9.5, textColor: [0, 0, 0], overflow: 'linebreak', cellPadding: 2.5 },
        columnStyles: {
          0: { cellWidth: 34 },
          1: { cellWidth: 68 },
          2: { cellWidth: 26 },
          3: { cellWidth: 25, halign: 'center' },
          4: { cellWidth: 29, halign: 'right' }
        },
        didParseCell: (data) => {
          const esFilaTotal = filasPedidos.length > 0 && data.row.index === filasPedidos.length - 1;
          if (esFilaTotal) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [235, 235, 235];
            return;
          }

          if (data.section === 'body') {
            const pagoVal = data.row.raw?.[3];
            if (pagoVal === '[TRANSF]') {
              data.cell.styles.fontStyle = 'bold';
              if (data.column.index === 3 || data.column.index === 4) {
                data.cell.styles.fillColor = [242, 242, 242];
              }
            } else if (pagoVal === 'PENDIENTE' && data.column.index === 3) {
              data.cell.styles.fontStyle = 'bold';
            }
          }
        }
      });

      let viajesMostrador = 0;
      let totalProductosReparto = 0;
      let totalPagarRepartidores = 0;

      pedidosAscendentes.forEach((p) => {
        if (p.statu === 'ENTREGADO_0') {
          viajesMostrador++;
        }
      });

      const filasLogistica = cuentasRepartidores.map((c) => {
        totalProductosReparto += c.productos;
        totalPagarRepartidores += c.totalPagar;
        return [c.repartidor, c.viajes, c.productos, formatoPesos(c.totalPagar)];
      });

      if (filasLogistica.length > 0) {
        const totalViajesAll = cuentasRepartidores.reduce((acc, c) => acc + c.viajes, 0);
        filasLogistica.push(['TOTAL REPARTIDORES', totalViajesAll, totalProductosReparto, formatoPesos(totalPagarRepartidores)]);
      }

      yActual = doc.lastAutoTable.finalY + 13;
      doc.setFontSize(11.5);
      doc.setFont(undefined, 'bold');
      doc.text('2. REPARTIDORES', 14, yActual);

      autoTable(doc, {
        startY: yActual + 3,
        head: [['REPARTIDOR', 'VIAJES', 'PRODUCTOS', 'TOTAL A PAGAR']],
        body: filasLogistica.length > 0 ? filasLogistica : [['Sin repartos registrados', 0, 0, formatoPesos(0)]],
        theme: 'grid',
        headStyles: { fillColor: [30, 30, 30], textColor: [255, 255, 255], fontSize: 9 },
        styles: { fontSize: 9.5, textColor: [0, 0, 0], cellPadding: 2.5 },
        columnStyles: {
          1: { halign: 'center' },
          2: { halign: 'center' },
          3: { halign: 'right' }
        },
        didParseCell: (data) => {
          if (filasLogistica.length > 0 && data.row.index === filasLogistica.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [235, 235, 235];
          }
        }
      });

      doc.setFontSize(10);
      doc.setFont(undefined, 'bold');
      doc.text(`Pedidos retirados por mostrador: ${viajesMostrador}`, 14, doc.lastAutoTable.finalY + 7);

      const stats = {};
      let totalUnidades = 0;

      pedidosAscendentes.forEach((p) => {
        parsearDetalle(p.pedido ?? p.detalle).forEach((item) => {
          const cat = (item.hidden_clase || item.clase || 'OTROS').toUpperCase();
          const cant = parseInt(item.cantidad, 10) || 1;
          stats[cat] = (stats[cat] || 0) + cant;
          totalUnidades += cant;
        });
      });

      const categoriasOrdenadas = Object.entries(stats).sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0]);
      });

      const filasCategorias = categoriasOrdenadas.map(([k, v]) => [k, v]);
      if (filasCategorias.length > 0) {
        filasCategorias.push(['TOTAL UNIDADES', totalUnidades]);
      }

      yActual = doc.lastAutoTable.finalY + 14;
      doc.setFontSize(11.5);
      doc.setFont(undefined, 'bold');
      doc.text('3. UNIDADES VENDIDAS POR CATEGORÍA', 14, yActual);

      autoTable(doc, {
        startY: yActual + 3,
        head: [['CATEGORÍA', 'UNIDADES VENDIDAS']],
        body: filasCategorias.length > 0 ? filasCategorias : [['Sin ítems registrados', 0]],
        theme: 'grid',
        headStyles: { fillColor: [30, 30, 30], textColor: [255, 255, 255], fontSize: 9 },
        styles: { fontSize: 9.5, textColor: [0, 0, 0], cellPadding: 2.5 },
        columnStyles: {
          1: { halign: 'center' }
        },
        didParseCell: (data) => {
          if (filasCategorias.length > 0 && data.row.index === filasCategorias.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [235, 235, 235];
          }
        }
      });

      yActual = doc.lastAutoTable.finalY + 14;
      doc.setFontSize(11.5);
      doc.setFont(undefined, 'bold');
      doc.text('4. PEDIDOS BORRADOS', 14, yActual);

      const filasBorrados = borradosAscendentes.map((b) => [
        `#${b.id ?? 'S/N'}`,
        b.cliente || 'S/N',
        b.detalle || '-',
        b.motivo || 'Sin motivo',
        formatoPesos(b.importe)
      ]);

      if (filasBorrados.length > 0) {
        filasBorrados.push([
          'TOTAL ANULADO',
          `${borradosAscendentes.length} borrados`,
          '',
          '',
          formatoPesos(totalAnuladoActual)
        ]);
      }

      autoTable(doc, {
        startY: yActual + 3,
        head: [['PEDIDO', 'CLIENTE', 'DETALLE', 'MOTIVO', 'IMPORTE']],
        body: filasBorrados.length > 0
          ? filasBorrados
          : [['-', '-', 'Sin pedidos borrados registrados', '-', formatoPesos(0)]],
        theme: 'grid',
        headStyles: { fillColor: [30, 30, 30], textColor: [255, 255, 255], fontSize: 9 },
        styles: { fontSize: 9, textColor: [0, 0, 0], overflow: 'linebreak', cellPadding: 2.5 },
        columnStyles: {
          0: { cellWidth: 24 },
          1: { cellWidth: 33 },
          2: { cellWidth: 56 },
          3: { cellWidth: 40 },
          4: { cellWidth: 29, halign: 'right' }
        },
        didParseCell: (data) => {
          if (filasBorrados.length > 0 && data.row.index === filasBorrados.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [235, 235, 235];
          }
        }
      });

      if (observaciones.trim()) {
        yActual = doc.lastAutoTable.finalY + 12;
        doc.setFontSize(10.5);
        doc.setFont(undefined, 'bold');
        doc.text('OBSERVACIONES:', 14, yActual);
        doc.setFont(undefined, 'normal');
        doc.text(observaciones.trim(), 14, yActual + 6, { maxWidth: pageWidth - 28 });
      }

      const totalPages = doc.internal.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(9);
        doc.setFont(undefined, 'normal');
        doc.setTextColor(60, 60, 60);
        doc.text(
          `Bar Los Primos • Cierre ${fechaManual} • Turno ${turno} • Página ${i} de ${totalPages}`,
          14,
          pageHeight - 8
        );
      }

      const sufijoTurno = turno.replace(/\s+/g, '_');
      doc.save(`CIERRE_PRIMOS_${fechaManual}_${sufijoTurno}.pdf`);

      const pdfBase64 = doc.output('datauristring').split(',')[1];
      try {
        await api.enviarReporteEmail({
          pdfBase64,
          fecha: fechaManual,
          turno,
          sencilloInicial,
          observaciones: observaciones.trim()
        });
        alert('✅ Reporte enviado al dueño por email con éxito.');
      } catch (err) {
        console.error('Error al enviar email:', err);
        alert('⚠️ El PDF se descargó pero no se pudo enviar por mail. Revisa el servidor.');
      }
    } finally {
      setEnviandoPDF(false);
    }
  };

  // 4. IMPRESIÓN RÁPIDA DE TICKET (FORMATO SUMA/RESTA, SIN BORRADOS)
  const imprimirTicketRapido = () => {
    if (!confirmarSiHayPendientes('imprimir el Ticket Rápido')) return;

    const ventana = window.open('', '_blank');
    if (!ventana) return;

    const totalCobrado = Math.max(0, totalImportesPedidos - pendienteCobro);
    const obsHtml = observaciones.trim()
      ? `<hr style="border:none;border-top:1px dashed #000;margin:8px 0;"><div style="text-align:left;font-size:11px;word-break:break-word;">OBSERVACIONES: ${escaparHtml(observaciones.trim())}</div>`
      : '';

    ventana.document.write(`
      <html>
        <head>
          <style>
            @page { margin: 0; }
            body {
              font-family: 'Courier New', monospace;
              width: 175px;
              padding: 6px 4px 42px 4px;
              margin: 0;
              color: #000;
              background: #fff;
              font-weight: 900;
              text-transform: uppercase;
              font-size: 11px;
            }
            .linea {
              display: flex;
              justify-content: space-between;
              gap: 6px;
              padding: 2px 0;
            }
            .op {
              display: inline-block;
              width: 14px;
            }
            .sep {
              border-top: 2px solid #000;
              margin: 5px 0;
            }
            .sep-suave {
              border-top: 1px dashed #000;
              margin: 5px 0;
            }
          </style>
        </head>
        <body>
          <div style="text-align:center;font-size:14px;">BAR LOS PRIMOS</div>
          <div class="linea"><span>FECHA:</span><span>${escaparHtml(fechaManual)}</span></div>
          <div class="linea"><span>TURNO:</span><span>${escaparHtml(turno)}</span></div>
          <div class="sep-suave"></div>

          <div class="linea">
            <span><span class="op"> </span>VENTA</span>
            <span>${formatoPesos(totalImportesPedidos)}</span>
          </div>
          <div class="linea">
            <span><span class="op">-</span>PENDIENTE</span>
            <span>-${formatoPesos(pendienteCobro)}</span>
          </div>

          <div class="sep"></div>

          <div class="linea" style="font-size:12px;">
            <span><span class="op">=</span>COBRADO</span>
            <span>${formatoPesos(totalCobrado)}</span>
          </div>
          <div class="linea">
            <span><span class="op">+</span>EFECTIVO</span>
            <span>${formatoPesos(montoEfectivo)}</span>
          </div>
          <div class="linea">
            <span><span class="op">+</span>TRANSF</span>
            <span>${formatoPesos(montoTransf)}</span>
          </div>
          <div class="sep-suave"></div>
          <div class="linea">
            <span><span class="op"> </span>SENCILLO</span>
            <span>${formatoPesos(sencilloInicial)}</span>
          </div>
          <div class="linea">
            <span><span class="op">=</span>EFEC. CAJA</span>
            <span>${formatoPesos(efectivoEsperadoEnCaja)}</span>
          </div>

          ${obsHtml}

          <div style="margin-top:26px;padding-top:8px;border-top:2px dashed #000;text-align:center;font-size:10px;"></div>
          <script>window.onload=()=>{window.print();window.close();}</script>
        </body>
      </html>
    `);
    ventana.document.close();
  };

  const deshabilitarWebSiEstaActiva = async () => {
    try {
      const res = await api.getConfigWeb();
      const actual = res?.data?.data ?? res?.data ?? {};
      if (actual.tiendaAbierta !== false) {
        await api.updateConfigWeb({
          ...actual,
          tiendaAbierta: false
        });
      }
    } catch (err) {
      console.error('No se pudo deshabilitar la página web al reiniciar el día:', err);
    }
  };

  const handleReiniciarDia = async () => {
    if (reiniciandoDia || enviandoPDF) return;
    if (!confirmarSiHayPendientes('reiniciar el día y borrar el cuaderno')) return;

    const confirmado = window.confirm(
      '⚠️ ¿BORRAR TODO EL CUADERNO?\n\nSe eliminarán todos los pedidos para empezar un nuevo día y se deshabilitará la página web si está activa.'
    );
    if (!confirmado) return;

    setReiniciandoDia(true);
    try {
      await deshabilitarWebSiEstaActiva();
      await onBorrarTodo?.();
      setModalAbierto(false);
    } finally {
      setReiniciandoDia(false);
    }
  };

  const bloqueado = enviandoPDF || reiniciandoDia;

  return (
    <>
      <button
        type="button"
        onClick={() => setModalAbierto(true)}
        className="bg-orange-600 text-white px-5 py-2.5 rounded-2xl font-black text-[10px] hover:bg-orange-500 transition-all shadow-lg flex items-center gap-2 uppercase tracking-widest active:scale-95 shrink-0 cursor-pointer"
      >
        <Printer size={14} /> finalizar día
      </button>

      {modalAbierto && (
        <div className="fixed inset-0 bg-black/95 backdrop-blur-md z-[999] flex items-center justify-center p-4">
          <div className="bg-[#0f1115] border border-white/10 w-full max-w-4xl max-h-[92vh] flex flex-col rounded-[32px] overflow-hidden shadow-2xl font-black">

            {/* CABECERA */}
            <div className="px-7 py-5 border-b border-white/10 flex justify-between items-center shrink-0">
              <div>
                <h3 className="text-white uppercase text-xs tracking-[0.2em]">
                  Cierre de Jornada · Bar Los Primos · Turno {turno}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                disabled={bloqueado}
                className="text-gray-500 hover:text-white disabled:opacity-50 p-1 cursor-pointer"
              >
                <X size={22} />
              </button>
            </div>

            {/* CUERPO EN 2 COLUMNAS */}
            <div className="p-7 grid grid-cols-1 md:grid-cols-2 gap-6 items-start overflow-y-auto">

              {/* COLUMNA IZQUIERDA: FECHA, SENCILLO, RESUMEN Y TICKETS REPARTIDORES */}
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex items-center gap-3">
                    <Calendar size={18} className="text-orange-500 shrink-0" />
                    <input
                      type="date"
                      value={fechaManual}
                      onChange={(e) => setFechaManual(e.target.value)}
                      className="bg-transparent text-white outline-none w-full text-sm font-black uppercase"
                    />
                  </div>

                  <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex items-center gap-3">
                    <Coins size={18} className="text-amber-400 shrink-0" />
                    <div className="w-full">
                      <label className="block text-[9px] text-gray-400 uppercase">
                        Sencillo inicial
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="500"
                        value={sencilloInicial || ''}
                        onChange={handleCambioSencillo}
                        placeholder="0"
                        className="bg-transparent text-amber-300 outline-none w-full text-sm font-black"
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-2.5">
                  <div className="flex justify-between">
                    <span className="text-[10px] text-gray-500 uppercase">Sencillo inicial:</span>
                    <span className="text-[10px] text-amber-300 uppercase">{formatoPesos(sencilloInicial)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[10px] text-gray-500 uppercase">Efectivo ventas:</span>
                    <span className="text-[10px] text-emerald-400 uppercase">{formatoPesos(montoEfectivo)}</span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2">
                    <span className="text-[10px] text-gray-300 uppercase">Efectivo en caja (esp.):</span>
                    <span className="text-[11px] text-emerald-300 uppercase">{formatoPesos(efectivoEsperadoEnCaja)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[10px] text-gray-500 uppercase">Transferencia ({cantTransf}):</span>
                    <span className="text-[10px] text-blue-400 uppercase">{formatoPesos(montoTransf)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[10px] text-gray-500 uppercase">Pendiente:</span>
                    <span className="text-[10px] text-orange-400 uppercase">{formatoPesos(pendienteCobro)}</span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2">
                    <span className="text-[10px] text-gray-300 uppercase">Venta total:</span>
                    <span className="text-[11px] text-white uppercase">{formatoPesos(totalImportesPedidos)}</span>
                  </div>
                </div>

                {/* REPARTIDORES */}
                <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-[10px] text-gray-400 uppercase">
                    <Bike size={14} className="text-orange-500" />
                    <span>Cuentas Repartidores</span>
                  </div>
                  {cuentasRepartidores.length === 0 ? (
                    <p className="text-[11px] text-gray-600 uppercase">Sin repartos entregados</p>
                  ) : (
                    <div className="space-y-2">
                      {cuentasRepartidores.map((c) => (
                        <div
                          key={c.repartidor}
                          className="flex items-center justify-between gap-2 bg-black/40 border border-white/5 rounded-xl px-3 py-2"
                        >
                          <div>
                            <div className="text-xs text-white uppercase">{c.repartidor}</div>
                            <div className="text-[10px] text-gray-500 uppercase">
                              {c.viajes} viajes · {c.productos} prod.
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-emerald-400">{formatoPesos(c.totalPagar)}</span>
                            <button
                              type="button"
                              onClick={() => imprimirCuentaRepartidor(c)}
                              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                              title="Imprimir cuenta"
                            >
                              <Printer size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* COLUMNA DERECHA: PENDIENTES, BORRADOS Y OBSERVACIONES */}
              <div className="space-y-5">
                {pedidosConPendientes.length > 0 && (
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 space-y-2">
                    <div className="flex items-center gap-2 text-[10px] text-amber-300 uppercase">
                      <AlertTriangle size={14} />
                      <span>Pendientes ({pedidosConPendientes.length})</span>
                    </div>
                    <div className="max-h-32 overflow-y-auto space-y-1 text-[10px] text-amber-100/90">
                      {pedidosConPendientes.map((p) => (
                        <div key={p.id ?? p.cliente} className="flex justify-between gap-2">
                          <span className="truncate">#{p.id ?? 'S/N'} {p.cliente || 'S/N'}</span>
                          <span className="text-amber-300 shrink-0 uppercase">{p.faltantesTexto}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-2">
                  <div className="text-[10px] text-gray-400 uppercase">
                    Pedidos borrados del día ({pedidosBorrados.length})
                  </div>
                  {pedidosBorrados.length === 0 ? (
                    <p className="text-[11px] text-gray-600 uppercase">Sin anulaciones registradas</p>
                  ) : (
                    <div className="max-h-28 overflow-y-auto space-y-1 text-[10px] text-gray-300">
                      {pedidosBorrados.map((b, idx) => (
                        <div key={b.uid ?? `${b.id}-${idx}`} className="flex justify-between gap-2">
                          <span className="truncate">#{b.id ?? 'S/N'} {b.cliente || 'S/N'}</span>
                          <span className="text-red-400 shrink-0">{formatoPesos(b.importe)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <label className="block text-[10px] text-gray-400 uppercase">
                    Observaciones
                  </label>
                  <textarea
                    rows={4}
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 rounded-2xl p-3 text-xs text-white placeholder:text-gray-600 outline-none focus:border-orange-500/50 resize-none"
                  />
                </div>
              </div>
            </div>

            {/* PIE DE ACCIONES */}
            <div className="px-7 py-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-black/40">
              <button
                type="button"
                disabled={bloqueado}
                onClick={handleReiniciarDia}
                className="bg-red-600/20 hover:bg-red-600 disabled:opacity-50 text-red-300 hover:text-white border border-red-500/40 px-4 py-2.5 rounded-2xl text-[10px] uppercase flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Trash2 size={14} /> {reiniciandoDia ? 'Reiniciando...' : 'Reiniciar día'}
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={bloqueado}
                  onClick={imprimirTicketRapido}
                  className="bg-white/10 hover:bg-white/20 disabled:opacity-50 text-white px-4 py-2.5 rounded-2xl text-[10px] uppercase flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Printer size={14} /> Ticket rápido
                </button>

                <button
                  type="button"
                  disabled={bloqueado}
                  onClick={descargarPDFReporte}
                  className="bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white px-5 py-2.5 rounded-2xl text-[10px] uppercase flex items-center gap-2 cursor-pointer transition-colors shadow-lg"
                >
                  <FileDown size={14} /> {enviandoPDF ? 'Generando PDF...' : 'PDF + Enviar mail'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default BotonCierreCaja;