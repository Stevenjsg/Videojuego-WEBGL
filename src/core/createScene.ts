import * as THREE from "three";

export type SceneLighting = {
  skyColor: THREE.ColorRepresentation;
  groundColor: THREE.ColorRepresentation;
  ambientIntensity: number;
  floorColor: THREE.ColorRepresentation;
  floorIntensity: number;
  fogColor: THREE.ColorRepresentation;
  fogNear: number;
  /** Distancia a la que la niebla es totalmente opaca. */
  fogFar: number;
};

export function createScene(lighting: SceneLighting) {
  const scene = new THREE.Scene();

  // Niebla lineal: opaca justo en `fogFar` (= far de la cámara), así el
  // recorte del plano lejano y la carga de chunks lejanos no se notan.
  scene.fog = new THREE.Fog(
    lighting.fogColor,
    lighting.fogNear,
    lighting.fogFar,
  );
  scene.background = new THREE.Color(lighting.fogColor);

  // Ambiente hemisférico: da volumen (techo/suelo distintos) sin anular la
  // linterna como fuente principal.
  const ambient = new THREE.HemisphereLight(
    lighting.skyColor,
    lighting.groundColor,
    lighting.ambientIntensity,
  );
  scene.add(ambient);

  // Relleno del suelo: hemisférica con la mitad inferior negra. Las caras que
  // miran arriba la reciben entera, las paredes a medias y los techos nada.
  scene.add(
    new THREE.HemisphereLight(lighting.floorColor, 0x000000, lighting.floorIntensity),
  );

  // Luz puntual muy tenue en el techo — da una referencia espacial sin revelar nada
  const ceiling = new THREE.PointLight(0x1a000a, 0.25, 14, 2.2);
  ceiling.position.set(0, 3.5, 0);
  scene.add(ceiling);

  return scene;
}
