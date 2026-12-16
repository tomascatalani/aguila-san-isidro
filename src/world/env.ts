// Cielo físico (Sky), sol de tarde, niebla atmosférica y mapa de entorno para PBR.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export interface Environment { sky: Sky; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; sunDir: THREE.Vector3; update(focus: THREE.Vector3, camera: THREE.Camera): void; }

export function createEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, quality: 'low' | 'high'): Environment {
  // Tarde luminosa de diciembre en San Isidro: sol al oeste-noroeste, ~38° de altura.
  const elevation = 38 * Math.PI / 180, azimuth = -68 * Math.PI / 180; // desde el norte (-Z), negativo = hacia el oeste
  const sunDir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation)).normalize();

  const sky = new Sky();
  sky.scale.setScalar(16000);
  const u = sky.material.uniforms;
  u.turbidity.value = 5.5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.copy(sunDir);
  sky.material.depthWrite = false;
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  renderer.toneMappingExposure = 1.0;

  // Entorno PBR a partir del cielo
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const sky2 = new Sky(); sky2.scale.setScalar(1000);
  for (const k of Object.keys(u)) (sky2.material.uniforms as Record<string, THREE.IUniform>)[k].value = (u as Record<string, THREE.IUniform>)[k].value;
  envScene.add(sky2);
  // suelo verde-grisáceo para que el rebote no sea todo cielo
  const groundEnv = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#59604a' }));
  groundEnv.position.y = -5; envScene.add(groundEnv);
  const rt = pmrem.fromScene(envScene, 0.02, 1, 2000);
  scene.environment = rt.texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  // Neblina: color del horizonte
  const haze = new THREE.Color('#b9c7d3');
  scene.fog = new THREE.FogExp2(haze, quality === 'high' ? 0.000105 : 0.00016);
  scene.background = haze.clone();

  const sun = new THREE.DirectionalLight('#fff4e2', 2.4);
  sun.position.copy(sunDir).multiplyScalar(400);
  sun.castShadow = renderer.shadowMap.enabled;
  if (sun.castShadow) {
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const S = quality === 'high' ? 160 : 90;
    sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    const c = sun.shadow.camera;
    c.left = -S; c.right = S; c.top = S; c.bottom = -S; c.near = 1; c.far = 1200;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
    sun.shadow.radius = 5;
    (sun.shadow as THREE.LightShadow & { intensity: number }).intensity = 0.7; // sombras más claras
  }
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#e4eefc', '#8f8a6a', 1.25);
  scene.add(hemi);

  const tmp = new THREE.Vector3();
  return {
    sky, sun, hemi, sunDir,
    update(focus, camera) {
      sky.position.copy(camera.position);
      // sombra centrada en el foco, ajustada a la grilla de texeles (sin parpadeo)
      const S = sun.shadow.camera.right * 2, texel = S / sun.shadow.mapSize.x;
      tmp.copy(focus);
      tmp.x = Math.round(tmp.x / texel) * texel; tmp.z = Math.round(tmp.z / texel) * texel;
      sun.target.position.copy(tmp);
      sun.position.copy(tmp).addScaledVector(sunDir, 500);
      sun.target.updateMatrixWorld();
    },
  };
}
