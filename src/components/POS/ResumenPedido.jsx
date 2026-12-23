import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { Trash2, Plus, Minus, User, ShoppingBag, Save, Send, AlertTriangle } from 'lucide-react';
import { normalizarTurnoActivo } from '../../services/api.js';
import {
  STOCK_EVENT_NAME,
  leerStockStorage,
  guardarStockStorage,
  detectarInsumoProducto
} from '../../services/stockInsumos.js';

const ETIQUETAS_INSUMO = {
  panSandwich: 'pan de sándwich',
  panJunior: 'pan Junior',
  panMega: 'pan Mega',
  pizzas: 'pizzas'
};

const ajustarStockInsumo = (turno, item, deltaUnidades) => {
  const insumoKey = detectarInsumoProducto(item);
  if (!insumoKey || !deltaUnidades) return { ok: true, insumoKey: null };

  const turnoNorm = normalizarTurnoActivo(turno);
  const actual = leerStockStorage(turnoNorm);
  const valorActual = actual?.[insumoKey];

  // Si el insumo no fue cargado en el turno (null), no bloquea ni descuenta
  if (typeof valorActual !== 'number') {
    return { ok: true, insumoKey };
  }

  if (deltaUnidades < 0 && valorActual + deltaUnidades < 0) {
    return { ok: false, insumoKey };
  }

  guardarStockStorage(turnoNorm, {
    ...actual,
    [insumoKey]: Math.max(0, valorActual + deltaUnidades)
  });

  return { ok: true, insumoKey };
};

const construirMapaPorId = (items = []) => {
  const mapa = new Map();
  items.forEach((item, index) => {
    const clave = item?.id ?? `idx-${index}-${item?.hidden_nombre ?? item?.nombre ?? ''}`;
    mapa.set(clave, {
      cantidad: Math.max(1, parseInt(item?.cantidad, 10) || 1),
      insumoKey: detectarInsumoProducto(item),
      item
    });
  });
  return mapa;
};

const ResumenPedido = forwardRef(
  (
    {
      cliente,
      setCliente,
      carrito,
      setCarrito,
      onConfirmar,
      esEdicion = false,
      procesando = false,
      turno = 'NOCHE'
    },
    ref
  ) => {
    const [avisoStock, setAvisoStock] = useState('');
    const [stockSnapshot, setStockSnapshot] = useState(() =>
      leerStockStorage(normalizarTurnoActivo(turno))
    );
    const timerAvisoRef = useRef(null);
    const prevItemsRef = useRef(construirMapaPorId(carrito));
    const omitirSyncRef = useRef(false);

    const turnoNorm = normalizarTurnoActivo(turno);

    useEffect(() => {
      setStockSnapshot(leerStockStorage(turnoNorm));

      const handleStockChange = (e) => {
        if (!e?.detail || normalizarTurnoActivo(e.detail.turno) === turnoNorm) {
          setStockSnapshot(e?.detail?.stock ?? leerStockStorage(turnoNorm));
        }
      };

      window.addEventListener(STOCK_EVENT_NAME, handleStockChange);
      return () => window.removeEventListener(STOCK_EVENT_NAME, handleStockChange);
    }, [turnoNorm]);

    useEffect(() => {
      return () => {
        if (timerAvisoRef.current) {
          window.clearTimeout(timerAvisoRef.current);
        }
      };
    }, []);

    // Sincroniza altas confirmadas desde el modal si el padre no usó el ref, sin reponer al vaciar en []
    useEffect(() => {
      const actualMapa = construirMapaPorId(carrito);
      const prevMapa = prevItemsRef.current;

      if (omitirSyncRef.current) {
        omitirSyncRef.current = false;
        prevItemsRef.current = actualMapa;
        return;
      }

      const carritoVaciado = (carrito?.length ?? 0) === 0;
      if (!carritoVaciado) {
        for (const [clave, entry] of actualMapa.entries()) {
          const prevEntry = prevMapa.get(clave);
          const diff = entry.cantidad - (prevEntry?.cantidad ?? 0);
          if (diff > 0 && entry.insumoKey) {
            ajustarStockInsumo(turnoNorm, entry.item, -diff);
          }
        }
      }

      prevItemsRef.current = actualMapa;
    }, [carrito, turnoNorm]);

    const mostrarAvisoSinStock = (insumoKey) => {
      const etiqueta = ETIQUETAS_INSUMO[insumoKey] || 'este producto';
      setAvisoStock(`Ya no hay stock (${etiqueta})`);
      if (timerAvisoRef.current) {
        window.clearTimeout(timerAvisoRef.current);
      }
      timerAvisoRef.current = window.setTimeout(() => {
        setAvisoStock('');
      }, 2400);
    };

    // Llamar esto al confirmar el modal de personalización para descontar una sola vez y validar stock
    useImperativeHandle(
      ref,
      () => ({
        confirmarAltaProducto: (itemConfirmado) => {
          const cantidad = Math.max(1, parseInt(itemConfirmado?.cantidad, 10) || 1);
          const resultado = ajustarStockInsumo(turnoNorm, itemConfirmado, -cantidad);
          if (!resultado.ok) {
            mostrarAvisoSinStock(resultado.insumoKey);
            return false;
          }
          omitirSyncRef.current = true;
          return true;
        }
      }),
      [turnoNorm]
    );

    const modificarCantidadCarrito = (id, delta) => {
      const objetivo = carrito.find((item) => item.id === id);
      if (objetivo) {
        const resultado = ajustarStockInsumo(turnoNorm, objetivo, -delta);
        if (!resultado.ok) {
          mostrarAvisoSinStock(resultado.insumoKey);
          return;
        }
      }

      omitirSyncRef.current = true;
      setCarrito((prevCarrito) =>
        prevCarrito
          .map((item) => {
            if (item.id !== id) return item;

            const cantActual = item.cantidad || 1;
            const nuevaCant = cantActual + delta;

            if (nuevaCant <= 0) return null;

            const precioUnitario =
              typeof item.precioUnitario === 'number'
                ? item.precioUnitario
                : (Number(item.hidden_precio) || 0) / cantActual;

            return {
              ...item,
              cantidad: nuevaCant,
              precioUnitario,
              hidden_precio: Math.round(precioUnitario * nuevaCant)
            };
          })
          .filter(Boolean)
      );
    };

    const eliminarItem = (id) => {
      const objetivo = carrito.find((item) => item.id === id);
      if (objetivo) {
        const cantidad = objetivo.cantidad || 1;
        ajustarStockInsumo(turnoNorm, objetivo, cantidad);
      }

      omitirSyncRef.current = true;
      setCarrito((prevCarrito) => prevCarrito.filter((item) => item.id !== id));
    };

    const totalPedido = carrito.reduce(
      (acc, item) => acc + (Number(item.hidden_precio) || 0),
      0
    );

    const totalUnidades = carrito.reduce(
      (acc, item) => acc + (item.cantidad || 1),
      0
    );

    const puedeConfirmar =
      carrito.length > 0 && Boolean(cliente && cliente.trim()) && !procesando;

    const handleKeyDownCliente = (e) => {
      if (e.key !== 'Enter' || e.nativeEvent?.isComposing) return;
      e.preventDefault();
      if (!puedeConfirmar) return;
      onConfirmar?.();
    };

    return (
      <div className="bg-[#0a0a0a] border border-gray-800 rounded-2xl flex flex-col h-full overflow-hidden shadow-2xl relative">
        {avisoStock && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-red-600 text-white border border-red-300/40 shadow-2xl text-xs font-black uppercase tracking-wide animate-bounce"
          >
            <AlertTriangle size={15} className="shrink-0" />
            <span>{avisoStock}</span>
          </div>
        )}

        <div className="p-4 border-b border-gray-800 bg-gray-900/20 flex-shrink-0">
          <div className="relative group">
            <User
              className={`absolute left-3 top-1/2 -translate-y-1/2 transition-colors ${
                esEdicion
                  ? 'text-blue-500'
                  : 'text-gray-600 group-focus-within:text-orange-500'
              }`}
              size={16}
            />
            <input
              type="text"
              placeholder="NOMBRE DEL CLIENTE / MESA"
              className={`w-full bg-black border rounded-xl py-3 pl-10 pr-4 text-[11px] font-black outline-none placeholder:text-gray-800 uppercase transition-all ${
                esEdicion
                  ? 'border-blue-500/50 text-blue-400 focus:border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.1)]'
                  : 'border-gray-700 text-orange-500 focus:border-orange-500 shadow-[0_0_15px_rgba(249,115,22,0.1)]'
              }`}
              value={cliente}
              onChange={(e) => setCliente(e.target.value.toUpperCase())}
              onKeyDown={handleKeyDownCliente}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          {carrito.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-800 space-y-2 opacity-30">
              <ShoppingBag size={40} strokeWidth={1} />
              <p className="text-[9px] font-black uppercase tracking-[0.2em]">
                Esperando Pedido
              </p>
            </div>
          ) : (
            carrito.map((item) => {
              const cantidad = item.cantidad || 1;
              const subtotal = Math.round(Number(item.hidden_precio) || 0);
              const insumoKey = detectarInsumoProducto(item);
              const rawStock = insumoKey && stockSnapshot ? stockSnapshot[insumoKey] : null;
              const sinStockParaSumar = typeof rawStock === 'number' && rawStock <= 0;

              return (
                <div
                  key={item.id}
                  className={`bg-gray-900/10 border border-gray-800/60 rounded-xl p-3 hover:bg-gray-900/30 transition-colors group ${
                    esEdicion
                      ? 'hover:border-blue-900/50'
                      : 'hover:border-orange-900/50'
                  }`}
                >
                  <div className="flex justify-between items-start gap-4">
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-black text-gray-300 leading-tight uppercase break-words">
                        {item.hidden_nombre}
                      </p>
                      <p
                        className={`${
                          esEdicion ? 'text-blue-400' : 'text-orange-500'
                        } font-black text-sm mt-1`}
                      >
                        ${subtotal.toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => eliminarItem(item.id)}
                      aria-label={`Eliminar ${item.hidden_nombre}`}
                      title="Eliminar ítem"
                      className="p-1.5 text-gray-700 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-all"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="flex justify-between items-center mt-3 pt-2 border-t border-gray-800/40">
                    <span className="text-[8px] font-black text-gray-600 uppercase tracking-widest">
                      Cantidad
                    </span>
                    <div className="flex items-center gap-1 bg-black rounded-lg p-0.5 border border-gray-800">
                      <button
                        type="button"
                        onClick={() => modificarCantidadCarrito(item.id, -1)}
                        aria-label="Restar unidad"
                        title="Restar unidad"
                        className="w-7 h-7 flex items-center justify-center text-gray-500 hover:text-white transition-colors"
                      >
                        <Minus size={12} />
                      </button>
                      <div className="w-8 text-center text-xs font-black text-white">
                        {cantidad}
                      </div>
                      <button
                        type="button"
                        onClick={() => modificarCantidadCarrito(item.id, 1)}
                        aria-disabled={sinStockParaSumar}
                        aria-label="Sumar unidad"
                        title={sinStockParaSumar ? 'Sin stock disponible' : 'Sumar unidad'}
                        className={`w-7 h-7 flex items-center justify-center transition-colors ${
                          sinStockParaSumar
                            ? 'text-red-500/60 cursor-not-allowed'
                            : 'text-gray-500 hover:text-white'
                        }`}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="p-4 border-t-2 border-gray-800 bg-black flex-shrink-0">
          <div className="flex justify-between items-center mb-4">
            <div className="flex flex-col">
              <span className="text-[9px] font-black text-gray-500 uppercase tracking-[0.2em]">
                Total a Pagar
              </span>
              <div className="flex items-baseline gap-1">
                <span className="text-gray-500 font-bold text-sm">$</span>
                <span className="text-3xl font-black text-white tracking-tighter">
                  {Math.round(totalPedido).toLocaleString()}
                </span>
              </div>
            </div>

            <div
              className={`${
                esEdicion
                  ? 'bg-blue-500/10 border-blue-500/20'
                  : 'bg-orange-500/10 border-orange-500/20'
              } px-3 py-1 rounded-full border`}
            >
              <span
                className={`text-[10px] font-black uppercase ${
                  esEdicion ? 'text-blue-400' : 'text-orange-500'
                }`}
              >
                {totalUnidades} {totalUnidades === 1 ? 'Unidad' : 'Unidades'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onConfirmar}
            disabled={!puedeConfirmar}
            className={`w-full py-4 rounded-xl flex flex-col justify-center items-center transition-all active:scale-95 shadow-xl ${
              puedeConfirmar
                ? esEdicion
                  ? 'bg-blue-600 text-white hover:bg-blue-500 shadow-blue-900/40'
                  : 'bg-orange-500 text-black hover:bg-orange-400 shadow-orange-900/40'
                : 'bg-gray-900 text-gray-700 cursor-not-allowed border border-gray-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {esEdicion ? <Save size={18} /> : <Send size={18} />}
              <span className="uppercase font-black text-[13px] tracking-widest">
                {procesando
                  ? 'Procesando...'
                  : esEdicion
                  ? 'Actualizar Pedido'
                  : 'Finalizar Venta'}
              </span>
            </div>
            <span className="text-[8px] font-bold opacity-70 uppercase tracking-tighter mt-0.5">
              {esEdicion
                ? 'Se guardarán los cambios realizados'
                : 'Imprimir Comanda y Guardar en BD'}
            </span>
          </button>
        </div>
      </div>
    );
  }
);

export default ResumenPedido;