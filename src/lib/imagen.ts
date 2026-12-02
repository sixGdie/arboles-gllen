/** Achica una foto del celular (4–8 MB) a un JPEG de ~300 KB, respetando la orientación */
export async function comprimir(file: Blob, maxLado = 1600, calidad = 0.75): Promise<Blob> {
  let fuente: ImageBitmap | HTMLImageElement;
  try {
    fuente = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    fuente = await new Promise<HTMLImageElement>((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('No se pudo leer la imagen'));
      img.src = URL.createObjectURL(file);
    });
  }
  const w = fuente.width, h = fuente.height;
  const k = Math.min(1, maxLado / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  canvas.getContext('2d')!.drawImage(fuente, 0, 0, canvas.width, canvas.height);
  if ('close' in fuente) fuente.close();
  return new Promise((res, rej) =>
    canvas.toBlob(b => (b ? res(b) : rej(new Error('No se pudo comprimir la imagen'))), 'image/jpeg', calidad));
}

/** Lee GPS y fecha del EXIF (antes de comprimir: el canvas borra el EXIF) */
export async function leerExif(file: Blob): Promise<{ lat: number | null; lng: number | null; fecha: string | null }> {
  try {
    const exifr = (await import('exifr')).default;
    const d = await exifr.parse(file, { gps: true, pick: ['DateTimeOriginal', 'latitude', 'longitude'] });
    const fecha = d?.DateTimeOriginal instanceof Date ? d.DateTimeOriginal.toISOString() : null;
    return {
      lat: typeof d?.latitude === 'number' ? d.latitude : null,
      lng: typeof d?.longitude === 'number' ? d.longitude : null,
      fecha
    };
  } catch {
    return { lat: null, lng: null, fecha: null };
  }
}
