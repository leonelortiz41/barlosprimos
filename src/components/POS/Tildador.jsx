import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Plus, Minus, Check, X, Info, AlertTriangle } from 'lucide-react';
import { normalizarTurnoActivo } from '../../services/api.js';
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

const Tildador = ({
  config,
  setConfig,
  onAgregar,
  adicionalesDB = [],
  turno = 'NOCHE',
  resumenRef
}) => {
  const [avisoStock, setAvisoStock] = useState('');
  const [stockTurno, setStockTurno] = useState(() =>
    leerStockStorage(normalizarTurnoActivo(turno))
  );
  const timerAvisoRef = useRef(null);

  const turnoNorm = normalizarTurnoActivo(turno);

  useEffect(() => {
    setStockTurno(leerStockStorage(turnoNorm));

    const handleStockChange = (e) => {
      if (!e?.detail || normalizarTurnoActivo(e.detail.turno) === turnoNorm) {
        setStockTurno(e?.detail?.stock ?? leerStockStorage(turnoNorm));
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

  const mostrarAviso = useCallback((mensaje) => {
    setAvisoStock(mensaje);
    if (timerAvisoRef.current) {
      window.clearTimeout(timerAvisoRef.current);
    }
    timerAvisoRef.current = window.setTimeout(() => {
      setAvisoStock('');
    }, 2400);
  }, []);

  const cerrarTildador = useCallback(() => {
    setConfig((prev) => ({ ...prev, nombre: '' }));
  }, [setConfig]);

  const confirmarPersonalizacion = useCallback(() => {
    if (!config?.nombre) return;

    const insumoKey = detectarInsumoProducto(
      {
        nombre: config.nombre,
        hidden_nombre: config.nombre,
        hidden_clase: config.categoria ?? config.clase ?? ''
      },
      config.categoria ?? config.clase ?? ''
    );

    const cantidad = Math.max(1, parseInt(config?.cantidad, 10) || 1);
    const actualStock = leerStockStorage(turnoNorm);
    const disponible = insumoKey ? actualStock?.[insumoKey] : null;

    if (insumoKey && typeof disponible === 'number' && disponible < cantidad) {
      const etiqueta = ETIQUETAS_INSUMO[insumoKey] || 'este producto';
      mostrarAviso(`Ya no hay stock (${etiqueta})`);
      return;
    }

    if (resumenRef?.current?.confirmarAltaProducto) {
      const ok = resumenRef.current.confirmarAltaProducto({
        id: config.id,
        nombre: config.nombre,
        hidden_nombre: config.nombre,
        hidden_clase: config.categoria ?? config.clase ?? '',
        cantidad
      });
      if (!ok) return;
    }

    onAgregar?.();
  }, [config, turnoNorm, resumenRef, onAgregar, mostrarAviso]);

  useEffect(() => {
    if (!config?.nombre) return;

    const handleTeclas = (e) => {
      if (e.repeat) return;
      const tag = e.target?.tagName?.toLowerCase();
      const esCampoTexto = tag === 'input' || tag === 'textarea' || e.target?.isContentEditable;

      if (e.key === 'Escape') {
        e.preventDefault();
        cerrarTildador();
      } else if (e.key === 'Enter' && !esCampoTexto) {
        e.preventDefault();
        confirmarPersonalizacion();
      }
    };

    window.addEventListener('keydown', handleTeclas);
    return () => window.removeEventListener('keydown', handleTeclas);
  }, [config?.nombre, cerrarTildador, confirmarPersonalizacion]);

  if (!config?.nombre) return null;

  const modificarCantidad = (extra, valor) => {
    const agregadosActuales = config.agregados || {};
    const actual = agregadosActuales[extra] || 0;
    if (actual + valor < 0) return;

    setConfig({
      ...config,
      agregados: { ...agregadosActuales, [extra]: actual + valor }
    });
  };

  const toggleIngrediente = (ing) => {
    const ingredientesActuales = config.ingredientes || {};
    setConfig({
      ...config,
      ingredientes: { ...ingredientesActuales, [ing]: !ingredientesActuales[ing] }
    });
  };

  const calcularTotalAdicionales = () => {
    let extraTotal = 0;
    const agregadosActuales = config.agregados || {};
    Object.entries(agregadosActuales).forEach(([nombreExtra, cantidad]) => {
      const infoExtra = adicionalesDB.find(
        (a) => String(a.atributo || '').toUpperCase() === String(nombreExtra || '').toUpperCase()
      );
      const precioUnitario = infoExtra ? parseFloat(infoExtra.valor) : 0;
      extraTotal += (Number.isFinite(precioUnitario) ? precioUnitario : 0) * cantidad;
    });
    return extraTotal;
  };

  const precioFinal = Math.floor(Number(config.precioBase) || 0) + calcularTotalAdicionales();

  const insumoKey = detectarInsumoProducto(
    {
      nombre: config.nombre,
      hidden_nombre: config.nombre,
      hidden_clase: config.categoria ?? config.clase ?? ''
    },
    config.categoria ?? config.clase ?? ''
  );
  const stockDisponible = insumoKey ? stockTurno?.[insumoKey] : null;
  const sinStock = typeof stockDisponible === 'number' && stockDisponible <= 0;

  return (
    <div className="relative bg-[#0a0a0a] border border-orange-500 rounded-2xl flex flex-col h-full shadow-[0_0_60px_rgba(0,0,0,0.8)] overflow-hidden animate-in fade-in zoom-in-95 duration-200 z-50">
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

      {/* HEADER */}
      <div className="p-4 border-b border-gray-800 bg-gray-900/40 flex justify-between items-center">
        <div className="min-w-0">
          <span className="text-[9px] font-black text-orange-500 uppercase tracking-widest bg-orange-500/10 px-2 py-0.5 rounded">
            Personalizando
          </span>
          <h3 className="text-sm font-black text-white uppercase mt-1 truncate">
            {config.nombre}
          </h3>
          {typeof stockDisponible === 'number' && (
            <span
              className={`inline-block text-[9px] font-black uppercase mt-1 ${
                sinStock ? 'text-red-400' : 'text-amber-300'
              }`}
            >
              {sinStock ? 'Sin stock de insumo' : `Stock insumo: ${stockDisponible}`}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={cerrarTildador}
          aria-label="Cerrar personalización"
          className="p-2 text-gray-500 hover:text-white hover:bg-white/10 rounded-full transition-all cursor-pointer"
        >
          <X size={20} />
        </button>
      </div>

      {/* CUERPO */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6 custom-scrollbar bg-black/40">
        {/* SECCIÓN 2: INGREDIENTES PARA QUITAR */}
        {Object.keys(config.ingredientes || {}).length > 0 && (
          <div>
            <p className="text-[10px] font-black text-gray-500 uppercase mb-3 tracking-widest flex items-center gap-2">
              <Info size={12} /> Quitar de la receta
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(config.ingredientes || {}).map(([ing, activo]) => (
                <button
                  key={ing}
                  type="button"
                  onClick={() => toggleIngrediente(ing)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border font-black text-[9px] transition-all active:scale-95 cursor-pointer ${
                    activo
                      ? 'border-gray-800 text-gray-600'
                      : 'border-red-900 bg-red-900/20 text-red-500'
                  }`}
                >
                  {activo ? <Check size={10} /> : <X size={10} />}
                  {ing.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* SECCIÓN 1: ADICIONALES DINÁMICOS */}
        <div>
          <p className="text-[10px] font-black text-gray-500 uppercase mb-3 tracking-widest flex items-center gap-2">
            <Plus size={12} /> Extras disponibles
          </p>
          <div className="grid grid-cols-1 gap-2">
            {adicionalesDB.map((ad) => {
              const cant = (config.agregados || {})[ad.atributo] || 0;
              return (
                <div
                  key={ad.id}
                  className="flex justify-between items-center p-2 rounded-xl border border-gray-800/50 bg-gray-900/10 hover:border-gray-700 transition-colors"
                >
                  <div className="flex flex-col ml-2">
                    <span className="text-[11px] font-bold text-gray-300 uppercase leading-none">
                      {ad.atributo}
                    </span>
                    <span className="text-[9px] font-black text-orange-500/60 mt-1">
                      + ${ad.valor}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 bg-black rounded-lg p-1 border border-gray-800">
                    <button
                      type="button"
                      onClick={() => modificarCantidad(ad.atributo, -1)}
                      className="w-7 h-7 flex items-center justify-center text-red-500 hover:bg-red-500/10 rounded-md cursor-pointer"
                    >
                      <Minus size={14} />
                    </button>
                    <span
                      className={`text-xs font-black min-w-[15px] text-center ${
                        cant > 0 ? 'text-orange-500' : 'text-gray-700'
                      }`}
                    >
                      {cant}
                    </span>
                    <button
                      type="button"
                      onClick={() => modificarCantidad(ad.atributo, 1)}
                      className="w-7 h-7 flex items-center justify-center text-green-500 hover:bg-green-500/10 rounded-md cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* FOOTER */}
      <div className="p-4 border-t border-gray-800 bg-gray-900/60">
        <button
          type="button"
          onClick={confirmarPersonalizacion}
          aria-disabled={sinStock}
          className={`w-full font-black py-4 rounded-xl flex justify-between items-center px-6 transition-all active:scale-[0.98] cursor-pointer ${
            sinStock
              ? 'bg-red-950/80 text-red-200 border border-red-500/60'
              : 'bg-orange-500 hover:bg-orange-400 text-black'
          }`}
        >
          <div className="text-left">
            <span className="text-[10px] uppercase font-black block leading-none tracking-widest">
              {sinStock ? 'Sin stock' : 'Confirmar'}
            </span>
            <span className="text-[9px] uppercase opacity-60 font-bold">
              {sinStock ? 'No se puede agregar' : 'Presiona Enter'}
            </span>
          </div>
          <span className="text-2xl font-black tracking-tighter">
            ${precioFinal.toLocaleString('es-AR')}
          </span>
        </button>
      </div>
    </div>
  );
};

export default Tildador;