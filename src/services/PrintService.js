const escaparHtml = (valor) => {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const limpiarNombre = (nombre) => {
  if (!nombre) return 'producto';
  return escaparHtml(String(nombre).trim().toLowerCase());
};

const extraerNombreSolo = (pedidoData, maxPalabras = 0) => {
  const esObj = typeof pedidoData === 'object' && pedidoData !== null;

  const candidatoDirecto = esObj
    ? pedidoData.cliente ??
      pedidoData.nombreCliente ??
      pedidoData.nombre_cliente ??
      pedidoData.nombre ??
      ''
    : pedidoData ?? '';

  let texto = String(candidatoDirecto).trim();

  if (!texto && esObj && typeof pedidoData.detalleTicket === 'string') {
    const matchTicket = pedidoData.detalleTicket.match(
      /(?:cliente|nombre)\s*:\s*([^·|\n]+)/i
    );
    if (matchTicket?.[1]) {
      texto = matchTicket[1].trim();
    }
  }

  const numeroMesaFallback =
    esObj && pedidoData.mesa
      ? `mesa #${String(pedidoData.mesa).trim()}`
      : 'cliente';

  if (!texto) return numeroMesaFallback;

  // 1. Quita prefijos tipo [WEB] o [MESA #2] y separadores iniciales
  texto = texto
    .replace(/^\[[^\]]*\]\s*/g, '')
    .replace(/^[·|\s]+/g, '')
    .trim();

  // 2. Quita aclaraciones entre paréntesis o corchetes
  texto = texto.replace(/[\[(].*?[\])]/g, ' ').trim();

  // 3. Corta antes del primer separador (·, |, /, guiones con o sin espacios)
  texto = texto.split(/\s*(?:·|\||\/|\s*-\s*|–|—)\s*/)[0].trim();

  // 4. Corta antes de etiquetas o palabras típicas pegadas
  texto = texto
    .split(
      /\s+(?:tel:?|cel:?|wp:?|whatsapp:?|dir:?|direccion:?|dirección:?|envio:?|envío:?|pago:?|total:?|retira)\b/i
    )[0]
    .trim();

  // 5. Limpia separadores residuales y colapsa espacios
  texto = texto.replace(/[·|]+/g, ' ').replace(/\s+/g, ' ').trim();

  if (!texto) return numeroMesaFallback;

  const palabras = texto.split(' ');
  return maxPalabras > 0 ? palabras.slice(0, maxPalabras).join(' ') : texto;
};

const esPedidoMesa = (pedidoData) => {
  if (!pedidoData || typeof pedidoData !== 'object') return false;

  const camposMesa = [
    pedidoData.mesa,
    pedidoData.tipo,
    pedidoData.modalidad,
    pedidoData.tipo_pedido,
    pedidoData.tipoPedido,
    pedidoData.lugar,
    pedidoData.origen
  ];

  const tieneCampoMesa = camposMesa.some((val) => {
    if (val === undefined || val === null || val === '') return false;
    if (typeof val === 'number') return val > 0;
    return String(val).toLowerCase().includes('mesa');
  });

  if (tieneCampoMesa) return true;

  const textosCombinados = [
    pedidoData.cliente,
    pedidoData.detalleTicket,
    typeof pedidoData.detalle === 'string' ? pedidoData.detalle : ''
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return /\bmesa\b/.test(textosCombinados);
};

const obtenerEtiquetaMesaCocina = (pedidoData) => {
  const mesaDirecta = pedidoData?.mesa;
  if (mesaDirecta !== undefined && mesaDirecta !== null && String(mesaDirecta).trim() !== '') {
    const limp = String(mesaDirecta).replace(/^mesa\s*#?\s*/i, '').trim();
    return limp ? `mesa #${limp.toLowerCase()}` : 'mesa';
  }

  const textoFuente = `${pedidoData?.cliente ?? ''} ${pedidoData?.detalleTicket ?? ''}`;
  const match = textoFuente.match(/\bmesa\s*#?\s*([a-z0-9]+)/i);
  if (match?.[1]) {
    return `mesa #${match[1].toLowerCase()}`;
  }

  return 'mesa';
};

const parsearItemsPedido = (pedidoData) => {
  const fuente = pedidoData?.pedido ?? pedidoData?.detalle;

  if (Array.isArray(fuente)) {
    return fuente;
  }

  if (typeof fuente === 'string' && fuente.trim() !== '') {
    const str = fuente.trim();
    if (str.startsWith('[') || str.startsWith('{')) {
      try {
        const normalizado = str.includes('}{')
          ? `[${str.replace(/\}\s*\{/g, '},{')}]`
          : str.startsWith('[')
          ? str
          : `[${str}]`;
        const parsed = JSON.parse(normalizado);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {
        console.error('Error al parsear items del pedido:', e);
      }
    }
  }

  return [];
};

const parsearNumeroPago = (raw) => {
  const limpio = String(raw || '').replace(/,/g, '.').trim();
  const n = parseFloat(limpio);
  return Number.isFinite(n) ? n : 0;
};

const analizarPago = (pagado, importeTotal = 0) => {
  const total = Math.max(0, parseFloat(importeTotal) || 0);
  const raw = String(pagado ?? '').trim();
  const upper = raw.toUpperCase();

  if (!raw || raw === '0' || pagado === 0 || pagado === false) {
    return {
      tipo: 'PENDIENTE',
      pagadoCompleto: false,
      transf: 0,
      efec: 0,
      resta: total,
      raw: ''
    };
  }

  if (upper === 'TRANSF') {
    return {
      tipo: 'TRANSF',
      pagadoCompleto: true,
      transf: total,
      efec: 0,
      resta: 0,
      raw
    };
  }

  if (upper === 'EFECTIVO' || raw === '1' || pagado === 1 || pagado === true) {
    return {
      tipo: 'EFECTIVO',
      pagadoCompleto: true,
      transf: 0,
      efec: total,
      resta: 0,
      raw
    };
  }

  const matchTransf = upper.match(/TRANSF\s+([\d.,]+)/);
  const matchEfec = upper.match(/EFEC(?:TIVO)?\s+([\d.,]+)/);
  const matchResta = upper.match(/RESTA\s+([\d.,]+)/);

  const transf = matchTransf ? parsearNumeroPago(matchTransf[1]) : 0;
  const efec = matchEfec ? parsearNumeroPago(matchEfec[1]) : 0;

  if (upper.startsWith('PARCIAL')) {
    const abonado = transf + efec;
    const resta = matchResta
      ? parsearNumeroPago(matchResta[1])
      : Math.max(0, total - abonado);

    return {
      tipo: 'PARCIAL',
      pagadoCompleto: resta <= 0.01,
      transf,
      efec,
      resta,
      raw
    };
  }

  if (upper.startsWith('MIXTO')) {
    return {
      tipo: 'MIXTO',
      pagadoCompleto: true,
      transf,
      efec,
      resta: 0,
      raw
    };
  }

  return {
    tipo: 'OTRO',
    pagadoCompleto: true,
    transf: 0,
    efec: 0,
    resta: 0,
    raw
  };
};

const esPedidoPagado = (pagado) => {
  const info = analizarPago(pagado);
  return info.tipo !== 'PENDIENTE' && info.pagadoCompleto;
};

const obtenerEtiquetaPagoCliente = (pagado, importeTotal = 0) => {
  const info = analizarPago(pagado, importeTotal);
  if (info.tipo === 'TRANSF') return 'pagado (transf)';
  if (info.tipo === 'EFECTIVO') return 'pagado (efectivo)';
  if (info.tipo === 'MIXTO') {
    const partes = [];
    if (info.transf > 0) partes.push(`transf $${Math.round(info.transf)}`);
    if (info.efec > 0) partes.push(`efec $${Math.round(info.efec)}`);
    return partes.length > 0 ? `mixto (${partes.join(' + ')})` : 'pagado (mixto)';
  }
  if (info.tipo === 'PARCIAL') {
    const partes = [];
    if (info.transf > 0) partes.push(`transf $${Math.round(info.transf)}`);
    if (info.efec > 0) partes.push(`efec $${Math.round(info.efec)}`);
    const base = partes.length > 0 ? partes.join(' + ') : 'parcial';
    return `parcial (${base} · resta $${Math.round(info.resta)})`;
  }
  return info.raw ? info.raw.toLowerCase() : '';
};

const calcularSugerenciaVuelto = (montoCobrar, billeteBase = 10000) => {
  const monto = Math.max(0, Math.round(Number(montoCobrar) || 0));
  if (monto <= 0) return 0;
  const paso = billeteBase === 20000 ? 20000 : 10000;
  const techo = monto <= paso ? paso : Math.ceil(monto / paso) * paso;
  return Math.max(0, techo - monto);
};

const abrirYImprimirHtml = (html) => {
  const ancho = window.screen?.availWidth || 1280;
  const alto = window.screen?.availHeight || 800;

  const ventanaImpresion = window.open(
    '',
    '_blank',
    `width=${ancho},height=${alto},top=0,left=0,scrollbars=yes,resizable=yes`
  );

  if (!ventanaImpresion) {
    alert('Permití las ventanas emergentes en el navegador para imprimir la comanda.');
    return;
  }

  try {
    ventanaImpresion.moveTo(0, 0);
    ventanaImpresion.resizeTo(ancho, alto);
    ventanaImpresion.focus();
  } catch (e) {
    // Ignorado si el navegador restringe moveTo/resizeTo
  }

  ventanaImpresion.document.open();
  ventanaImpresion.document.write(html);
  ventanaImpresion.document.close();
};

const ESTILOS_BASE_TERMICA = `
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
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .header {
    text-align: center;
    border-bottom: 2px dashed #000;
    margin-bottom: 8px;
    padding-bottom: 5px;
  }
  .corte-final {
    margin-top: 28px;
    padding-top: 8px;
    border-top: 2px dashed #000;
    text-align: center;
    font-size: 11px;
    letter-spacing: 1px;
  }
`;

const SCRIPT_IMPRESION = `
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
`;

export const imprimirComanda = (pedidoData, tipo = 'COCINA') => {
  if (!pedidoData) return;

  const esCliente = tipo === 'CLIENTE';
  const esMesa = !esCliente && esPedidoMesa(pedidoData);
  const etiquetaMesa = esMesa ? obtenerEtiquetaMesaCocina(pedidoData) : '';
  const itemsArray = parsearItemsPedido(pedidoData);

  const totalCalculado =
    Number(
      pedidoData.importe ??
        itemsArray.reduce(
          (acc, item) => acc + (parseFloat(item.hidden_precio ?? item.precio ?? 0) || 0),
          0
        )
    ) || 0;

  const etiquetaPago = esCliente
    ? obtenerEtiquetaPagoCliente(pedidoData.pagado, totalCalculado)
    : '';

  const filasProductos =
    itemsArray.length > 0
      ? itemsArray
          .map((item) => {
            const cant = Math.max(1, parseInt(item.cantidad || 1, 10));
            const subtotal = parseFloat(item.hidden_precio ?? item.precio ?? 0) || 0;
            const precioUnitario = subtotal / cant;
            const nombreItem = limpiarNombre(item.hidden_nombre ?? item.nombre);

            return `
              <tr class="item-row">
                <td class="col-cant"><strong>${cant}x</strong></td>
                <td class="nom-prod">
                  <strong>${nombreItem}</strong>
                  ${
                    esCliente
                      ? `<div class="pu-linea">c/u: $${Math.round(precioUnitario)}</div>`
                      : ''
                  }
                </td>
                <td class="col-importe">
                  <strong>${esCliente ? `$${Math.round(subtotal)}` : ''}</strong>
                </td>
              </tr>
            `;
          })
          .join('')
      : pedidoData.detalle
      ? `
          <tr class="item-row">
            <td class="nom-prod" colspan="3">
              <strong>${limpiarNombre(pedidoData.detalle)}</strong>
            </td>
          </tr>
        `
      : '';

  const idCrudo =
    pedidoData.id ??
    pedidoData.id_pedido ??
    pedidoData.idPedido ??
    pedidoData.nro ??
    pedidoData.numero;

  const numeroPedido =
    idCrudo !== undefined && idCrudo !== null && String(idCrudo).trim() !== ''
      ? escaparHtml(idCrudo)
      : 'S/N';

  const nombreCocina = limpiarNombre(extraerNombreSolo(pedidoData, 0));

  const contenido = `
    <html>
      <head>
        <style>
          ${ESTILOS_BASE_TERMICA}
          .subtitulo-local {
            font-size: 10px;
            letter-spacing: 1px;
            margin-top: 2px;
          }
          .info-interna {
            text-align: center;
            border: 2px solid #000;
            margin: 6px 0 8px 0;
            padding: 5px 4px;
            overflow-wrap: anywhere;
            word-break: break-word;
          }
          .linea-mesa {
            margin-top: 3px;
            font-size: 13px;
          }
          .tabla { width: 100%; border-collapse: collapse; }
          .item-row { border-bottom: 1px dotted #000; }
          .item-row td { padding: 5px 0; vertical-align: top; }
          .col-cant { font-size: 16px; width: 32px; }
          .nom-prod { font-size: 15px; padding-right: 4px; }
          .pu-linea { font-size: 11px; margin-top: 2px; }
          .col-importe { font-size: 14px; text-align: right; white-space: nowrap; }
          .total-box {
            margin-top: 10px;
            border: 2px solid #000;
            padding: 6px;
            display: flex;
            justify-content: space-between;
            align-items: baseline;
          }
          .total-label { font-size: 12px; }
          .total-monto { font-size: 24px; }
          .metodo-pago {
            font-size: 11px;
            text-align: center;
            margin-top: 7px;
            padding: 3px;
            border: 1px solid #000;
          }
        </style>
      </head>
      <body>
        ${
          esCliente
            ? `
          <div class="header">
            <div style="font-size: 18px;">bar los primos</div>
            <div class="subtitulo-local">comprobante</div>
          </div>
        `
            : `
          <div class="info-interna">
            <strong>#${numeroPedido}</strong><br>
            <strong>${nombreCocina}</strong>
            ${esMesa ? `<div class="linea-mesa"><strong>${escaparHtml(etiquetaMesa)}</strong></div>` : ''}
          </div>
        `
        }

        <table class="tabla">
          <tbody>
            ${filasProductos}
          </tbody>
        </table>

        ${
          esCliente
            ? `
          <div class="total-box">
            <span class="total-label">total</span>
            <span class="total-monto">$${Math.round(totalCalculado)}</span>
          </div>
          ${
            etiquetaPago
              ? `<div class="metodo-pago">*** ${escaparHtml(etiquetaPago)} ***</div>`
              : ''
          }
        `
            : ''
        }

        <div class="corte-final"></div>

        ${SCRIPT_IMPRESION}
      </body>
    </html>
  `;

  abrirYImprimirHtml(contenido);
};

// --- 2. FUNCIÓN PARA HOJA DE RUTA (REPARTIDOR) ---
export const imprimirHojaRuta = (nombreRepartidor, pedidos = [], opciones = {}) => {
  const listaPedidos = Array.isArray(pedidos) ? pedidos : [];
  const billeteBase = Number(opciones.billeteBase) || 10000;

  let totalCobranzaEfectivo = 0;
  let totalFondoVuelto = 0;

  const bloquesPedidosHtml = listaPedidos
    .map((p) => {
      const importe = parseFloat(p.importe) || 0;
      const infoPago = analizarPago(p.pagado, importe);
      const esPagoJusto = parseInt(p.pj, 10) === 1;

      let montoACobrar = 0;
      let bloquePagoHtml = '';

      if (infoPago.tipo === 'TRANSF' || infoPago.tipo === 'EFECTIVO') {
        bloquePagoHtml = `<strong>*** ya pagó ***</strong>`;
      } else if (infoPago.tipo === 'MIXTO') {
        montoACobrar = infoPago.efec;
        bloquePagoHtml =
          montoACobrar > 0
            ? `<strong><span style="font-size: 18px;">cobrar: $${Math.round(montoACobrar)}</span></strong>`
            : `<strong>*** ya pagó ***</strong>`;
      } else if (infoPago.tipo === 'PARCIAL') {
        montoACobrar = infoPago.resta;
        bloquePagoHtml =
          montoACobrar > 0
            ? `<strong><span style="font-size: 18px;">cobrar: $${Math.round(
                montoACobrar
              )} ${esPagoJusto ? '(pj)' : ''}</span></strong>`
            : `<strong>*** ya pagó ***</strong>`;
      } else {
        montoACobrar = importe;
        bloquePagoHtml = `<strong><span style="font-size: 18px;">cobrar: $${Math.round(
          montoACobrar
        )} ${esPagoJusto ? '(pj)' : ''}</span></strong>`;
      }

      const vueltoExplicito = p.vuelto ?? p.cambio;
      const vueltoPedido =
        !esPagoJusto && montoACobrar > 0
          ? vueltoExplicito !== undefined && vueltoExplicito !== null && vueltoExplicito !== ''
            ? Math.max(0, parseFloat(vueltoExplicito) || 0)
            : calcularSugerenciaVuelto(montoACobrar, billeteBase)
          : 0;

      totalCobranzaEfectivo += montoACobrar;
      totalFondoVuelto += vueltoPedido;

      let listaBebidas = [];
      const productos = parsearItemsPedido(p);

      if (productos.length > 0) {
        listaBebidas = productos.filter((item) => {
          const clase = String(item.hidden_clase ?? item.clase ?? '').toLowerCase();
          return clase === 'bebidas';
        });
      } else if (typeof p.detalle === 'string' && p.detalle.toUpperCase().includes('BEBIDA')) {
        listaBebidas = [
          { cantidad: '', hidden_nombre: 'revisar bebidas (error de lectura)' }
        ];
      }

      const nombrePedido = limpiarNombre(extraerNombreSolo(p, 0));

      return `
        <div class="pedido">
          <strong>${nombrePedido}</strong><br>
          ${bloquePagoHtml}
          ${
            vueltoPedido > 0
              ? `<div style="font-size: 14px; margin-top: 2px;">vuelto: $${Math.round(vueltoPedido)}</div>`
              : ''
          }
          ${
            listaBebidas.length > 0
              ? `
            <div class="aviso-bebida">
              <strong class="alerta-titulo">⚠️ lleva bebida ⚠️</strong>
              ${listaBebidas
                .map((b) => {
                  const cantTexto = b.cantidad ? `${escaparHtml(b.cantidad)}x ` : '';
                  const nomBebida = limpiarNombre(b.hidden_nombre ?? b.nombre);
                  return `<div class="bebida-item">${cantTexto}${nomBebida}</div>`;
                })
                .join('')}
            </div>
          `
              : ''
          }
        </div>
      `;
    })
    .join('');

  const totalARendir = totalCobranzaEfectivo + totalFondoVuelto;

  const contenido = `
    <html>
      <head>
        <style>
          ${ESTILOS_BASE_TERMICA}
          .pedido { border-bottom: 1px dotted #000; padding: 8px 0; }
          .aviso-bebida {
            margin-top: 5px;
            padding: 4px;
            border: 2px solid #000;
            background-color: #fff;
            text-align: left;
          }
          .alerta-titulo {
            display: block;
            text-align: center;
            font-size: 12px;
            border-bottom: 1px solid #000;
            margin-bottom: 3px;
          }
          .bebida-item { font-size: 14px; }
        </style>
      </head>
      <body>
        <div class="header"><strong>${limpiarNombre(nombreRepartidor)}</strong></div>
        ${bloquesPedidosHtml}

        <div style="text-align: right; margin-top: 10px; border: 2px solid #000; padding: 5px;">
          <small>vuelto dado: $${Math.round(totalFondoVuelto)}</small><br>
          <small>total a rendir:</small><br>
          <span style="font-size: 22px;">$${Math.round(totalARendir)}</span>
        </div>

        <div class="corte-final">- - - - - - - - - - - -</div>
        ${SCRIPT_IMPRESION}
      </body>
    </html>
  `;

  abrirYImprimirHtml(contenido);
};