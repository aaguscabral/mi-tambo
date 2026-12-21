# Mi Tambo

App para registrar las vacas del tambo desde el celular: tacto/gestación, secado, parición, muerte y venta.

- Funciona **sin internet** y se instala en el celular como una app.
- Los datos se guardan **en el celular**. No hay servidor, ni usuario, ni costo.
- Botón **Exportar a Excel**: genera `Tambo_AAAA-MM-DD.xlsx` con dos hojas, "Vacas" e "Historial".
- **Avisos**: vacas para secar (faltan 60 días o menos para el parto) y por parir (15 días o menos).
- Avisa si pasaron más de 7 días sin exportar.
- **Importar Excel** (en "Más…"): recupera los datos desde un Excel exportado. Solo agrega lo que falta, nunca borra.
- **Google Sheets** (opcional): cuando hay internet, copia sola los datos a una planilla de Google, y junta los datos si hay más de un celular. Ver [google-sheets/INSTRUCCIONES.md](google-sheets/INSTRUCCIONES.md).

## Archivos
- `index.html`, `styles.css`, `app.js`: la aplicación.
- `sw.js`: hace que funcione sin internet. **Cada vez que se cambie algo, subir el número de `VERSION`.**
- `manifest.webmanifest` e `icons/`: para instalarla como app.
- `vendor/xlsx.full.min.js`: librería SheetJS 0.18.5 (Apache 2.0) que arma el Excel.

## Cálculo de la gestación
Fecha de servicio estimada = fecha del tacto − meses del tacto.
Fecha probable de parto = fecha de servicio + 283 días.
Los meses de gestación se recalculan solos cada día.

## Publicación
Se publica gratis con GitHub Pages (Settings → Pages → rama `main`, carpeta `/`).
