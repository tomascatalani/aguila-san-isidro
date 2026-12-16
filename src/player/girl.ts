// Nena de reemplazo (si ctx.buildHumanoid no está o falla). Low-poly con animación procedural.
import * as THREE from 'three';
import type { HumanoidAnim, HumanoidRig } from '../core/types';
import { CHARACTERS } from '../core/config';

export function placeholderGirl(castShadow: boolean): HumanoidRig {
  const def = CHARACTERS.find((c) => c.id === 'nena');
  const H = def?.heightM ?? 1.25;
  const k = H / 1.25;
  const skin = new THREE.MeshStandardMaterial({ color: '#f1c7a5', roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: def?.shirt ?? '#ff6fa8', roughness: 0.85 });
  const pants = new THREE.MeshStandardMaterial({ color: def?.pants ?? '#3b5bdb', roughness: 0.9 });
  const hair = new THREE.MeshStandardMaterial({ color: '#5a3720', roughness: 0.7 });
  const shoe = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 });
  const eye = new THREE.MeshBasicMaterial({ color: '#2b1a10' });

  const root = new THREE.Group();
  root.name = 'nena-placeholder';
  const body = new THREE.Group();
  root.add(body);
  body.scale.setScalar(k);

  const hipY = 0.58;
  // piernas (pivote en cadera)
  const legs: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.075, hipY, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.42, 4, 8), pants);
    thigh.position.y = -0.26;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.16), shoe);
    foot.position.set(0, -0.54, -0.03);
    leg.add(thigh, foot);
    body.add(leg);
    legs.push(leg);
  }
  // vestido / remera
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.42, 10), shirt);
  torso.position.y = hipY + 0.17;
  body.add(torso);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.14, 12), shirt);
  skirt.position.y = hipY - 0.02;
  body.add(skirt);
  // brazos (pivote en hombro)
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.16, hipY + 0.35, 0);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.3, 4, 8), skin);
    a.position.y = -0.18;
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.08, 4, 8), shirt);
    sleeve.position.y = -0.04;
    arm.add(a, sleeve);
    arm.rotation.z = side * 0.12;
    body.add(arm);
    arms.push(arm);
  }
  // cabeza
  const headG = new THREE.Group();
  headG.position.y = hipY + 0.5;
  body.add(headG);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), skin);
  head.position.y = 0.12;
  headG.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), hair);
  hairCap.position.y = 0.13;
  hairCap.rotation.x = 0.25;
  headG.add(hairCap);
  const pony = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.18, 4, 8), hair);
  pony.position.set(0, 0.1, 0.15);
  pony.rotation.x = 0.5;
  headG.add(pony);
  for (const side of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), eye);
    e.position.set(side * 0.045, 0.13, -0.12);
    headG.add(e);
  }
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = castShadow; });

  let anim: HumanoidAnim = 'idle';
  let phase = 0;
  let amp = 0;
  let t = 0;
  return {
    root,
    setAnim(a) { anim = a; },
    update(dt) {
      t += dt;
      const target = anim === 'run' ? 1 : anim === 'walk' ? 0.55 : 0;
      amp += (target - amp) * Math.min(1, dt * 8);
      phase += dt * (anim === 'run' ? 11 : 7);
      const s = Math.sin(phase) * amp;
      legs[0].rotation.x = s * 0.9; legs[1].rotation.x = -s * 0.9;
      arms[0].rotation.x = -s * 1.0; arms[1].rotation.x = s * 1.0;
      body.position.y = Math.abs(Math.cos(phase)) * 0.05 * amp;
      body.rotation.x = -0.12 * amp;
      if (anim === 'jump' || anim === 'fall') {
        const up = anim === 'jump' ? -2.6 : -2.2;
        arms[0].rotation.x = arms[1].rotation.x = up;
        arms[0].rotation.z = -0.5; arms[1].rotation.z = 0.5;
        legs[0].rotation.x = 0.5; legs[1].rotation.x = -0.2;
      } else if (anim === 'wave') {
        arms[1].rotation.x = -2.8 + Math.sin(t * 10) * 0.3;
      } else {
        arms[0].rotation.z = -0.12; arms[1].rotation.z = 0.12;
      }
      if (anim === 'idle') headG.rotation.y = Math.sin(t * 0.7) * 0.25;
      else headG.rotation.y *= 0.9;
      pony.rotation.x = 0.5 + amp * 0.5 + Math.sin(phase * 2) * 0.15 * amp;
    },
  };
}
