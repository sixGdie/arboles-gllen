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
    expect(m).toMatchObject({ codigo_municipal: 'Código', especie: 'Especie', estado: 'Estado', lat: 'Latitud', lng: 'Longitud', distrito: 'Distrito', fecha_plantacion: 'Plantación' });
  });
  it('fila normal', () => {
    expect(r[0].errores).toEqual([]);
    expect(r[0].dato).toMatchObject({ codigo_municipal: '12', estado: 'Malo', distrito: 'Villa Nueva', fecha_plantacion: '1998-03-15', lat: -32.9001 });
  });
  it('código con letras: va a código municipal; sin especie; estado y distrito desconocidos', () => {
    expect(r[1].dato!.id).toBeUndefined();
    expect(r[1].dato!.codigo_municipal).toBe('GM-77');
    expect(r[1].dato!.especie).toBe('Sin identificar');
    expect(r[1].avisos.length).toBe(2); // estado y distrito desconocidos
  });
  it('código repetido se combina; coordenada faltante es error', () => {
    expect(r.length).toBe(4);               // la fila 3 (código 12 repetido) se combinó con la 1
    expect(r[0].combinadas).toBe(2);
    expect(r[2].dato).toBeNull();           // Tipa sin latitud
  });
  it('fuera de Guaymallén es aviso, no error', () => {
    expect(r[3].dato).not.toBeNull();
    expect(r[3].avisos.join()).toContain('fuera de Guaymallén');
    expect(r[3].dato!.fecha_plantacion).toBe('1990-01-01');
  });
});

describe('inventario municipal (estructura del KMZ de My Maps con dos capas)', () => {
  // capa 1: datos completos; capa 2: mismos árboles con otro nombre de columna y un link
  const tabla = {
    columnas: ['name', 'X', 'Y', 'Id Sitio', 'Taxonomía', 'Estado', 'Coord_X', 'Coord_Y', 'Distancia Acequia', 'Distancia Línea Municipal',
      'Altura Total', 'Altura Implante', 'Poda', 'Tecnología de Riego', 'Fecha Alta', 'Distancia Fin Tramo Der.', 'Link_App', 'lat', 'lng'],
    filas: [
      { name: '1.030053969E9', X: '-68.8023427256242', Y: '-32.8649061468063', 'Id Sitio': '1.030053969E9', 'Taxonomía': 'Sin Especificar', Estado: 'MUERTO',
        Coord_X: '2518499.82181289', Coord_Y: '6364182.71798006', 'Distancia Acequia': '1.31', 'Distancia Línea Municipal': '7.24', 'Altura Total': '20.8',
        'Altura Implante': 'VEREDA', Poda: '', 'Tecnología de Riego': 'SIN ACEQUIA', 'Fecha Alta': '23/09/2021', 'Distancia Fin Tramo Der.': '1,065.31',
        lat: -32.8649061468063, lng: -68.8023427256242 },
      { name: '1.04000012E9', 'Id Sitio': '1.04000012E9', 'Taxonomía': 'acer - arce', Estado: 'MUERTO', 'Altura Total': '0.0', 'Altura Implante': 'FONDO DE ACEQUIA',
        'Tecnología de Riego': 'ACEQUIA', lat: -32.92, lng: -68.73 },
      // capa 2 (en el archivo la columna se llama "Id_Sitio"; leerArchivo ya la unifica con "Id Sitio")
      { name: '1.030053969E9', X: '-68.8023427256242', Y: '-32.8649061468063', 'Id Sitio': '1.030053969E9', 'Taxonomía': 'Sin Especificar',
        Link_App: 'https://script.google.com/macros/s/abc/exec?id=1', lat: -32.8649061468063, lng: -68.8023427256242 }
    ]
  };
  const m = detectarMapeo(tabla.columnas);
  const r = procesar(tabla, m, 'auto', DISTRITOS);

  it('detecta las columnas del inventario', () => {
    expect(m).toMatchObject({
      codigo_municipal: 'Id Sitio', especie: 'Taxonomía', estado: 'Estado', altura_m: 'Altura Total', riego: 'Tecnología de Riego',
      implantacion: 'Altura Implante', dist_acequia_m: 'Distancia Acequia', dist_linea_municipal_m: 'Distancia Línea Municipal',
      fecha_relevamiento: 'Fecha Alta', lat: 'lat', lng: 'lng'
    });
  });
  it('combina las dos capas en un solo árbol, sin perder el estado ni el link', () => {
    expect(r.length).toBe(2);
    const d = r[0].dato!;
    expect(d.codigo_municipal).toBe('1030053969');
    expect(d.estado).toBe('Seco');
    expect(d.especie).toBe('Sin identificar');
    expect(d.datos_extra).toMatchObject({ Link_App: 'https://script.google.com/macros/s/abc/exec?id=1', 'Distancia Fin Tramo Der.': '1,065.31' });
    expect(d.datos_extra).not.toHaveProperty('Coord_X');
    expect(r[0].combinadas).toBe(2);
  });
  it('limpia valores: mayúsculas, altura 0, fechas, especie', () => {
    expect(r[0].dato).toMatchObject({ riego: 'Sin acequia', implantacion: 'Vereda', altura_m: 20.8, dist_acequia_m: 1.31, fecha_relevamiento: '2021-09-23' });
    expect(r[1].dato).toMatchObject({ codigo_municipal: '1040000120', especie: 'Acer - arce', altura_m: null, implantacion: 'Fondo de acequia', riego: 'Acequia' });
  });
});
