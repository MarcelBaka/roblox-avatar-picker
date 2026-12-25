// Podgląd 3D: scena, sterowanie kamerą i wczytywanie modeli Robloxa.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";

const CDN = "/api/cdn/";

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response.text();
}

/** Pobiera OBJ, MTL i tekstury; kończy się, gdy wszystko jest gotowe do pokazania. */
export async function loadModel(data) {
  const [objText, mtlText] = await Promise.all([fetchText(data.obj), fetchText(data.mtl)]);

  const manager = new THREE.LoadingManager();
  // Gdyby MTL zawierał pełne adresy CDN, też kierujemy je przez lokalny proxy.
  manager.setURLModifier((url) => (/^https?:/i.test(url) ? CDN + new URL(url).pathname.slice(1) : url));
  const ready = new Promise((resolve) => { manager.onLoad = resolve; });
  manager.itemStart("model");

  // Roblox podaje w map_d tę samą teksturę co w map_Kd. Three.js czytałby z niej
  // jasność jako przezroczystość i postać by prześwitywała, więc pomijamy map_d
  // i korzystamy z kanału alfa samej tekstury (alphaTest niżej).
  const mtl = mtlText.split("\n").filter((line) => !/^\s*map_d\s/i.test(line)).join("\n");
  const materials = new MTLLoader(manager).setMaterialOptions({ side: THREE.DoubleSide }).parse(mtl, CDN);
  materials.preload();
  for (const material of Object.values(materials.materials)) {
    if (material.map) material.alphaTest = 0.5;
  }

  const object = new OBJLoader(manager).setMaterials(materials).parse(objText);
  object.traverse((node) => { node.castShadow = node.receiveShadow = Boolean(node.isMesh); });
  manager.itemEnd("model");
  await ready;

  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) {
    disposeModel(object);
    throw new Error("Pusty model");
  }
  const center = box.getCenter(new THREE.Vector3());

  // Kamera z Robloxa mówi, z której strony postać ma przód.
  const view = new THREE.Vector3(0.35, 0.15, -1);
  if (data.camera?.position) {
    const { x, y, z } = data.camera.position;
    const fromRoblox = new THREE.Vector3(x, y, z).sub(center);
    if (fromRoblox.lengthSq() > 0.01) view.copy(fromRoblox);
  }

  // Stopy na środku płyty, w punkcie (0, 0, 0).
  object.position.set(-center.x, -box.min.y, -center.z);
  return { object, size: box.getSize(new THREE.Vector3()), view: view.normalize() };
}

export function disposeModel(object) {
  object.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry.dispose();
    for (const material of [node.material].flat()) {
      material.map?.dispose();
      material.dispose();
    }
  });
}

function createBaseplate() {
  const studs = 12;
  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({ color: 0xa3a2a5 });

  const plate = new THREE.Mesh(new THREE.BoxGeometry(studs, 0.4, studs), material);
  plate.position.y = -0.4;
  plate.receiveShadow = true;

  const pegs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 20), material, studs * studs);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < studs * studs; i++) {
    matrix.setPosition((i % studs) - studs / 2 + 0.5, -0.1, Math.floor(i / studs) - studs / 2 + 0.5);
    pegs.setMatrixAt(i, matrix);
  }
  pegs.receiveShadow = true;

  group.add(plate, pegs);
  return group;
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 500);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI * 0.52; // nie schodź pod płytę

    // Miękkie światło z każdej strony plus jedno mocniejsze, które rzuca cień.
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 4;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c2c9, 2), this.sun, this.sun.target, createBaseplate());

    this.current = null;
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement);
    this.renderer.setAnimationLoop(() => {
      if (!this.current) return;
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas.parentElement;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  show(model) {
    this.clear();
    this.current = model.object;
    this.scene.add(model.object);

    const { x, y, z } = model.size;
    const radius = Math.max(x, y, z) / 2;
    const target = new THREE.Vector3(0, y / 2, 0);

    // Odległość, przy której cała postać mieści się w pionie i w poziomie.
    const vertical = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const width = Math.hypot(x, z) / 2;
    const distance = 1.15 * Math.max(y / 2 / vertical, width / (vertical * this.camera.aspect)) + width;

    this.controls.target.copy(target);
    this.controls.minDistance = radius * 1.2;
    this.controls.maxDistance = distance * 3;
    this.camera.position.copy(target).addScaledVector(model.view, distance);
    this.camera.far = distance * 10;
    this.camera.updateProjectionMatrix();
    this.controls.update();

    // Światło z góry, lekko z boku i od przodu postaci.
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), model.view).normalize();
    this.sun.target.position.copy(target);
    this.sun.position.copy(target)
      .addScaledVector(model.view, radius * 3)
      .addScaledVector(side, radius * 2)
      .add(new THREE.Vector3(0, radius * 4, 0));
    const reach = radius * 2.5;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: radius * 12 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  clear() {
    if (this.current) this.scene.remove(this.current);
    this.current = null;
  }
}
