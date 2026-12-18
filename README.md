# ✈️ Alas Fiesta

https://gab20031995.github.io/alas-fiesta/

Juego de aviones en 3D para jugar en grupo: la **pantalla grande** (TV, proyector o laptop) muestra la partida y cada jugador usa **su teléfono como mando**. Hasta **4 jugadores** en pantalla dividida. Todo corre en el navegador, sin instalar nada.

## Modos de juego

- **🏁 Carrera**: atraviesa los anillos en orden. El anillo verde es el siguiente y el amarillo el que sigue; una flecha verde te señala el camino. Cada anillo recarga un poco tu turbo. De 1 a 5 vueltas.
- **💥 Combate**: derriba a los demás con la ametralladora y los misiles teledirigidos. Gana quien llegue primero a los derribos elegidos (3, 5, 10 o 15) o quien tenga más al terminar los 4 minutos. Recoge ❤️ para recuperar salud y 🚀 para más misiles.

Si chocas contra el suelo vuelves a aparecer en unos segundos (en carrera, en el último anillo que pasaste).

## Escenarios

| Escenario | Descripción |
|---|---|
| Archipiélago | Islas tropicales sobre el mar |
| Cañón Rojo | Recorrido dentro de un cañón del desierto |
| Picos Nevados | Valles entre montañas nevadas |

## Aviones

| Avión | Estilo | Velocidad | Manejo | Blindaje | Poder |
|---|---|---|---|---|---|
| Halcón | Equilibrado | ●●● | ●●● | ●●● | ●●● |
| Avispa | Biplano muy ágil | ●● | ●●●●● | ●● | ●●● |
| Toro | Pesado y resistente | ●● | ●● | ●●●●● | ●●●●● |
| Rayo | Jet veloz | ●●●●● | ●● | ●●● | ●●● |

## Cómo jugar

1. Abre la página del juego en la computadora conectada al proyector o TV.
2. Cada jugador escanea el **código QR** con su teléfono (o entra a la dirección que aparece y escribe el código de sala de 4 letras).
3. Escribe tu nombre, toca **Unirme** y elige tu avión con ◀ ▶.
4. El jugador 1 es el líder: elige modo, escenario y vueltas/derribos, y toca **¡Despegar!** (también se puede desde la pantalla).
5. Gira el teléfono en horizontal y ¡a volar!

### Controles del teléfono
- **Palanca (lado izquierdo)**: desliza el dedo; arriba sube, abajo baja, a los lados gira.
- **DISPARAR** (mantener), **MISIL**, **TURBO** (mantener) y **FRENO**.
- En ⚙ puedes activar **volar inclinando el teléfono**, invertir arriba/abajo (como piloto de verdad) y la vibración.

### Sin teléfono
En la sala, abre "¿Sin teléfono? Jugar con teclado":
- **Flechas** dirigir · **Espacio** disparar · **Enter** misil · **Shift derecho** turbo
- **WASD** dirigir · **F** disparar · **G** misil · **Shift izquierdo** turbo

## Cómo funciona

- Sitio 100 % estático (HTML + JavaScript), listo para **GitHub Pages**.
- Gráficos 3D con [three.js](https://threejs.org/); el terreno se genera con ruido y los modelos están hechos con figuras simples.
- Teléfono ↔ pantalla por **WebRTC** usando [PeerJS](https://peerjs.com/) y su servidor público gratuito de señalización (solo para presentarse; los controles viajan directo entre dispositivos).
- Funciona mejor con todos en la misma red Wi-Fi, aunque también sirve con datos móviles.

## Desarrollo local

```bash
python3 -m http.server 8080
# abre http://localhost:8080
```

Para probar sin internet puedes correr tu propio PeerServer (`npx peerjs --port 9000`) y abrir `http://localhost:8080/?afpeer=localhost:9000`.

Librerías incluidas en `lib/` (licencia MIT): three.js r170, PeerJS 1.5.5, qrcode-generator.
