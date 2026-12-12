#!/usr/bin/env python3
"""
Servidor de la réplica de anem.es con comentarios compartidos.

- Sirve la web de la carpeta publico/
- Guarda los comentarios de todos los visitantes en datos/comentarios.json
- Solo usa la librería estándar de Python (no hay que instalar nada)

Uso:  python servidor.py [puerto]        (por defecto 8000, o la variable PORT)
Clave de administrador: variable ANEM_CLAVE_ADMIN, o se genera sola en datos/clave_admin.txt
"""
import json
import os
import secrets
import socket
import sys
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

BASE = os.path.dirname(os.path.abspath(__file__))
PUBLICO = os.path.join(BASE, "publico")
DATOS = os.path.join(BASE, "datos")
FICHERO = os.path.join(DATOS, "comentarios.json")
FICHERO_CLAVE = os.path.join(DATOS, "clave_admin.txt")

MAX_CUERPO = 200_000
MAX_TEXTO = 5000
MAX_NOMBRE = 60

cerrojo = threading.Lock()
os.makedirs(DATOS, exist_ok=True)


def obtener_clave():
    if os.environ.get("ANEM_CLAVE_ADMIN"):
        return os.environ["ANEM_CLAVE_ADMIN"]
    if os.path.exists(FICHERO_CLAVE):
        with open(FICHERO_CLAVE, encoding="utf-8") as f:
            return f.read().strip()
    clave = secrets.token_urlsafe(9)
    with open(FICHERO_CLAVE, "w", encoding="utf-8") as f:
        f.write(clave)
    return clave


CLAVE = obtener_clave()


def cargar():
    try:
        with open(FICHERO, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return []


def guardar(lista):
    tmp = FICHERO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(lista, f, ensure_ascii=False, indent=1)
    os.replace(tmp, FICHERO)


class ErrorPeticion(Exception):
    def __init__(self, codigo, mensaje):
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje


def texto_valido(valor, campo, maximo):
    if not isinstance(valor, str) or not valor.strip():
        raise ErrorPeticion(400, f"Falta el campo «{campo}»")
    valor = valor.strip()
    if len(valor) > maximo:
        raise ErrorPeticion(400, f"«{campo}» es demasiado largo (máx. {maximo} caracteres)")
    return valor


def ahora_ms():
    return int(time.time() * 1000)


class Manejador(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLICO, **kwargs)

    # ---------- utilidades ----------
    def _json(self, codigo, obj):
        cuerpo = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(cuerpo)

    def _leer(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_CUERPO:
            raise ErrorPeticion(413, "Petición demasiado grande")
        try:
            datos = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            raise ErrorPeticion(400, "JSON no válido")
        if not isinstance(datos, dict):
            raise ErrorPeticion(400, "JSON no válido")
        return datos

    def _ruta(self):
        u = urlparse(self.path)
        return [p for p in u.path.split("/") if p], parse_qs(u.query)

    def _api(self, funcion):
        try:
            funcion()
        except ErrorPeticion as e:
            self._json(e.codigo, {"error": e.mensaje})
        except Exception as e:  # noqa: BLE001
            self._json(500, {"error": "Error interno: " + str(e)})

    @staticmethod
    def _buscar(lista, cid):
        for c in lista:
            if c.get("id") == cid:
                return c
        raise ErrorPeticion(404, "Comentario no encontrado")

    # ---------- GET ----------
    def do_GET(self):
        partes, q = self._ruta()
        if partes == ["api", "comentarios"]:
            def f():
                with cerrojo:
                    self._json(200, cargar())
            return self._api(f)
        if partes == ["api", "admin"]:
            return self._json(200, {"ok": q.get("clave", [""])[0] == CLAVE})
        if partes[:1] == ["api"]:
            return self._json(404, {"error": "No existe"})
        return super().do_GET()

    # ---------- POST ----------
    def do_POST(self):
        partes, _ = self._ruta()

        def crear():
            d = self._leer()
            ancla = d.get("ancla")
            if not isinstance(ancla, dict) or len(json.dumps(ancla)) > 20000:
                raise ErrorPeticion(400, "Ancla no válida")
            c = {
                "id": uuid.uuid4().hex[:12],
                "ancla": ancla,
                "texto": texto_valido(d.get("texto"), "texto", MAX_TEXTO),
                "autor": texto_valido(d.get("autor"), "autor", MAX_NOMBRE),
                "autorId": str(d.get("autorId") or "")[:64],
                "fecha": ahora_ms(),
                "resuelto": False,
                "respuestas": [],
            }
            with cerrojo:
                lista = cargar()
                lista.append(c)
                guardar(lista)
            self._json(201, c)

        def responder():
            d = self._leer()
            r = {
                "id": uuid.uuid4().hex[:12],
                "texto": texto_valido(d.get("texto"), "texto", MAX_TEXTO),
                "autor": texto_valido(d.get("autor"), "autor", MAX_NOMBRE),
                "autorId": str(d.get("autorId") or "")[:64],
                "fecha": ahora_ms(),
            }
            with cerrojo:
                lista = cargar()
                c = self._buscar(lista, partes[2])
                c.setdefault("respuestas", []).append(r)
                guardar(lista)
            self._json(201, c)

        if partes == ["api", "comentarios"]:
            return self._api(crear)
        if len(partes) == 4 and partes[:2] == ["api", "comentarios"] and partes[3] == "respuestas":
            return self._api(responder)
        self._json(404, {"error": "No existe"})

    # ---------- PATCH (resolver / reabrir) ----------
    def do_PATCH(self):
        partes, _ = self._ruta()

        def f():
            d = self._leer()
            with cerrojo:
                lista = cargar()
                c = self._buscar(lista, partes[2])
                c["resuelto"] = bool(d.get("resuelto"))
                if c["resuelto"]:
                    c["resueltoPor"] = str(d.get("autor") or "")[:MAX_NOMBRE]
                    c["fechaResuelto"] = ahora_ms()
                guardar(lista)
            self._json(200, c)

        if len(partes) == 3 and partes[:2] == ["api", "comentarios"]:
            return self._api(f)
        self._json(404, {"error": "No existe"})

    # ---------- DELETE ----------
    def do_DELETE(self):
        partes, q = self._ruta()

        def f():
            autor_id = q.get("autorId", [""])[0]
            es_admin = q.get("clave", [""])[0] == CLAVE
            with cerrojo:
                lista = cargar()
                c = self._buscar(lista, partes[2])
                if not es_admin and (not autor_id or autor_id != c.get("autorId")):
                    raise ErrorPeticion(403, "Solo puedes eliminar tus propios comentarios")
                lista.remove(c)
                guardar(lista)
            self._json(200, {"ok": True})

        if len(partes) == 3 and partes[:2] == ["api", "comentarios"]:
            return self._api(f)
        self._json(404, {"error": "No existe"})

    def log_message(self, fmt, *args):
        primero = str(args[0]) if args else ""
        if primero.startswith("GET /api/"):
            return  # no llenar la consola con las consultas periódicas
        super().log_message(fmt, *args)


def ip_local():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def main():
    puerto = int(os.environ.get("PORT") or (sys.argv[1] if len(sys.argv) > 1 else 8000))
    if not os.path.exists(os.path.join(PUBLICO, "index.html")):
        print("Falta publico/index.html. Ejecuta antes:  python preparar.py")
        sys.exit(1)
    servidor = ThreadingHTTPServer(("0.0.0.0", puerto), Manejador)
    ip = ip_local()
    print("\n  Réplica de ANEM con comentarios")
    print(f"  · En este ordenador:   http://localhost:{puerto}/")
    if ip:
        print(f"  · En tu red local:     http://{ip}:{puerto}/")
    print(f"  · Modo administrador:  http://localhost:{puerto}/?admin={CLAVE}")
    print(f"  · Comentarios en:      {FICHERO}")
    print("  (Ctrl+C para parar)\n")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
