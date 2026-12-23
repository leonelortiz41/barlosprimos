import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, Utensils, ChevronRight, X, AlertTriangle } from 'lucide-react';
import { getImagenUrl, filtrarProductosPorTurno, normalizarTurnoActivo } from '../../services/api.js';
import {
  STOCK_EVENT_NAME,
  leerStockStorage,
  detectarInsumoProducto
} from '../../services/stockInsumos.js';

const ETIQUETAS_INSUMO = {
  panSandwich: 'pan de sándwich',
  panJunior: 'pan Junior',
  panMega: 'pan Mega',
  pizzas: 'pizzas'
};

const detectarInsumoItemSeguro = (item) =>
  detectarInsumoProducto(item, item?.hidden_clase ?? item?.clase ?? item?.categoria ?? '');

const ListaProductos = ({
  productos,
  filtro,
  setFiltro,
  onSeleccionar,
  inputRef,
  turno = 'NOCHE',
  stockInsumos,
  carrito = []
}) => {
  const [categoriaActiva, setCategoriaActiva] = useState('');
  const [imagenesRotas, setImagenesRotas] = useState({});
  const [avisoStock, setAvisoStock] = useState('');
  const buscadorLocalRef = useRef(null);
  const timerAvisoRef = useRef(null);
  const refBuscador = inputRef ?? buscadorLocalRef;

  const turnoActual = normalizarTurnoActivo(turno);
  const [stockInterno, setStockInterno] = useState(() => leerStockStorage(turnoActual));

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

  useEffect(() => {
    return () => {
      if (timerAvisoRef.current) {
        window.clearTimeout(timerAvisoRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setStockInterno(leerStockStorage(turnoActual));

    const handleStockChange = (e) => {
      if (!e?.detail || normalizarTurnoActivo(e.detail.turno) === turnoActual) {
        setStockInterno(e?.detail?.stock ?? leerStockStorage(turnoActual));
      }
    };

    window.addEventListener(STOCK_EVENT_NAME, handleStockChange);
    return () => window.removeEventListener(STOCK_EVENT_NAME, handleStockChange);
  }, [turnoActual]);

  const stockActivo = stockInsumos ?? stockInterno;

  // Unidades ya cargadas en el carrito por insumo (fallback si el padre no muta stockInsumos)
  const enCarritoPorInsumo = useMemo(() => {
    const mapa = { panSandwich: 0, panJunior: 0, panMega: 0, pizzas: 0 };
    for (const item of carrito ?? []) {
      const key = detectarInsumoItemSeguro(item);
      if (key) {
        mapa[key] += Math.max(1, parseInt(item?.cantidad, 10) || 1);
      }
    }
    return mapa;
  }, [carrito]);

  useEffect(() => {
    const enfocarBuscador = () => {
      const el = refBuscador?.current;
      if (!el || typeof el.focus !== 'function') return;
      el.focus({ preventScroll: true });
      if (typeof el.select === 'function' && el.value) {
        el.select();
      }
    };

    const rafId = window.requestAnimationFrame(enfocarBuscador);
    return () => window.cancelAnimationFrame(rafId);
  }, [refBuscador]);

  const productosPorTurno = useMemo(() => {
    const entradas = Object.entries(productos ?? {});
    const ordenadas = [...entradas].sort(([catA], [catB]) => {
      const prioA = String(catA).toLowerCase() === 'menus' ? 0 : 1;
      const prioB = String(catB).toLowerCase() === 'menus' ? 0 : 1;
      return prioA - prioB;
    });

    const resultado = {};
    for (const [categoria, lista] of ordenadas) {
      const visibles = filtrarProductosPorTurno(lista, turnoActual);
      if (visibles.length > 0) {
        resultado[categoria] = visibles;
      }
    }
    return resultado;
  }, [productos, turnoActual]);

  const categorias = useMemo(() => Object.keys(productosPorTurno), [productosPorTurno]);
  const hayProductosCargados = useMemo(
    () => Object.keys(productos ?? {}).length > 0,
    [productos]
  );

  useEffect(() => {
    if (categorias.length === 0) {
      if (categoriaActiva) setCategoriaActiva('');
      return;
    }
    if (!categoriaActiva || !categorias.includes(categoriaActiva)) {
      setCategoriaActiva(categorias[0]);
    }
  }, [categorias, categoriaActiva]);

  const filtroNormalizado = (filtro || '').trim().toUpperCase();

  const seccionesFiltradas = useMemo(() => {
    return Object.entries(productosPorTurno)
      .filter(([categoria]) => (filtroNormalizado ? true : categoria === categoriaActiva))
      .map(([categoria, lista]) => {
        const items = (lista ?? []).filter((p) =>
          String(p?.nombre ?? '').toUpperCase().includes(filtroNormalizado)
        );
        return { categoria, items };
      })
      .filter((sec) => sec.items.length > 0);
  }, [productosPorTurno, filtroNormalizado, categoriaActiva]);

  const totalResultadosBusqueda = useMemo(
    () => seccionesFiltradas.reduce((acc, sec) => acc + sec.items.length, 0),
    [seccionesFiltradas]
  );

  const obtenerStockDisponible = (producto, categoria, baseStock) => {
    const insumoKey = detectarInsumoProducto(producto, categoria);
    if (!insumoKey || !baseStock) return { insumoKey, disponible: null };
    const rawStock = baseStock[insumoKey];
    if (typeof rawStock !== 'number') return { insumoKey, disponible: null };
    return { insumoKey, disponible: Math.max(0, rawStock) };
  };

  const manejarSeleccionProducto = (producto, categoria) => {
    const base = stockActivo ?? leerStockStorage(turnoActual);
    const { insumoKey, disponible } = obtenerStockDisponible(producto, categoria, base);

    if (insumoKey && typeof disponible === 'number') {
      const reservado = !stockInsumos ? enCarritoPorInsumo[insumoKey] || 0 : 0;
      const restante = Math.max(0, disponible - reservado);
      if (restante <= 0) {
        mostrarAvisoSinStock(insumoKey);
        return;
      }
    }

    // No descuenta aquí: el descuento definitivo ocurre al confirmar en ResumenPedido / modal
    onSeleccionar(producto, categoria);
  };

  const manejarKeyDownBusqueda = (e) => {
    if (e.key === 'Enter' && filtroNormalizado && totalResultadosBusqueda === 1) {
      const unicaSeccion = seccionesFiltradas[0];
      const unicoProducto = unicaSeccion?.items?.[0];
      if (unicoProducto) {
        e.preventDefault();
        manejarSeleccionProducto(unicoProducto, unicaSeccion.categoria);
      }
    }
  };

  return (
    <div className="relative flex flex-col h-full bg-[#0a0a0a] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
      {/* TOAST FLOTANTE SIN STOCK */}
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

      {/* CABECERA COMPACTA: BUSCADOR Y TABS */}
      <div className="border-b border-gray-800 bg-gray-900/20 shrink-0">
        <div className="p-2.5 sm:p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Utensils className="text-green-500" size={15} />
              <h2 className="text-[11px] font-black uppercase tracking-widest text-white">
                Carta Digital
              </h2>
            </div>

            {filtroNormalizado && (
              <span className="text-[10px] bg-green-500 text-black px-2 py-0.5 rounded-full font-black uppercase">
                {totalResultadosBusqueda} {totalResultadosBusqueda === 1 ? 'resultado' : 'resultados'}
              </span>
            )}
          </div>

          <div className="relative flex items-center">
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none"
            />
            <input
              ref={refBuscador}
              type="text"
              autoFocus
              placeholder="BUSCAR COMIDA..."
              value={filtro}
              onChange={(e) => setFiltro(e.target.value.toUpperCase())}
              onKeyDown={manejarKeyDownBusqueda}
              className="w-full bg-black border border-gray-700 rounded-xl py-1.5 pl-8 pr-8 text-xs font-bold text-white focus:border-green-500 outline-none transition-all placeholder:text-gray-600"
            />
            {filtro && (
              <button
                type="button"
                onClick={() => {
                  setFiltro('');
                  refBuscador?.current?.focus();
                }}
                className="absolute right-2 p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                title="Limpiar búsqueda"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* NAVEGADOR DE CATEGORÍAS UNO A LA PAR */}
        {!filtroNormalizado && categorias.length > 0 && (
          <div className="px-2.5 sm:px-3 pb-2.5 overflow-x-auto">
            <div className="grid grid-flow-col auto-cols-fr gap-1.5 min-w-full">
              {categorias.map((cat) => {
                const activa = categoriaActiva === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoriaActiva(cat)}
                    className={`w-full h-full px-2.5 py-2 rounded-lg text-[10px] font-black uppercase tracking-wide whitespace-nowrap flex items-center justify-center text-center transition-all border cursor-pointer ${
                      activa
                        ? 'bg-green-500 text-black border-green-500 shadow-sm shadow-green-500/20'
                        : 'bg-gray-900/60 text-gray-400 border-gray-800 hover:text-white hover:border-gray-600'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* CUERPO DE LA CARTA */}
      <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 custom-scrollbar bg-black/40">
        {!hayProductosCargados ? (
          <div className="text-center py-16">
            <div className="w-11 h-11 bg-gray-900 rounded-full flex items-center justify-center mx-auto mb-3 border border-gray-800">
              <Utensils size={18} className="text-gray-700" />
            </div>
            <p className="text-gray-600 font-black text-[11px] uppercase tracking-[0.25em]">
              Cargando carta...
            </p>
          </div>
        ) : categorias.length === 0 ? (
          <div className="text-center py-14">
            <p className="text-gray-400 font-black text-xs uppercase">
              No hay productos asignados al turno {turnoActual === 'MEDIODIA' ? 'Mediodía' : 'Noche'}
            </p>
          </div>
        ) : seccionesFiltradas.length === 0 ? (
          <div className="text-center py-14 space-y-2.5">
            <p className="text-gray-400 font-black text-xs uppercase">
              No hay comidas que coincidan con &ldquo;{filtroNormalizado}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => {
                setFiltro('');
                refBuscador?.current?.focus();
              }}
              className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-[10px] font-black uppercase text-green-400 cursor-pointer"
            >
              Ver categoría {categoriaActiva || 'completa'}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {seccionesFiltradas.map(({ categoria, items }) => (
              <div key={categoria}>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 bg-green-500 rounded-full" />
                    {categoria}
                  </h3>
                  <span className="text-[10px] text-gray-500 font-bold tabular-nums">
                    {items.length} {items.length === 1 ? 'ITEM' : 'ITEMS'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                  {items.map((p) => {
                    const claveProd = `${categoria}-${p.id}`;
                    const srcImagen = !imagenesRotas[claveProd] ? getImagenUrl(p.imagen) : '';

                    const { insumoKey, disponible } = obtenerStockDisponible(
                      p,
                      categoria,
                      stockActivo
                    );
                    const reservado = !stockInsumos && insumoKey ? enCarritoPorInsumo[insumoKey] || 0 : 0;
                    const cantidadStock =
                      typeof disponible === 'number'
                        ? Math.max(0, disponible - reservado)
                        : null;
                    const umbral = stockActivo?.umbralAviso ?? 5;

                    const sinStock = cantidadStock !== null && cantidadStock <= 0;
                    const stockBajo =
                      cantidadStock !== null && cantidadStock > 0 && cantidadStock <= umbral;

                    const cardColorClass = sinStock
                      ? 'bg-red-950/60 border-red-500 opacity-75 cursor-not-allowed shadow-[0_0_16px_rgba(239,68,68,0.2)]'
                      : stockBajo
                      ? 'bg-amber-500/15 border-amber-400/70 hover:border-amber-300 hover:bg-amber-500/25 cursor-pointer shadow-[0_0_12px_rgba(245,158,11,0.15)]'
                      : 'bg-gray-900/35 border-gray-800/70 hover:border-green-500 hover:bg-gray-800/40 cursor-pointer';

                    const tituloColorClass = sinStock
                      ? 'text-red-200'
                      : stockBajo
                      ? 'text-amber-100 group-hover:text-amber-50'
                      : 'text-gray-100 group-hover:text-green-400';

                    const precioColorClass = sinStock
                      ? 'text-red-300'
                      : stockBajo
                      ? 'text-amber-300'
                      : 'text-green-400';

                    const flechaColorClass = sinStock
                      ? 'bg-red-500/20 text-red-300 border-red-500/40'
                      : stockBajo
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/40 group-hover:bg-amber-400 group-hover:text-black'
                      : 'bg-green-500/10 text-green-500 border-green-500/20 group-hover:bg-green-500 group-hover:text-black';

                    return (
                      <button
                        key={claveProd}
                        type="button"
                        aria-disabled={sinStock}
                        onClick={() => manejarSeleccionProducto(p, categoria)}
                        className={`group relative border p-2.5 rounded-xl text-left transition-all active:scale-[0.98] overflow-hidden flex flex-col justify-between ${cardColorClass}`}
                      >
                        <div>
                          {(sinStock || stockBajo) && (
                            <div
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 mb-1.5 rounded-md text-[9px] font-black uppercase tracking-wider ${
                                sinStock ? 'bg-red-600 text-white' : 'bg-amber-400 text-black'
                              }`}
                            >
                              <AlertTriangle size={10} />
                              <span>{sinStock ? 'Sin stock' : `Quedan ${cantidadStock}`}</span>
                            </div>
                          )}

                          {srcImagen && (
                            <div className="w-full h-20 mb-2 rounded-lg overflow-hidden bg-black/60 border border-white/5">
                              <img
                                src={srcImagen}
                                alt={p.nombre || 'Producto'}
                                loading="lazy"
                                onError={() =>
                                  setImagenesRotas((prev) => ({ ...prev, [claveProd]: true }))
                                }
                                className={`w-full h-full object-cover transition-transform duration-300 ${
                                  sinStock ? 'opacity-50 grayscale' : 'group-hover:scale-105'
                                }`}
                              />
                            </div>
                          )}

                          <p
                            className={`text-[11px] font-black uppercase leading-tight mb-2 line-clamp-2 transition-colors ${tituloColorClass}`}
                          >
                            {p.nombre}
                          </p>
                        </div>

                        <div className="flex items-end justify-between gap-1.5">
                          <div className="flex flex-col">
                            <span className="text-[9px] text-gray-400 font-bold uppercase">
                              Precio
                            </span>
                            <span
                              className={`font-black text-sm tracking-tight tabular-nums ${precioColorClass}`}
                            >
                              ${(Number(p.precio) || 0).toLocaleString('es-AR')}
                            </span>
                          </div>
                          <div
                            className={`w-6 h-6 rounded-lg flex items-center justify-center border transition-all shrink-0 ${flechaColorClass}`}
                          >
                            <ChevronRight size={13} strokeWidth={3.5} />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ListaProductos;