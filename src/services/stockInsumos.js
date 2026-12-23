import { normalizarTurnoActivo } from './api';

export const STOCK_EVENT_NAME = 'bar_los_primos_stock_change';

export const STOCK_INICIAL = {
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

export const claveStockStorage = (turno = 'NOCHE') => {
  const turnoNorm = normalizarTurnoActivo(turno);
  return `bar_los_primos_stock_insumos_${getFechaLocalISO()}_${turnoNorm}`;
};

const clavesCandidatas = (turno = 'NOCHE') => {
  const turnoNorm = normalizarTurnoActivo(turno);
  const localKey = `bar_los_primos_stock_insumos_${getFechaLocalISO()}_${turnoNorm}`;
  const utcKey = `bar_los_primos_stock_insumos_${getFechaUtcISO()}_${turnoNorm}`;
  return localKey === utcKey ? [localKey] : [localKey, utcKey];
};

export const parsearStockOpcional = (raw) => {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const normalizarUmbral = (raw) => {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 5;
};

export const leerStockStorage = (turno = 'NOCHE') => {
  try {
    for (const clave of clavesCandidatas(turno)) {
      const raw = localStorage.getItem(clave);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      return {
        panSandwich: parsearStockOpcional(parsed?.panSandwich),
        panJunior: parsearStockOpcional(parsed?.panJunior),
        panMega: parsearStockOpcional(parsed?.panMega),
        pizzas: parsearStockOpcional(parsed?.pizzas),
        umbralAviso: normalizarUmbral(parsed?.umbralAviso)
      };
    }
    return { ...STOCK_INICIAL };
  } catch {
    return { ...STOCK_INICIAL };
  }
};

export const guardarStockStorage = (turno = 'NOCHE', siguiente = {}) => {
  const turnoNorm = normalizarTurnoActivo(turno);
  const normalizado = {
    panSandwich: parsearStockOpcional(siguiente?.panSandwich),
    panJunior: parsearStockOpcional(siguiente?.panJunior),
    panMega: parsearStockOpcional(siguiente?.panMega),
    pizzas: parsearStockOpcional(siguiente?.pizzas),
    umbralAviso: normalizarUmbral(siguiente?.umbralAviso)
  };

  try {
    localStorage.setItem(claveStockStorage(turnoNorm), JSON.stringify(normalizado));
    window.dispatchEvent(
      new CustomEvent(STOCK_EVENT_NAME, {
        detail: { turno: turnoNorm, stock: normalizado }
      })
    );
  } catch {
    // Ignorar si localStorage no está disponible
  }

  return normalizado;
};

export const detectarInsumoProducto = (producto, categoria = '') => {
  const base = producto?.producto ?? producto;
  const texto = `${categoria ?? ''} ${producto?.hidden_clase ?? ''} ${producto?.clase ?? ''} ${
    base?.categoria ?? ''
  } ${producto?.hidden_nombre ?? ''} ${base?.nombre ?? ''} ${producto?.nombre ?? ''}`.toLowerCase();

  if (texto.includes('pizza')) return 'pizzas';
  if (texto.includes('hamburguesa') || texto.includes('burger')) {
    if (texto.includes('junior')) return 'panJunior';
    if (texto.includes('mega')) return 'panMega';
  }
  if (texto.includes('junior')) return 'panJunior';
  if (texto.includes('mega')) return 'panMega';
  if (texto.includes('milanesa') || texto.includes('lomito') || texto.includes('lomo')) {
    return 'panSandwich';
  }
  return null;
};

/**
 * Descuenta (delta negativo, ej: -1) o devuelve (delta positivo, ej: +1) stock
 * SOLO si ese insumo ya fue cargado manualmente (tipo number) en el turno.
 */
export const ajustarStockPorProducto = (turno, producto, categoria = '', delta = -1) => {
  const insumoKey = detectarInsumoProducto(producto, categoria);
  if (!insumoKey || !delta) return null;

  const turnoNorm = normalizarTurnoActivo(turno);
  const actual = leerStockStorage(turnoNorm);
  const valorActual = actual[insumoKey];

  if (typeof valorActual !== 'number') {
    return actual;
  }

  if (delta < 0 && valorActual + delta < 0) {
    return null;
  }

  return guardarStockStorage(turnoNorm, {
    ...actual,
    [insumoKey]: Math.max(0, valorActual + delta)
  });
};