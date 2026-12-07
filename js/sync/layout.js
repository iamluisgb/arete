// Qué ficheros hay en el sync de Raiatech y cómo se llaman (docs/PLAN-PLUS.md · F2). Lo leen la
// app (js/sync/raiatech.js) y el Worker (workers/sync), que tienen que coincidir: el servidor
// solo ve el HMAC de estas rutas, nunca la ruta.
export const DB_PATH = 'arete/db.json';            // la db (el wrapper del motor de sync)
export const QUIRON_PATH = 'arete/quiron.json';    // la conversación y la memoria de Quirón
// Fichero de control: prueba que una clave es la de este sync sin descifrar datos de verdad.
export const KEYCHECK_PATH = 'arete/keycheck';
export const KEYCHECK_TEXT = 'arete-sync-keycheck-v1';
