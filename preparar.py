#!/usr/bin/env python3
"""
Descarga la página principal de https://www.anem.es/web/ y genera la réplica
en publico/index.html, añadiéndole el sistema de comentarios.

Uso:  python preparar.py
Vuelve a ejecutarlo cuando quieras actualizar la réplica con la web real.
Los comentarios (datos/comentarios.json) no se tocan.
"""
import os
import re
import urllib.request

URL = "https://www.anem.es/web/"
BASE = os.path.dirname(os.path.abspath(__file__))
DESTINO = os.path.join(BASE, "publico", "index.html")


def descargar(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (replica-comentarios)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", errors="replace")


def transformar(html):
    # 1) URLs "//dominio/..." -> "https://dominio/..." (para que funcionen fuera de anem.es)
    html = re.sub(r'''(=\s*["'])//(?=[a-zA-Z0-9])''', r"\1https://", html)
    html = html.replace("url(//", "url(https://")

    # 2) Quitar estadísticas/analítica para no ensuciar las métricas de la web real
    html = re.sub(r'<script[^>]*id="jetpack-stats-js(?:-before)?"[^>]*>.*?</script>\s*', "", html, flags=re.S)
    html = re.sub(r'<script[^>]*src="[^"]*(?:googletagmanager\.com|stats\.wp\.com)[^"]*"[^>]*>\s*</script>\s*', "", html)

    # 3) Que los buscadores no indexen la réplica
    html = re.sub(r"<meta name=['\"]robots['\"][^>]*>", '<meta name="robots" content="noindex, nofollow">', html, count=1)

    # 4) Inyectar el sistema de comentarios
    html = html.replace("</head>", '<link rel="stylesheet" href="comentarios/comentarios.css">\n</head>', 1)
    idx = html.rfind("</body>")
    html = html[:idx] + '<script src="comentarios/comentarios.js"></script>\n' + html[idx:]
    return html


def main():
    html = transformar(descargar(URL))
    os.makedirs(os.path.dirname(DESTINO), exist_ok=True)
    with open(DESTINO, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)
    print("Réplica generada en", DESTINO)


if __name__ == "__main__":
    main()
