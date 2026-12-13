# Expo Updates / EAS Update — MyFinance

## Estado actual (APK base para OTA)

| | |
|---|---|
| Versión nativa | 1.1.1 |
| versionCode | 3 |
| Runtime | `1.1.1` (`runtimeVersion.policy: "appVersion"`) |
| Canal embebido | `production` |
| Branch EAS correspondiente | `production` |
| `updates.url` | `https://u.expo.dev/0fcaccde-3221-45c9-acd8-9d3ea4d0a0d3` |
| `checkAutomatically` | `ON_LOAD` (chequea al abrir la app) |
| `fallbackToCacheTimeout` | `0` (nunca bloquea el arranque esperando red; usa el bundle ya descargado/embebido) |
| `EXPO_PUBLIC_API_BASE_URL` | `http://myfinance.home.arpa:3000/api/v1` (igual en `preview` y `production`) |

Este fue el primer APK de MyFinance con `expo-updates`. Los v1.0.0 y v1.1.0
anteriores no tienen esta capacidad y nunca recibirán OTA: sólo v1.1.1 en
adelante.

## Cuándo usar OTA vs. generar un APK nuevo

**OTA (JS/TS puro, mismo runtime)**: pantallas, estilos, lógica de negocio,
nuevas funcionalidades que no agreguen módulos nativos, correcciones de
bugs. Requisito: **no tocar `version` en `app.json`** mientras se publique
sólo por OTA (el runtime está atado a `version` por la policy
`appVersion`; cambiarla rompe la compatibilidad con los APK ya instalados).

**APK nuevo**: nueva dependencia nativa, cambio de SDK de Expo, cambio de
permisos Android/iOS, cambio de `expo-build-properties` u otra
configuración nativa, o cualquier cambio que de hecho requiera subir
`version`/`runtimeVersion`.

## Publicar una actualización OTA

```bash
cd mobile
# cambios de código ya commiteados, SIN tocar "version" en app.json
npx eas-cli update --branch production --message "texto breve del cambio"
```

Para probar antes en el canal de pruebas (requiere un APK de perfil
`preview` instalado, canal `preview`):

```bash
npx eas-cli update --branch preview --message "texto breve del cambio"
```

## Verificar una actualización publicada

```bash
npx eas-cli update:list --branch production --limit 5
npx eas-cli channel:view production
```

Confirmar que `Runtime Version` coincide con el `runtimeVersion` embebido
en el APK instalado (`1.1.1` para este build). Si no coincide, el
dispositivo nunca la va a recibir.

## Rollback de una OTA

```bash
# Volver al bundle nativo embebido en el APK (descarta todas las OTA):
npx eas-cli update --branch production --message "rollback" --republish \
  --group <group-id-anterior>  # o usar el flag --rollback-to-embedded si está disponible en la versión de eas-cli instalada
```

En la práctica, lo más simple y confiable es republicar el `group` bueno
anterior con `eas update:republish --branch production --group <id>`,
obtenido de `eas update:list`. Nunca borra el APK nativo: el peor caso es
que el usuario quede en el bundle embebido original hasta la próxima
publicación válida.

## Limitaciones y costos

- Plan gratuito de EAS: límite mensual de builds nativos y de "MAU" de
  Updates; publicar actualizaciones OTA en sí no tiene costo de build, sólo
  cuenta como actividad de Updates.
- OTA nunca cruza `runtimeVersion` distintos: si se sube `version` en
  `app.json`, hace falta un APK nuevo para que los dispositivos puedan
  volver a recibir actualizaciones.
- Sin conectividad, la app usa el último bundle descargado con éxito
  (comportamiento por defecto de `expo-updates`); `fallbackToCacheTimeout:
  0` evita que el arranque quede colgado esperando red.
- Validación de configuración (este documento) **no reemplaza una prueba
  manual real en un dispositivo Android**: instalar el APK, publicar una
  OTA de prueba no destructiva y confirmar que se aplica al reabrir.
