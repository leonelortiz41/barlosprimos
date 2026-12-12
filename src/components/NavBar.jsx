import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { ShoppingCart, LayoutDashboard, Utensils, Settings, Globe, Sun, Moon } from 'lucide-react';
import { api, normalizarTurnoActivo } from '../services/api';

const Navbar = ({
  tiendaAbierta = true,
  pedidosPorConfirmar = 0,
  turno = 'NOCHE',
  onCambiarTurno
}) => {
  const [cambiandoTurno, setCambiandoTurno] = useState(false);

  const linkBase =
    'flex items-center gap-2 font-bold text-xs sm:text-sm transition-all pb-1 rounded-lg';
  const active = `${linkBase} text-orange-500 border-b-2 border-orange-500 rounded-b-none`;
  const inactive = `${linkBase} text-gray-400 hover:text-white`;
  const hayPendientes = pedidosPorConfirmar > 0;
  const turnoActivo = normalizarTurnoActivo(turno);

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