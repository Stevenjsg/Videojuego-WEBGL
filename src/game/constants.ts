/**
 * Distancia máxima de visión (m). La niebla es opaca a esta distancia y la
 * cámara no dibuja más allá; los chunks dentro de ella se cargan antes de
 * empezar, así no se ve aparecer el mapa.
 */
const VIEW_DISTANCE = 20;

export const GAME = {
  PIXEL_RATIO_CAP: 1.5,
  VIEW_DISTANCE,

  /** Estética PlayStation 1 (ver systems/PS1Effect.ts). */
  PS1: {
    ENABLED: true,
    /** Resolución vertical interna (px). */
    HEIGHT: 240,
    /** Bits por canal (5 = color de 15 bits como la PS1). */
    COLOR_BITS: 5,
    /** Rejilla de snapping de vértices (más bajo = más temblor). */
    SNAP_GRID: 120,
  },

  LIGHTING: {
    /** Exposición del tone mapping (ACES). */
    EXPOSURE: 0.9,
    /** Luz ambiental hemisférica: cielo frío arriba, suelo cálido abajo. */
    SKY_COLOR: 0x8c94b4,
    GROUND_COLOR: 0x2e2622,
    /** Bajo a propósito: la oscuridad la rompen las lámparas y la linterna. */
    AMBIENT_INTENSITY: 0.6,
    /** Relleno cálido desde arriba: ilumina sobre todo el suelo. 0 = apagado. */
    FLOOR_COLOR: 0xffc890,
    FLOOR_INTENSITY: 0.5,
    FOG_COLOR: 0x08080c,
    /** La niebla empieza aquí y es opaca en VIEW_DISTANCE. */
    FOG_NEAR: 2,
  },

  /** Sensibilidad base del ratón (el menú de pausa la multiplica). */
  MOUSE_SENSITIVITY: 0.002,

  PLAYER: {
    /** Balanceo de cámara al caminar: amplitud (m) y pasos por segundo. */
    HEAD_BOB: { AMPLITUDE: 0.035, STEPS_PER_SEC: 1.9, RUN_MULT: 1.45 },
    HEIGHT: 1.8,
    RADIUS: 0.3,
    BASE_SPEED: 1.5,
    SUBSTEPS: 2,
    HP: 3,
  },

  ENEMY: {
    URL: "/models/enemy/azure_automaton.glb",
    SCALE: 0.85,
    SPEED: 2,
    CATCH_DISTANCE: 1.2,
    HIT_GRACE_SECONDS: 2.5,
    SPAWN: { x: 5.7, y: 0.2, z: 0.5 },
    /** Rango de detección base (sin correr) */
    DETECTION_RANGE: 8,
    /** Rango de detección extra si el player corre */
    DETECTION_RANGE_RUNNING: 14,
    /** Segundos que el enemy busca en la última posición conocida */
    SEARCH_DURATION: 4,
    /** Pasos: velocidad de reproducción (<1 = más lentos y graves) y filtro. */
    FOOTSTEPS: { RATE: 0.65, LOWPASS_HZ: 700, VOLUME: 0.9, MAX_DISTANCE: 18 },
    /** Abre puertas sin llave a esta distancia (m)… */
    DOOR_REACH: 1.4,
    /** …tras forcejear este tiempo (s) con el pomo. */
    DOOR_OPEN_DELAY: 0.6,
    /**
     * Agente de la navmesh (ver NavMeshSystem). RADIUS: algo mayor que el
     * radio de colisión con el mundo (0.45 × 0.7 = 0.32, EnemySystem) para no
     * rozar paredes, pero pequeño para no cerrar los huecos de puerta de 1 m.
     * MAX_CLIMB: el primer escalón de la escalera del hall mide 0.43 m.
     */
    NAV: { RADIUS: 0.38, HEIGHT: 1.8, MAX_CLIMB: 0.5 },
  },

  LEVEL1: {
    /** Generado con `pnpm chunk-maps` desde ModernApartment.glb */
    URL: "/models/apartment/chunks/manifest.json",
    DEBUG: false,
    /**
     * Girado 180º y colocado para que su única puerta (hueco entre
     * COL_WALL_DOOR_LF y .002: x 12.29..13.46, cara exterior z 4.485) quede
     * justo detrás de la puerta de salida de la sala segura de Zona1
     * (x -4.1, z 22), con su suelo (COL_FLOOR, y 0.006) a la altura del hall (0.5).
     * Con la escala S = 1.2 de scripts/chunk-maps.mjs (medidas de antes sin escalar):
     * x = -4.106 + 12.875·S, y = 0.5 - 0.006·S, z = 22 + 4.485·S.
     */
    POS: { x: 11.344, y: 0.4928, z: 27.382 },
    ROT_Y: Math.PI,
    /** Metros alrededor del jugador que deben estar cargados al entrar. */
    GATE_RADIUS: VIEW_DISTANCE,
  },
  LEVEL1_ZONE1: {
    /** Generado con `pnpm chunk-maps` desde Zona1.glb */
    URL: "/models/Zona1/chunks/manifest.json",
    POS: { x: 0, y: 0, z: 0 },
    DEBUG: false,
  },

  /** Lluvia en las ventanas: solo suena cerca de cada una (ver Game.updateRain). */
  RAIN: {
    /** A partir de esta distancia (m) ya no se oye. */
    RANGE: 4.5,
    VOLUME: 0.6,
  },
  UI: {
    ITEMS_TOTAL: 5,
  },

  HDRI: {
    URL: "/hdri/qwantani_dusk_2_puresky_2k.exr",
    INTENSITY: 0.02,
  },
};
