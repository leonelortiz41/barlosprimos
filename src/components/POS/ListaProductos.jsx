import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, Utensils, ChevronRight, X } from 'lucide-react';
import { getImagenUrl, filtrarProductosPorTurno, normalizarTurnoActivo } from '../../services/api.js';

const ListaProductos = ({
  productos,
  filtro,
  setFiltro,
  onSeleccionar,
  inputRef,
  turno = 'NOCHE'
}) => {
  const [categoriaActiva, setCategoriaActiva] = useState('');
  const [imagenesRotas, setImagenesRotas] = useState({});
  const buscadorLocalRef = useRef(null);
  const refBuscador = inputRef ?? buscadorLocalRef;

  const turnoActual = normalizarTurnoActivo(turno);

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

  const manejarKeyDownBusqueda = (e) => {
    if (e.key === 'Enter' && filtroNormalizado && totalResultadosBusqueda === 1) {
      const unicaSeccion = seccionesFiltradas[0];
      const unicoProducto = unicaSeccion?.items?.[0];
      if (unicoProducto) {
        e.preventDefault();
        onSeleccionar(unicoProducto, unicaSeccion.categoria);
      }
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0a0a0a] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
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

        {/* NAVEGADOR DE CATEGORÍAS COMPACTO */}
        {!filtroNormalizado && categorias.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 px-2.5 sm:px-3 pb-2.5">
            {categorias.map((cat) => {
              const activa = categoriaActiva === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoriaActiva(cat)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide whitespace-nowrap transition-all border cursor-pointer ${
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

                    return (
                      <button
                        key={claveProd}
                        type="button"
                        onClick={() => onSeleccionar(p, categoria)}
                        className="group relative bg-gray-900/35 border border-gray-800/70 p-2.5 rounded-xl text-left hover:border-green-500 hover:bg-gray-800/40 transition-all active:scale-[0.98] overflow-hidden cursor-pointer flex flex-col justify-between"
                      >
                        <div>
                          {srcImagen && (
                            <div className="w-full h-20 mb-2 rounded-lg overflow-hidden bg-black/60 border border-white/5">
                              <img
                                src={srcImagen}
                                alt={p.nombre || 'Producto'}
                                loading="lazy"
                                onError={() =>
                                  setImagenesRotas((prev) => ({ ...prev, [claveProd]: true }))
                                }
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            </div>
                          )}

                          <p className="text-[11px] font-black text-gray-100 uppercase leading-tight mb-2 line-clamp-2 group-hover:text-green-400 transition-colors">
                            {p.nombre}
                          </p>
                        </div>

                        <div className="flex items-end justify-between gap-1.5">
                          <div className="flex flex-col">
                            <span className="text-[9px] text-gray-500 font-bold uppercase">
                              Precio
                            </span>
                            <span className="text-green-400 font-black text-sm tracking-tight tabular-nums">
                              ${(Number(p.precio) || 0).toLocaleString('es-AR')}
                            </span>
                          </div>
                          <div className="w-6 h-6 bg-green-500/10 rounded-lg flex items-center justify-center text-green-500 border border-green-500/20 group-hover:bg-green-500 group-hover:text-black transition-all shrink-0">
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