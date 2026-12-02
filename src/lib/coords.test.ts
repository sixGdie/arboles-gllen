import { describe, expect, it } from 'vitest';
import proj4 from 'proj4';
import { convertir, defFaja, parseCoord, posgarALatLng } from './coords';
import { detectarMapeo, procesar } from './importar';
import { DISTRITOS } from '../config';

describe('parseCoord', () => {
  it('decimales con punto o coma', () => {
    expect(parseCoord('-32.8995')).toBeCloseTo(-32.8995, 6);
    expect(parseCoord('-32,8995')).toBeCloseTo(-32.8995, 6);
    expect(parseCoord(-68.777)).toBe(-68.777);
  });
  it('grados, minutos y segundos', () => {
    expect(parseCoord(`32°53'58.2"S`)).toBeCloseTo(-32.89950, 5);
    expect(parseCoord('68 46 37.2 O')).toBeCloseTo(-68.777, 5);
    expect(parseCoord(`S 32° 53.97'`)).toBeCloseTo(-32.8995, 5);
    expect(parseCoord('-32 53 58,2')).toBeCloseTo(-32.8995, 5);
  });
  it('rechaza basura', () => {
    expect(parseCoord('')).toBeNull();
    expect(parseCoord('abc')).toBeNull();
    expect(parseCoord(`32°75'`)).toBeNull();
  });
});

describe('POSGAR', () => {
  // punto en Villa Nueva, proyectado a faja 2 y vuelto a convertir
  const [este, norte] = proj4('EPSG:4326', defFaja(2), [-68.777, -32.8995]);
  it('valores razonables para Guaymallén', () => {
    expect(este).toBeGreaterThan(2_400_000); expect(este).toBeLessThan(2_600_000);
    expect(norte).toBeGreaterThan(6_300_000); expect(norte).toBeLessThan(6_400_000);
  });
  it('ida y vuelta, en cualquier orden y detectando la faja', () => {
    for (const [a, b] of [[este, norte], [norte, este]]) {
      const r = posgarALatLng(a, b)!;
      expect(r.faja).toBe(2);
      expect(r.lat).toBeCloseTo(-32.8995, 6);
      expect(r.lng).toBeCloseTo(-68.777, 6);
    }
  });
  it('convertir en automático', () => {
    const r = convertir(String(norte).replace('.', ','), este, 'auto')!;
    expect(r.sistema).toBe('POSGAR faja 2');
    expect(r.lat).toBeCloseTo(-32.8995, 5);
  });
  it('corrige lat/lng invertidas', () => {
    const r = convertir('-68.777', '-32.8995', 'auto')!;
    expect(r.invertidas).toBe(true);
    expect(r.lat).toBeCloseTo(-32.8995, 6);
  });
});

describe('importador', () => {
  const tabla = {
    columnas: ['Código', 'Especie', 'Estado', 'Latitud', 'Longitud', 'Distrito', 'Plantación'],
    filas: [
      { 'Código': '12', Especie: 'Morera', Estado: 'malo', Latitud: '-32,9001', Longitud: '-68,7701', Distrito: 'villa nueva', 'Plantación': '15/03/1998' },
      { 'Código': 'GM-77', Especie: '', Estado: 'xx', Latitud: `32°53'58"S`, Longitud: `68°46'37"O`, Distrito: 'Narnia', 'Plantación': '' },
      { 'Código': '12', Especie: 'Olmo', Estado: '', Latitud: '-32.9', Longitud: '-68.77', Distrito: '', 'Plantación': '' },
      { 'Código': '', Especie: 'Tipa', Estado: '', Latitud: '', Longitud: '-68.77', Distrito: '', 'Plantación': '' },
      { 'Código': '', Especie: 'Álamo', Estado: 'B', Latitud: '-34.6', Longitud: '-58.4', Distrito: '', 'Plantación': '1990' }
    ]
  };
  const m = detectarMapeo(tabla.columnas);
  const r = procesar(tabla, m, 'auto', DISTRITOS);

  it('detecta columnas por nombre', () => {
    expect(m).toMatchObject({ id: 'Código', especie: 'Especie', estado: 'Estado', lat: 'Latitud', lng: 'Longitud', distrito: 'Distrito', fecha_plantacion: 'Plantación' });
  });
  it('fila normal', () => {
    expect(r[0].errores).toEqual([]);
    expect(r[0].dato).toMatchObject({ id: 'A-0012', estado: 'Malo', distrito: 'Villa Nueva', fecha_plantacion: '1998-03-15', lat: -32.9001 });
  });
  it('código externo, sin especie, estado y distrito desconocidos', () => {
    expect(r[1].dato!.id).toBeUndefined();
    expect(r[1].dato!.observaciones).toContain('GM-77');
    expect(r[1].dato!.especie).toBe('Sin identificar');
    expect(r[1].avisos.length).toBe(4);
  });
  it('ID repetido y coordenada faltante son errores', () => {
    expect(r[2].dato).toBeNull();
    expect(r[3].dato).toBeNull();
  });
  it('fuera de Guaymallén es aviso, no error', () => {
    expect(r[4].dato).not.toBeNull();
    expect(r[4].avisos.join()).toContain('fuera de Guaymallén');
    expect(r[4].dato!.fecha_plantacion).toBe('1990-01-01');
  });
});
