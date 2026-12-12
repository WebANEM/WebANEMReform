# Réplica de anem.es con comentarios

## Arrancar
Doble clic en **iniciar.bat** (o `python servidor.py`). Se abre http://localhost:8000/

- Para que otras personas comenten, tienen que poder entrar en ese servidor:
  - En tu misma red (wifi): la dirección «En tu red local» que sale en la consola.
  - Desde internet: sube la carpeta a un hosting que ejecute Python (Render, Railway, un VPS…).
    El servidor lee el puerto de la variable `PORT`.

## Comentar
- **Clic derecho** en cualquier parte → «Añadir comentario» (Mayús + clic derecho = menú normal).
- **Seleccionar texto** → aparece el botón «Añadir comentario». Atajo: Ctrl+Alt+M (como en Word).
- Panel lateral: responder, resolver/reabrir y eliminar. Pestañas Abiertos / Resueltos / Todos.

## Tú (administrador)
- Abre la dirección «Modo administrador» que sale en la consola (`/?admin=CLAVE`).
  La clave está en `datos/clave_admin.txt` (o ponla en la variable `ANEM_CLAVE_ADMIN`).
- Puedes eliminar cualquier comentario y exportarlos todos (botón «Exportar»).
- Todos los comentarios se guardan en `datos/comentarios.json`.

## Actualizar la réplica
`python preparar.py` vuelve a descargar la portada de anem.es (los comentarios se conservan;
si el texto comentado cambia, el comentario sigue en el panel con un aviso).

## Si descargas el proyecto desde GitHub
`publico/index.html` no está en el repositorio. Ejecuta `python preparar.py` una vez
antes de arrancar el servidor para generarlo.
