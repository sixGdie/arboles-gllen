import { describe, expect, it } from 'vitest';
import { promedioPonderado } from './gps';
import { cardinal, radioCandidatos, rumbo } from './geo';

describe('promedio GPS', () => {
  it('las lecturas precisas pesan más', () => {
    const r = promedioPonderado([
      { lat: -32.9000, lng: -68.7700, precision: 4 },
      { lat: -32.9010, lng: -68.7710, precision: 40 } // lectura mala, ~140 m de distancia
    ])!;
    expect(Math.abs(r.lat - -32.9000)).toBeLessThan(0.00002);
    expect(r.n).toBe(2);
  });
  it('la precisión estimada no baja de la mitad de la mejor lectura', () => {
    const r = promedioPonderado(Array.from({ length: 10 }, () => ({ lat: -32.9, lng: -68.77, precision: 6 })))!;
    expect(r.precision).toBe(3);
  });
  it('sin lecturas devuelve null', () => expect(promedioPonderado([])).toBeNull());
});

describe('rumbo y radio', () => {
  it('puntos cardinales', () => {
    expect(cardinal(rumbo([-32.9, -68.77], [-32.89, -68.77]))).toBe('N');
    expect(cardinal(rumbo([-32.9, -68.77], [-32.9, -68.76]))).toBe('E');
    expect(cardinal(rumbo([-32.9, -68.77], [-32.91, -68.78]))).toBe('SO');
  });
  it('radio entre 8 y 30 m', () => {
    expect(radioCandidatos(1)).toBe(8);
    expect(radioCandidatos(6)).toBe(11);
    expect(radioCandidatos(80)).toBe(30);
  });
});
