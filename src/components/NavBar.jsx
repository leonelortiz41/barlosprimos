import React, { useState, useEffect, useMemo, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import {
  ShoppingCart,
  LayoutDashboard,
  Utensils,
  Settings,
  Globe,
  Sun,
  Moon,
  Package,
  X,
  RotateCcw
} from 'lucide-react';
import { api, normalizarTurnoActivo } from '../services/api';

const STOCK_EVENT_NAME = 'bar_los_primos_stock_change';

const STOCK_INICIAL = {
  panSandwich: null,
  panJunior: null,
  panMega: null,
  pizzas: null,
  umbralAviso: 5
};

const getFechaLocalISO = () => {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, '0');
  const d = String(ahora.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const getFechaUtcISO = () => new Date().toISOString().split('T')[0];

const clavesStockCandidatas = (turno) => {
  const localKey = `bar_los_primos_stock_insumos_${getFechaLocalISO()}_${turno}`;
  const utcKey = `bar_los_primos_stock_insumos_${getFechaUtcISO()}_${turno}`;
  return localKey === utcKey ? [localKey] : [localKey, utcKey];
};

const claveStockStorage = (turno) =>
  `bar_los_primos_stock_insumos_${getFechaLocalISO()}_${turno}`;

const parsearStockOpcional = (raw) => {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const leerStockStorage = (turno) => {
  try {
    for (const clave of clavesStockCandidatas(turno)) {
      const raw = localStorage.getItem(clave);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const umbralParsed = parseInt(parsed?.umbralAviso, 10);
      return {
        claveUsada: clave,
        panSandwich: parsearStockOpcional(parsed?.panSandwich),
        panJunior: parsearStockOpcional(parsed?.panJunior),
        panMega: parsearStockOpcional(parsed?.panMega),
        pizzas: parsearStockOpcional(parsed?.pizzas),
        umbralAviso: Number.isFinite(umbralParsed) && umbralParsed >= 0 ? umbralParsed : 5
      };
    }
    return { ...STOCK_INICIAL };
  } catch {
    return { ...STOCK_INICIAL };
  }
};

const INSUMOS_CONFIG = [
  {
    key: 'panSandwich',
    label: 'Pan sándwich',
    afecta: 'Milanesas y lomitos'
  },
  {
    key: 'panJunior',
    label: 'Pan Junior',
    afecta: 'Hamburguesas Junior'
  },
  {
    key: 'panMega',
    label: 'Pan Mega',
    afecta: 'Hamburguesas Mega'
  },
  {
    key: 'pizzas',
    label: 'Pizzas',
    afecta: 'Variedades de pizza'
  }
];

const Navbar = ({
  tiendaAbierta = true,
  pedidosPorConfirmar = 0,
  turno = 'NOCHE',
  onCambiarTurno,
  stockInsumos,
  onCambiarStockInsumos
}) => {
  const [cambiandoTurno, setCambiandoTurno] = useState(false);
  const [stockAbierto, setStockAbierto] = useState(false);
  const popoverRef = useRef(null);

  const turnoActivo = normalizarTurnoActivo(turno);
  const [stockInterno, setStockInterno] = useState(() => leerStockStorage(turnoActivo));

  useEffect(() => {
    const refrescar = (detailStock) => {
      const desdeStorage = leerStockStorage(turnoActivo);
      const siguiente = detailStock
        ? {
            panSandwich: parsearStockOpcional(detailStock.panSandwich),
            panJunior: parsearStockOpcional(detailStock.panJunior),
            panMega: parsearStockOpcional(detailStock.panMega),
            pizzas: parsearStockOpcional(detailStock.pizzas),
            umbralAviso:
              typeof detailStock.umbralAviso === 'number'
                ? detailStock.umbralAviso
                : desdeStorage.umbralAviso
          }
        : desdeStorage;

      setStockInterno(siguiente);
      if (typeof onCambiarStockInsumos === 'function') {
        onCambiarStockInsumos(siguiente);
      }
    };

    if (!stockInsumos) {
      setStockInterno(leerStockStorage(turnoActivo));
    }

    const handleStockChange = (e) => {
      if (!e?.detail || e.detail.turno === turnoActivo) {
        refrescar(e?.detail?.stock);
      }
    };

    window.addEventListener(STOCK_EVENT_NAME, handleStockChange);
    return () => window.removeEventListener(STOCK_EVENT_NAME, handleStockChange);
  }, [turnoActivo, stockInsumos, onCambiarStockInsumos]);

  // Siempre priorizamos el último evento de descuento si stockInsumos no refleja el cambio aún
  const stockActual = stockInterno ?? stockInsumos ?? STOCK_INICIAL;

  const guardarStock = (siguiente) => {
    const umbralParsed = parseInt(siguiente?.umbralAviso, 10);
    const normalizado = {
      panSandwich: parsearStockOpcional(siguiente?.panSandwich),
      panJunior: parsearStockOpcional(siguiente?.panJunior),
      panMega: parsearStockOpcional(siguiente?.panMega),
      pizzas: parsearStockOpcional(siguiente?.pizzas),
      umbralAviso: Number.isFinite(umbralParsed) && umbralParsed >= 0 ? umbralParsed : 5
    };

    const actualStorage = leerStockStorage(turnoActivo);
    const claveDestino = actualStorage.claveUsada || claveStockStorage(turnoActivo);

    try {
      localStorage.setItem(claveDestino, JSON.stringify(normalizado));
      window.dispatchEvent(
        new CustomEvent(STOCK_EVENT_NAME, {
          detail: { turno: turnoActivo, stock: normalizado }
        })
      );
    } catch {
      // Ignorar si localStorage no está disponible
    }

    setStockInterno(normalizado);
    if (typeof onCambiarStockInsumos === 'function') {
      onCambiarStockInsumos(normalizado);
    }
  };

  useEffect(() => {
    if (!stockAbierto) return;
    const handleClickFuera = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setStockAbierto(false);
      }
    };
    document.addEventListener('mousedown', handleClickFuera);
    return () => document.removeEventListener('mousedown', handleClickFuera);
  }, [stockAbierto]);

  const umbralActivo = stockActual.umbralAviso ?? 5;

  const insumosAgotados = useMemo(
    () =>
      INSUMOS_CONFIG.filter(
        (item) => typeof stockActual[item.key] === 'number' && stockActual[item.key] <= 0
      ),
    [stockActual]
  );

  const insumosEnAlerta = useMemo(
    () =>
      INSUMOS_CONFIG.filter(
        (item) =>
          typeof stockActual[item.key] === 'number' && stockActual[item.key] <= umbralActivo
      ),
    [stockActual, umbralActivo]
  );

  const hayAgotados = insumosAgotados.length > 0;
  const hayAlertaStock = insumosEnAlerta.length > 0;

  const linkBase =
    'flex items-center gap-2 font-bold text-xs sm:text-sm transition-all pb-1 rounded-lg';
  const active = `${linkBase} text-orange-500 border-b-2 border-orange-500 rounded-b-none`;
  const inactive = `${linkBase} text-gray-400 hover:text-white`;
  const hayPendientes = pedidosPorConfirmar > 0;

  const handleToggleTurno = async (nuevoTurno) => {
    const objetivo = normalizarTurnoActivo(nuevoTurno);
    if (cambiandoTurno || objetivo === turnoActivo) return;

    setCambiandoTurno(true);
    try {
      if (typeof onCambiarTurno === 'function') {
        await onCambiarTurno(objetivo);
      } else {
        await api.setTurnoWeb(objetivo);
      }
    } catch (err) {
      console.error('Error al cambiar el turno desde Navbar:', err);
      alert('No se pudo cambiar el turno.');
    } finally {
      setCambiandoTurno(false);
    }
  };

  const handleInputStock = (campo, valorRaw) => {
    const limpio = String(valorRaw ?? '').replace(/[^\d]/g, '');
    const numero = limpio === '' ? null : Math.max(0, parseInt(limpio, 10) || 0);
    guardarStock({ ...stockActual, [campo]: numero });
  };

  const handleInputUmbral = (valorRaw) => {
    const limpio = String(valorRaw ?? '').replace(/[^\d]/g, '');
    const numero = limpio === '' ? 5 : Math.max(0, parseInt(limpio, 10) || 0);
    guardarStock({ ...stockActual, umbralAviso: numero });
  };

  return (
    <nav className="bg-[#080808] border-b border-gray-800 px-4 sm:px-6 py-4 flex flex-wrap justify-between items-center gap-3 sticky top-0 z-50">
      <div className="flex items-center gap-3">
        <Utensils className="text-orange-500 shrink-0" />
        <h1 className="text-lg sm:text-xl font-black uppercase tracking-tighter">
          Bar <span className="text-orange-500">Los Primos</span>
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-3 sm:gap-6">
        <NavLink to="/" className={({ isActive }) => (isActive ? active : inactive)}>
          <ShoppingCart size={18} />
          <span>VENTAS</span>
        </NavLink>

        <NavLink
          to="/cuaderno"
          className={({ isActive }) => {
            if (!hayPendientes) {
              return isActive ? active : inactive;
            }
            return `${linkBase} px-2.5 py-1 bg-amber-500/15 text-amber-300 border border-amber-400/50 shadow-[0_0_16px_rgba(245,158,11,0.2)] ${
              isActive ? 'ring-1 ring-orange-500/60' : ''
            }`;
          }}
          title={
            hayPendientes
              ? `${pedidosPorConfirmar} ${
                  pedidosPorConfirmar === 1 ? 'pedido por confirmar' : 'pedidos por confirmar'
                }`
              : 'Ir a Cuaderno'
          }
        >
          <LayoutDashboard size={18} className={hayPendientes ? 'text-amber-400' : ''} />
          <span>CUADERNO</span>
          {hayPendientes && (
            <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-black leading-none rounded-full bg-orange-600 text-white border border-amber-200/40 tabular-nums">
              {pedidosPorConfirmar}
            </span>
          )}
        </NavLink>

        <NavLink to="/config" className={({ isActive }) => (isActive ? active : inactive)}>
          <Settings size={18} />
          <span>MENÚ</span>
        </NavLink>

        <NavLink to="/config-web" className={({ isActive }) => (isActive ? active : inactive)}>
          <Globe size={18} />
          <span>APP WEB</span>
          <span
            className={`w-2 h-2 rounded-full ${
              tiendaAbierta ? 'bg-emerald-400' : 'bg-red-500'
            }`}
            title={tiendaAbierta ? 'Tienda web abierta' : 'Tienda web cerrada'}
          />
        </NavLink>

        {/* STOCK RÁPIDO DE COCINA (PANES Y PIZZAS) */}
        <div className="relative shrink-0" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setStockAbierto((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border font-black text-[10px] uppercase tracking-wider transition-all cursor-pointer ${
              hayAgotados
                ? 'bg-red-950/70 text-red-200 border-red-500/70'
                : hayAlertaStock
                ? 'bg-amber-500/15 text-amber-300 border-amber-400/60'
                : 'bg-gray-900/90 text-gray-200 border-gray-800 hover:border-gray-600'
            }`}
            title="Cargar stock restante de panes y pizzas"
          >
            <Package
              size={13}
              className={
                hayAgotados ? 'text-red-400' : hayAlertaStock ? 'text-amber-400' : 'text-orange-400'
              }
            />
            <span>STOCK</span>
            {hayAlertaStock && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9px] tabular-nums ${
                  hayAgotados ? 'bg-red-600 text-white' : 'bg-amber-400 text-black'
                }`}
              >
                {insumosEnAlerta.length}
              </span>
            )}
          </button>

          {stockAbierto && (
            <div className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2 w-[calc(100vw-1.5rem)] sm:w-80 bg-[#0f1115] border border-white/15 rounded-2xl shadow-2xl p-4 z-50 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <div>
                  <p className="text-[11px] font-black uppercase tracking-wider text-white">
                    Stock de cocina · {turnoActivo}
                  </p>
                  <p className="text-[10px] text-gray-400">
                    Sin cargar = sin alerta · Aviso ≤ {umbralActivo}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStockAbierto(false)}
                  className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="space-y-2">
                {INSUMOS_CONFIG.map((item) => {
                  const valor = stockActual[item.key];
                  const cargado = typeof valor === 'number';
                  const agotado = cargado && valor <= 0;
                  const bajo = cargado && !agotado && valor <= umbralActivo;
                  return (
                    <div
                      key={item.key}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                        agotado
                          ? 'bg-red-950/50 border-red-500/60'
                          : bajo
                          ? 'bg-amber-500/10 border-amber-500/40'
                          : 'bg-white/[0.03] border-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-black text-white uppercase truncate">
                          {item.label}
                        </div>
                        <div className="text-[10px] text-gray-400 truncate">{item.afecta}</div>
                      </div>
                      <input
                        type="number"
                        min="0"
                        placeholder="—"
                        value={cargado ? valor : ''}
                        onChange={(e) => handleInputStock(item.key, e.target.value)}
                        className={`w-20 bg-black border rounded-lg px-2 py-1 text-right text-xs font-black outline-none tabular-nums placeholder:text-gray-600 ${
                          agotado
                            ? 'border-red-500 text-red-300'
                            : bajo
                            ? 'border-amber-400 text-amber-300'
                            : cargado
                            ? 'border-gray-700 text-emerald-400 focus:border-orange-500'
                            : 'border-gray-800 text-gray-300 focus:border-orange-500'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                <label className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400 uppercase">
                  <span>Aviso ≤</span>
                  <input
                    type="number"
                    min="0"
                    value={umbralActivo}
                    onChange={(e) => handleInputUmbral(e.target.value)}
                    className="w-14 bg-black border border-gray-700 rounded-lg px-1.5 py-1 text-center text-xs font-black text-white outline-none tabular-nums"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => guardarStock({ ...STOCK_INICIAL, umbralAviso: umbralActivo })}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-black uppercase text-gray-200 cursor-pointer"
                >
                  <RotateCcw size={12} /> Limpiar
                </button>
              </div>
            </div>
          )}
        </div>

        {/* SWITCH DE TURNO ACTIVO (MEDIODIA / NOCHE) */}
        <div
          className="flex items-center gap-1 bg-gray-900/90 p-1 rounded-xl border border-gray-800 shrink-0"
          role="group"
          aria-label="Turno activo"
        >
          <button
            type="button"
            disabled={cambiandoTurno}
            onClick={() => handleToggleTurno('MEDIODIA')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-black text-[10px] uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50 ${
              turnoActivo === 'MEDIODIA'
                ? 'bg-amber-400 text-black shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
            title="Cambiar a turno Mediodía"
          >
            <Sun size={12} />
            <span>Mediodía</span>
          </button>

          <button
            type="button"
            disabled={cambiandoTurno}
            onClick={() => handleToggleTurno('NOCHE')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-black text-[10px] uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50 ${
              turnoActivo === 'NOCHE'
                ? 'bg-indigo-400 text-black shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
            title="Cambiar a turno Noche"
          >
            <Moon size={12} />
            <span>Noche</span>
          </button>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;