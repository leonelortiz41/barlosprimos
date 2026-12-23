// src/context/StockContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { normalizarTurnoActivo } from '../services/api';

export const StockContext = createContext(null);

export const STOCK_EVENT_NAME = 'bar_los_primos_stock_change';

const TURNOS = ['MEDIODIA', 'NOCHE'];

const STOCK_TURNO_VACIO = {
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

const clavesCandidatas = (turno) => {
  const norm = normalizarTurnoActivo(turno);
  const localKey = `bar_los_primos_stock_insumos_${getFechaLocalISO()}_${norm}`;
  const utcKey = `bar_los_primos_stock_insumos_${getFechaUtcISO()}_${norm}`;
  return localKey === utcKey ? [localKey] : [localKey, utcKey];
};

const parsearStockOpcional = (raw) => {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const normalizarStockTurno = (rawObj) => {
  const umbralParsed = parseInt(rawObj?.umbralAviso, 10);
  return {
    panSandwich: parsearStockOpcional(rawObj?.panSandwich),
    panJunior: parsearStockOpcional(rawObj?.panJunior),
    panMega: parsearStockOpcional(rawObj?.panMega),
    pizzas: parsearStockOpcional(rawObj?.pizzas),
    umbralAviso: Number.isFinite(umbralParsed) && umbralParsed >= 0 ? umbralParsed : 5
  };
};

const leerTurnoStorage = (turno) => {
  try {
    for (const clave of clavesCandidatas(turno)) {
      const raw = localStorage.getItem(clave);
      if (!raw) continue;
      return normalizarStockTurno(JSON.parse(raw));
    }
    return { ...STOCK_TURNO_VACIO };
  } catch {
    return { ...STOCK_TURNO_VACIO };
  }
};

const escribirTurnoStorage = (turno, stockObj) => {
  const normTurno = normalizarTurnoActivo(turno);
  const normalizado = normalizarStockTurno(stockObj);
  const claveLocal = `bar_los_primos_stock_insumos_${getFechaLocalISO()}_${normTurno}`;

  try {
    localStorage.setItem(claveLocal, JSON.stringify(normalizado));
    window.dispatchEvent(
      new CustomEvent(STOCK_EVENT_NAME, {
        detail: { turno: normTurno, stock: normalizado }
      })
    );
  } catch {
    // Ignorar si localStorage no está disponible
  }

  return normalizado;
};

export const StockProvider = ({ children }) => {
  const [stockPorTurno, setStockPorTurno] = useState(() => ({
    MEDIODIA: leerTurnoStorage('MEDIODIA'),
    NOCHE: leerTurnoStorage('NOCHE')
  }));

  // API heredada por compatibilidad con componentes anteriores
  const [stock, setStock] = useState({
    san: parseInt(localStorage.getItem('stockSan'), 10) || 0,
    hamb: parseInt(localStorage.getItem('stockHamb'), 10) || 0,
    papas: parseInt(localStorage.getItem('stockPapas'), 10) || 0,
    pizzas: parseInt(localStorage.getItem('stockPizzas'), 10) || 0
  });

  useEffect(() => {
    try {
      localStorage.setItem('stockSan', String(stock.san));
      localStorage.setItem('stockHamb', String(stock.hamb));
      localStorage.setItem('stockPapas', String(stock.papas));
      localStorage.setItem('stockPizzas', String(stock.pizzas));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }, [stock]);

  useEffect(() => {
    const handleStockChange = (e) => {
      const detail = e?.detail;
      if (!detail?.turno || !detail?.stock) return;
      const turnoNorm = normalizarTurnoActivo(detail.turno);
      const normalizado = normalizarStockTurno(detail.stock);
      setStockPorTurno((prev) => ({
        ...prev,
        [turnoNorm]: normalizado
      }));
    };

    const handleStorage = (e) => {
      if (!e?.key || !e.key.startsWith('bar_los_primos_stock_insumos_')) return;
      setStockPorTurno({
        MEDIODIA: leerTurnoStorage('MEDIODIA'),
        NOCHE: leerTurnoStorage('NOCHE')
      });
    };

    window.addEventListener(STOCK_EVENT_NAME, handleStockChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(STOCK_EVENT_NAME, handleStockChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const actualizarStockTurno = useCallback((turno, nuevoStock) => {
    const turnoNorm = normalizarTurnoActivo(turno);
    const normalizado = escribirTurnoStorage(turnoNorm, nuevoStock);
    setStockPorTurno((prev) => ({
      ...prev,
      [turnoNorm]: normalizado
    }));
    return normalizado;
  }, []);

  const descontarInsumoTurno = useCallback((turno, insumoKey, cantidad = 1) => {
    const turnoNorm = normalizarTurnoActivo(turno);
    const delta = Math.max(1, parseInt(cantidad, 10) || 1);
    let resultado = { ok: true, insumoKey };

    setStockPorTurno((prev) => {
      const actual = prev[turnoNorm] ?? leerTurnoStorage(turnoNorm);
      if (!actual || typeof actual[insumoKey] !== 'number') {
        return prev;
      }
      if (actual[insumoKey] - delta < 0) {
        resultado = { ok: false, insumoKey };
        return prev;
      }
      const siguiente = escribirTurnoStorage(turnoNorm, {
        ...actual,
        [insumoKey]: Math.max(0, actual[insumoKey] - delta)
      });
      return {
        ...prev,
        [turnoNorm]: siguiente
      };
    });

    return resultado;
  }, []);

  const descontarStock = useCallback((items = {}) => {
    setStock((prev) => ({
      san: prev.san - (items.sumaPanSan || 0),
      hamb: prev.hamb - (items.sumaPanHamb || 0),
      papas: prev.papas - (items.sumapPapas ?? items.sumaPapas ?? 0),
      pizzas: prev.pizzas - (items.sumapPizzas ?? items.sumaPizzas ?? 0)
    }));
  }, []);

  return (
    <StockContext.Provider
      value={{
        stock,
        setStock,
        descontarStock,
        stockPorTurno,
        actualizarStockTurno,
        descontarInsumoTurno,
        turnosDisponibles: TURNOS
      }}
    >
      {children}
    </StockContext.Provider>
  );
};

export const useStock = () => {
  const ctx = useContext(StockContext);
  if (!ctx) {
    throw new Error('useStock debe usarse dentro de un StockProvider');
  }
  return ctx;
};