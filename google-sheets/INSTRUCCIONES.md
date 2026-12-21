# Conectar Mi Tambo con Google Sheets

Se hace **una sola vez**, mejor desde una computadora. Lleva unos 10 minutos.

## 1. Crear la planilla
1. Entrá a https://sheets.new con tu cuenta de Google.
2. Arriba a la izquierda, cambiale el nombre a **Mi Tambo**.

## 2. Pegar el código
1. En el menú: **Extensiones → Apps Script**. Se abre una pestaña nueva.
2. Borrá todo lo que aparece escrito (`function myFunction() {...}`).
3. Abrí el archivo `Codigo.gs` (está en esta misma carpeta), copiá **todo** el texto y pegalo ahí.
4. Tocá el ícono del **disquete 💾** (Guardar).

## 3. Publicarlo como "aplicación web"
1. Arriba a la derecha: **Implementar → Nueva implementación**.
2. Al lado de "Seleccionar tipo", tocá el engranaje **⚙** y elegí **Aplicación web**.
3. Completá así:
   - **Ejecutar como:** Yo
   - **Quién tiene acceso:** Cualquier usuario
4. Tocá **Implementar**.
5. Google pide permiso: **Autorizar acceso** → elegí tu cuenta.
   Si aparece "Google no verificó esta aplicación": tocá **Configuración avanzada** →
   **Ir a Mi Tambo (no seguro)** → **Permitir**. Es seguro: el código es este mismo que pegaste.
6. Copiá la **URL de la aplicación web** (empieza con `https://script.google.com/` y termina en `/exec`).

## 4. Conectar el celular
1. Abrí esa URL en el navegador. Aparece "✔ La planilla está lista" con un **link de conexión**.
2. Mandá ese link por WhatsApp al celular donde está instalada la app.
3. En el celular, tocá el link y después **✔ Conectar**.
4. Listo: en la app, en el inicio, aparece "☁️ Copiado en Google Sheets…".

Si hay dos celulares, hacé el paso 4 en los dos con el mismo link. Los datos se juntan.

## Para tener en cuenta
- La planilla tiene las hojas **Vacas**, **Historial** e **Info**. Se reescriben solas: **no escribas en ellas**, porque los cambios se pierden.
  Si querés hacer cuentas, hacelas en otra hoja nueva.
- La hoja oculta **_datos** es la copia completa. **No la borres.**
- No compartas el link de conexión con otras personas.
- Las vacas de ejemplo no se copian a la planilla.
- Si algún día hay que cambiar el código: pegar el nuevo, guardar y después
  **Implementar → Gestionar implementaciones → ✏️ → Versión: Nueva versión → Implementar**
  (así el link sigue siendo el mismo).
