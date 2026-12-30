# Mi Track

App personal de Google Apps Script: anual por cliente y simulador de honorarios.
Es independiente: usa su propia planilla y no lee datos de ninguna otra app.

- `mi-track/`: los archivos de la app.
- `tests/`: pruebas de las cuentas (`node --test tests/*.test.js`).

## Publicar

1. En el proyecto de Apps Script: **Implementar → Nueva implementación → Aplicación web**.
2. Ejecutar como **Yo**, acceso **Solo yo**.
3. Abrir la URL y autorizar. La planilla "Mi Track - Datos" se crea sola.

## Actualizar escalas

Están al principio de `mi-track/Calculo.html`. La de sociedades se elige según el año en que
**inicia** el ejercicio. Si falta un año, la app usa la más cercana y lo avisa.

No subir datos de clientes ni links de planillas a este repo.
