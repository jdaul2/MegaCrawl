import { FinaleView } from "./finaleview";
import { isRoof } from "../dungeon/roof";
import { waypointMark } from "../game/waypoints";
import { mutVision } from "../game/mutations";
import { updateVines } from "./vines";
import * as THREE from "three";
import { stuff } from "./surface";
import { EYE_HEIGHT, FLY_LIFT, TILE, WALL_HEIGHT, colourOf } from "../constants";
import { isDoor } from "../dungeon/doors";
import { F, featProps, isSolid, isWallLike } from "../dungeon/feature";
import { DATA } from "../data";
import { type Actor, hasStatus, hostileTo, tileX, tileY } from "../game/actor";
import { facing } from "../game/ai";
import { weaponDelaySeconds } from "../game/combat";
import type { Game } from "../game/game";
import { mutLevel } from "../game/mutations";
import type { Chest } from "../game/chests";
import { type Item, itemName } from "../game/items";
import type { Ongoing } from "../game/magic";
import type { Monster } from "../game/monster";
import { Approaches } from "./approach";
import type { Surroundings } from "../audio/places";
import { gauntlet, reach } from "./arms";
import { ChestView } from "./chestview";
import { finely, itemMesh, orb, shield, shieldColour } from "./itemmodels";
import type { BowRig } from "./bowrig";
import type { SlingRig } from "./slingrig";
import { LauncherView } from "./launcherview";
import { shared as lightmap } from "./lightmap";
import { Outside, type Space } from "./outside";
import { SnareView } from "./snare";
import { UNREST, daylight } from "./themes";
import { type Design, designOf } from "./legends";
import { MonsterView, outfit } from "./monsters";
import { MAX_REMAINS, type Remains } from "../game/marks";
import { OPTIONS, onOptions } from "../ui/options";
import { BodiesView, leavesBody } from "./bodies";
import { MarksView } from "./marks";
import { TracksView, footOf } from "./tracks";
import { BRAND_COLOUR, Vfx } from "./vfx";
import { sunDirection, watchMoon } from "./sky";
import { SOUND } from "../audio/sound";
import { Arm, PUNCH_SECONDS, Recoil, type StrokeSet, strokesFor } from "./swing";
import { type Pose, animateWeapon, radiant, weaponModel } from "./weapons";
import { LevelView } from "./world";
import { SEEN } from "./pieceview";
import { hiddenFrom } from "../game/setpieces";
import { Grade, type GradeLevels } from "./grade";
import { Critters } from "./critters";
import { gust, stir } from "./sway";
import { type ProjView, animateProjectile, buildProjectile, disposeProjectile, endProjectile, lookOf } from "./projlook";
import { weatherNow } from "../game/weather";

/** The colour the view takes inside thick smoke. */
const SMOKE = new THREE.Color(0x4c4c52);

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse((x) => {
    (x.userData.release as (() => void) | undefined)?.();
    if (x instanceof THREE.Mesh) {
      if (!x.geometry.userData.shared) x.geometry.dispose();
      const mm = x.material as THREE.Material | THREE.Material[];
      (Array.isArray(mm) ? mm : [mm]).forEach((m) => m.dispose());
    }
  });
}


/** Under a roof: light from everywhere and from above (floors are dark, and get most of it), and where the haze begins and closes. */
const INDOORS = { ambient: 3.6, above: 4.5, near: 8, far: 24 };
/** A branch's darkness in the distance, light enough to see shapes against. */
const haze = (c: number): number => [16, 8, 0].reduce((sum, b) => sum + (Math.min(255, Math.round(14 + ((c >> b) & 255) * 1.9)) << b), 0);

/** Where breath shows. */
const COLD = /ICE_CAVE|COCYTUS/;

export class Renderer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  /** Lightning outside: thunder follows, after a while and this loud. */
  onThunder?: (delay: number, loud: number) => void;
  camera = new THREE.PerspectiveCamera(75, 1, 0.05, 40);
  private levelView?: LevelView;
  readonly monsterViews = new Map<number, MonsterView>();
  private dyingViews: MonsterView[] = [];
  /** What the floor remembers. */
  private marks = new MarksView();
  private tracks = new TracksView();
  private bodies = new BodiesView(document.body.classList.contains("touch") ? 30 : MAX_REMAINS);
  /** What will be left of those who have just died. */
  private lies = new WeakMap<Monster, Remains>();
  private itemViews = new Map<number, THREE.Object3D>();
  /** Things shot or thrown. */
  private projViews = new Map<number, { mesh: THREE.Mesh; last: THREE.Vector3 }>();
  /** Missiles of magic (see projlook.ts). */
  private spellViews = new Map<number, ProjView>();
  private seenEffects = new WeakSet<object>();
  vfx: Vfx;
  /** The end, on the top of the tower. */
  finale!: FinaleView;
  /** Glowing parts of the wielded weapon (for enchantment / brand auras). */
  private vmGlow: { mats: THREE.MeshStandardMaterial[]; meshes: THREE.Mesh[]; colour: number; base: number } = { mats: [], meshes: [], colour: 0, base: 0 };
  private torch: THREE.PointLight;
  private projLights: THREE.PointLight[] = [];
  /** Light from everywhere, so that nothing near you is ever quite black. */
  private ambient = new THREE.AmbientLight(0x8c8aa0, INDOORS.ambient);
  private skyLight = new THREE.HemisphereLight(0xa0a0c0, 0x403020, INDOORS.above);
  /** Sun or moon; dark indoors. */
  private sun = new THREE.DirectionalLight(0xffffff, 0);
  private viewmodel = new THREE.Group();
  /** The strokes each hand's weapon alternates between. */
  private vmStrokes: StrokeSet = "fist";
  private vmOffStrokes: StrokeSet = "fist";
  private armR = new Arm(1);
  private armL = new Arm(-1);
  /** The level's own fog, and how far into a cloud of smoke you are. */
  private air = { near: 5, far: 17, colour: new THREE.Color() };
  private smoke = 0;
  private chestViews = new Map<Chest, ChestView>();
  private launcherViews = new Map<Ongoing, LauncherView>();
  /** How heavy the weapon feels, 0 to 1, from the delay of the last attack. */
  private vmWeight = 0;
  /** From 0 on the ground to 1 in full flight. */
  private aloft = 0;
  /** How far down the steps of a stairwell you are: you go down them as you walk in, and up again as you step out. */
  private stepY = 0;
  private hover = 0;
  private lagX = 0;
  private lagY = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private recoil = new Recoil();
  /** Seconds left of raising the shield against a blow. */
  private braceT = 0;
  private leftNext = false;
  /** Rest position/rotation of the held weapon (launchers are held differently). */
  private vmPose: { pos: [number, number, number]; rot: [number, number, number] } = { pos: [0.32, -0.3, -0.55], rot: [0.15, 0.2, -0.45] };
  private vmWeapon?: THREE.Object3D;
  /** Whatever is held in the off hand: a second weapon (Coglins), a shield or an orb. */
  private vmOff?: THREE.Group;
  private vmOffKind: "weapon" | "shield" | "fist" | "none" = "none";
  private vmOffPose: { pos: [number, number, number]; rot: [number, number, number] } = { pos: [-0.32, -0.3, -0.55], rot: [0.15, -0.2, 0.45] };
  private vmHand: THREE.Mesh;
  /** Light cast by a glowing (branded / enchanted) weapon. */
  private vmLight = new THREE.PointLight(0xffffff, 0, 3.5, 1.5);
  private vmAura: { brand: string; plus: number; design?: Design } = { brand: "", plus: 0 };
  private vmLive: THREE.Object3D[] = [];
  /** A bow or a sling, which move by themselves. */
  private vmBow?: BowRig | SlingRig;
  private vmKey = "";
  /** Sleep, paralysis and rage, as they show in the view; and the pass that shows them. */
  private grade = new Grade();
  private gradeLv: GradeLevels = { sleep: 0, held: 0, rage: 0, orb: 0 };
  private swingT = 1;
  /** Seconds to the next puff of particles drawn into the hand during a cast. */
  private chargeT = 0;
  private snare: SnareView;
  /** You, seen from outside. */
  readonly outside = new Outside(this.scene);
  private swingKind: "melee" | "shoot" | "cast" | "throw" = "melee";
  private castColour = 0xff80ff;
  private bob = 0;
  time = 0;

  /** Drawn into a canvas of this size that nobody sees, to be made into a video (ui/mp4.ts): nothing is put on the page. */
  readonly fixed?: [number, number];
  private gone = false;
  private onResize = () => this.resize();

  constructor(private canvas: HTMLCanvasElement, private game: Game, opts: { size?: [number, number] } = {}) {
    this.fixed = opts.size;
    SEEN.by = (pc) => !hiddenFrom(this.game, pc);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.scene.background = new THREE.Color(0x020203);
    this.scene.fog = new THREE.Fog(0x020203, INDOORS.near, INDOORS.far);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.ambient);
    this.scene.add(this.skyLight, this.sun, this.sun.target);
    this.torch = new THREE.PointLight(0xffd0a0, 5.5, 30, 1.0);
    this.scene.add(this.torch);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 6, 1.5);
      this.projLights.push(l);
      this.scene.add(l);
    }
    // First-person viewmodel
    this.camera.add(this.viewmodel);
    this.viewmodel.add(this.armR.trail, this.armL.trail);
    this.scene.add(this.camera);
    this.vmHand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff80ff, transparent: true, opacity: 0, depthWrite: false }));
    this.vmHand.position.set(-0.32, -0.28, -0.6);
    this.camera.add(this.vmHand);
    this.vmLight.position.set(0.3, -0.15, -0.7);
    this.camera.add(this.vmLight);
    this.vfx = new Vfx(this.scene, canvas);
    this.finale = new FinaleView(this.scene, this.vfx, (x, y) => this.ground(x, y));
    this.finale.quiet = !!this.fixed;
    this.snare = new SnareView(canvas);
    this.vfx.camera = this.camera;
    this.hookBlows();
    onOptions(() => {
      if (this.gone) return;
      this.camera.fov = OPTIONS.fov;
      this.renderer.setPixelRatio(this.pixelRatio());
      this.resize();
    });
    window.addEventListener("resize", this.onResize);
    this.attach(game);
  }

  attach(game: Game): void {
    this.game = game;
    game.hooks.levelChanged = () => this.rebuildLevel();
    game.hooks.featChanged = () => this.levelView?.refreshCells();
    game.hooks.swing = (kind, colour) => {
      this.swingT = 0;
      this.swingKind = kind;
      this.outside.act(kind, kind === "cast" ? 0.5 : this.game.player.attackCooldown);
      if (colour !== undefined) this.castColour = colour;
      if (kind === "cast") this.vfx.castCharge(this.castColour);
      if (kind === "melee") this.startBlow();
      else {
        this.armR.t = this.armL.t = 1;
        if (kind === "shoot") this.vmBow?.shoot(weaponDelaySeconds(this.game.player));
        else if (kind === "throw") this.vmBow?.toss();
        if (kind === "shoot") this.recoil.kick(0.35, 0, 0.15, 0, 0, 0.8);
        else if (kind === "throw") this.recoil.kick(-0.35, 0.3, 0.3, 0, 0, -0.6);
        else this.recoil.kick(0.2, 0, 0, 0, 0, 0.6);
      }
    };
    game.hooks.vfx = (e) => {
      if (e.k === "finale") { this.finale.event(e, this.game, this.camera.position.clone()); return; }
      if (e.k === "monDie" && e.lies) this.lies.set(e.m, e.lies);
      if (e.k === "throw" && e.gun) this.fireGun();
      else this.vfx.onEvent(e, (a) => this.heights(a));
      if (e.k === "prop" && e.broken && /barrel|crate|urn|bones|rubble/.test(e.prop.kind)) this.smashed.set(e.id, { x: e.prop.x, y: e.prop.y });
      if (e.k === "explosion") { gust(e.x * TILE, e.y * TILE, Math.min(1.6, 0.5 + e.size * 0.3)); this.critters.startle(e.x, e.y); }
      else if (e.k === "quake" || e.k === "orbTaken") { gust(e.x * TILE, e.y * TILE, 1); this.critters.startle(e.x, e.y, 12); }
      if (e.k === "playerHurt") {
        const p = this.game.player, dx = e.from ? p.px - e.from.px : 0, dz = e.from ? p.py - e.from.py : 0, d = Math.hypot(dx, dz) || 1;
        this.outside.view?.flinch(dx / d, dz / d, e.from ? Math.min(1, 0.3 + e.dmg / Math.max(1, p.maxHp)) : 0);
      } else if (e.k === "block" && e.who.isPlayer) this.outside.view?.block();
    };
    this.scene.add(this.marks.mesh, this.tracks.mesh, this.bodies.group, this.critters.group);
    game.hooks.monsterDied = (m) => {
      const v = this.monsterViews.get(m.uid);
      if (v) {
        const r = OPTIONS.remains === "off" ? undefined : this.lies.get(m), stays = r && v.root.visible && leavesBody(r) && this.vfx.burst.get(m) === undefined;
        v.die(this.vfx.burst.get(m), this.vfx.fate.get(m), stays ? r : undefined);
        if (stays) this.bodies.expect(r);
        this.dyingViews.push(v);
        this.monsterViews.delete(m.uid);
      }
    };
    this.rebuildLevel();
  }

  /** Sharper on fine screens, as the options say; a video is made pixel for pixel. */
  private pixelRatio(): number {
    if (this.fixed) return 1;
    return Math.min(window.devicePixelRatio, document.body.classList.contains("touch") ? 1 : 1.5) * OPTIONS.resolution;
  }

  /** Done with: what it holds on the graphics card is let go. */
  dispose(): void {
    this.gone = true;
    window.removeEventListener("resize", this.onResize);
    this.lootTag?.remove();
    this.renderer.dispose();
  }

  resize(): void {
    if (this.gone) return;
    const [w, h] = this.fixed ?? [window.innerWidth, window.innerHeight];
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** What there is to hear on this level (see audio/places.ts). */
  get surroundings(): Surroundings | undefined {
    return this.levelView?.level === this.game.level ? this.levelView.surroundings : undefined;
  }

  /** The Orb is carried through here; and how long this floor has been known: the torches burn down to a third in an hour. */
  private get restless(): boolean { const g = this.game; return !!g.player.hasOrb && !g.over && !isRoof(g.level); }
  private setMood(): void {
    const g = this.game, age = g.time - (g.level.since ?? g.time);
    UNREST.on = this.restless;
    UNREST.low = 1 - 0.65 * Math.max(0, Math.min(1, (age - 600) / 3000));
  }

  rebuildLevel(): void {
    this.setMood();
    this.bodies.forget();
    if (this.levelView) {
      this.scene.remove(this.levelView.group);
      // Let go of only once the next level has been drawn, so that the shaders they share aren't made again.
      const gone = this.levelView.retire();
      setTimeout(() => gone(true), 1500);
    }
    for (const v of this.monsterViews.values()) { this.scene.remove(v.root); v.dispose(); }
    for (const v of this.dyingViews) { this.scene.remove(v.root); v.dispose(); }
    this.monsterViews.clear();
    this.dyingViews = [];
    this.approaches?.clear();
    for (const o of this.itemViews.values()) { this.scene.remove(o); disposeTree(o); }
    this.itemViews.clear();
    for (const p of this.projViews.values()) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); (p.mesh.material as THREE.Material).dispose(); }
    this.projViews.clear();
    for (const s of this.spellViews.values()) disposeProjectile(s);
    this.spellViews.clear();
    this.vfx.clear();
    this.levelView = new LevelView(this.game.level);
    this.levelView.waypointLit = () => this.game.player.marks.has(waypointMark(this.game.level.key));
    // Rubble from rock is the colour its walls are drawn in; from anything else, the colour of what it was.
    this.vfx.ceilingAt = (x, y) => {
      const T = this.levelView?.terrain, l = this.game.level;
      return T && l.inBounds(x, y) && !isSolid(l.get(x, y)) && T.roofed(x, y) ? T.ceiling(x, y) : undefined;
    };
    this.vfx.wallColour = (f) => (f === F.ROCK || f === F.TREE || f === F.CLEAR_ROCK || f === this.game.level.wallFeat ? this.levelView!.rockShade : featProps(f).colour);
    this.scene.add(this.levelView.group);
    const { sky, fog: indoorFog } = this.levelView.terrain.theme;
    const dim = sky ? 1 : daylight(this.game.level.branch, this.game.level.depth);
    lightmap.bakedDim.value = dim;
    const fogCol = sky?.horizon ?? new THREE.Color(haze(indoorFog)).multiplyScalar(0.25 + 0.75 * dim).getHex();
    const fog = this.scene.fog as THREE.Fog;
    fog.near = sky ? sky.far * 0.3 : INDOORS.near;
    fog.far = sky?.far ?? INDOORS.far * (0.75 + 0.25 * dim);
    this.ambient.intensity = sky ? 1.6 : INDOORS.ambient * dim;
    this.skyLight.color.setHex(sky ? sky.horizon : 0xb0a8b0);
    // And what there is gets colder.
    if (!sky) this.skyLight.color.lerp(new THREE.Color(0x7c8cc8), 1 - dim);
    this.skyLight.groundColor.setHex(sky ? 0x403020 : 0x685c58);
    if (sky) this.skyLight.color.lerp(new THREE.Color(0xffffff), 0.5);
    this.skyLight.intensity = sky ? sky.ambient : INDOORS.above * dim;
    this.sun.intensity = sky?.power ?? 0;
    if (sky) {
      this.sun.color.setHex(sky.sun);
      this.sun.position.copy(sunDirection(sky));
    }
    this.vfx.accent = this.levelView.terrain.theme.accent;
    this.vfx.onProp = (id) => {
      const at = this.smashed.get(id);
      this.smashed.delete(id);
      this.levelView?.breakProp(id);
      if (at && Math.random() < 0.4) this.critters.burst(at.x, at.y, this.vfx.ground(at.x * TILE, at.y * TILE));
    };
    this.vfx.onTrap = (x, y) => this.levelView?.fireTrap(x, y);
    this.vfx.onLever = (x, y) => this.liftWall(x, y);
    for (const v of this.chestViews.values()) { this.scene.remove(v.root); v.dispose(); }
    this.chestViews.clear();
    const T = this.levelView.terrain, level = this.game.level;
    this.vfx.ground = T.standAt;
    const feat = (x: number, z: number) => level.get(Math.floor(x / TILE), Math.floor(z / TILE));
    this.vfx.gore.ground = {
      height: T.standAt,
      solid: (x, z) => isSolid(feat(x, z)),
      // Nothing sticks to a window or to the air around a balcony.
      wall: (x, z) => {
        const cx = Math.floor(x / TILE), cy = Math.floor(z / TILE);
        return isWallLike(level.get(cx, cy)) && !T.air(cx, cy) && !this.levelView?.outlook?.pierced(cx, cy);
      },
      dry: (x, z) => { const f = feat(x, z); return !isSolid(f) && f !== F.DEEP_WATER && f !== F.SHALLOW_WATER && f !== F.LAVA; },
    };
    (this.scene.fog as THREE.Fog).color.setHex(fogCol);
    (this.scene.background as THREE.Color).setHex(fogCol);
    this.air = { near: fog.near, far: fog.far, colour: new THREE.Color(fogCol) };
    this.smoke = 0;
    // Compile every shader now rather than in the middle of a fight.
    this.renderer.compile(this.scene, this.camera);
    // And, once it has settled, those it needs seen through a state of mind (see Grade.warm).
    const lv = this.levelView;
    setTimeout(() => { if (this.levelView === lv) this.grade.warm(this.renderer, this.scene, this.camera); }, 2500);
  }

  /** Shaders being got ready for a rebuilt level, off the main thread where the browser can. */
  private warming?: THREE.Object3D;
  /** A rebuild of the level (a tunnel dug, say) is made: its shaders and pictures are got ready first, and then it is shown. */
  private takeRebuild(): void {
    const lv = this.levelView, made = lv?.ready;
    if (!lv || !made || this.warming === made) return;
    this.warming = made;
    const show = () => {
      if (this.warming !== made) return;
      this.warming = undefined;
      if (this.levelView !== lv || lv.ready !== made) return;
      lv.patchFloor(this.renderer);
      made.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mm of Array.isArray(m) ? m : m ? [m] : []) for (const v of Object.values(mm)) if (v instanceof THREE.Texture) this.renderer.initTexture(v);
      });
      lv.adopt();
    };
    // Its own lights take the place of those there now: counted as well, the shaders made would be for twice as many.
    const lights: THREE.Light[] = [];
    made.traverse((o) => { if ((o as THREE.Light).isLight && o.visible) { lights.push(o as THREE.Light); o.visible = false; } });
    const ready = this.renderer.compileAsync(made, this.camera, this.scene);
    for (const l of lights) l.visible = true;
    ready.then(show, show);
  }

  /** Floor height at tile coordinates. */
  private ground(x: number, y: number): number {
    return this.levelView?.terrain.stand(x, y) ?? 0;
  }

  /** The same for creatures and things, which can be on a staircase. */
  private rest(x: number, y: number, thing = false): number {
    return this.levelView?.terrain.rest(x, y, thing) ?? 0;
  }

  /** Where an actor's top and middle are above the floor, as drawn. */
  private heights(a: Actor): { top: number; mid: number } {
    if (a.isPlayer) return { top: EYE_HEIGHT, mid: EYE_HEIGHT * 0.6 };
    const v = this.monsterViews.get(a.uid) ?? this.dyingViews.find((d) => d.m === a);
    const h = 1.6 * (a as Monster).sizeScale();
    return v?.heights ?? { top: h, mid: h * 0.6 };
  }

  /**
   * The rules of sight go by whole tiles and end at a fixed distance. A monster isn't gone from view because of that: it is as
   * long as any part of it peeks out from behind a wall, until the haze swallows it.
   */
  private inView(m: Monster): boolean {
    const g = this.game, p = g.player, dx = m.px - p.px, dy = m.py - p.py, d = Math.hypot(dx, dy);
    if (d > 10 + Math.min(0, mutVision(p)) || d < 0.01 || (m.status.has("invisible") && !p.seeInvisible())) return false;
    const r = 0.3 + 0.25 * m.sizeScale();
    return [0, r, -r].some((o) => g.level.clearView(p.px, p.py, m.px - (dy / d) * o, m.py + (dx / d) * o));
  }

  /** The shadow below a creature: none on lava, and little on water. */
  private shade(v: MonsterView, base: number): void {
    const s = v.shadow, T = this.levelView?.terrain;
    if (!s || !T) return;
    if (!s.mesh.parent) this.scene.add(s.mesh);
    const l = this.game.level, cx = tileX(v.m), cy = tileY(v.m), f = l.get(cx, cy), step = f === F.STAIRS_UP || f === F.EXIT_DUNGEON || f === F.STAIRS_DOWN;
    // On a staircase it lies on the steps.
    v.castShadow(base, step ? (x, z) => Math.floor(x / TILE) === cx && Math.floor(z / TILE) === cy ? this.rest(x / TILE, z / TILE) : T.standAt(x, z) : T.standAt, f === F.LAVA ? 0 : f === F.DEEP_WATER ? 0.25 : f === F.SHALLOW_WATER ? 0.5 : 1);
  }

  /** Fliers on their way in from the sky to a balcony. */
  private approaches?: Approaches;

  private syncMonsters(dt: number): void {
    const g = this.game;
    const alive = new Set<number>();
    for (const m of g.level.monsters) {
      alive.add(m.uid);
      let v = this.monsterViews.get(m.uid);
      if (!v || v.m !== m || v.weapon !== m.inv.weapon || (m.avatarOf && v.outfit !== outfit(m))) {
        const turned = v?.m === m ? v.parts.root.rotation.y : undefined;
        if (v) { this.scene.remove(v.root); v.dispose(); }
        v = new MonsterView(m);
        if (turned !== undefined) v.parts.root.rotation.y = turned;
        else this.approaches?.handOver(g.level, m, v, g.time);
        v.free = (x, z) => !isSolid(g.level.get(Math.floor(x / TILE), Math.floor(z / TILE)));
        this.monsterViews.set(m.uid, v);
        this.scene.add(v.root);
      }
      if (m.team === "player") v.foe = hostileTo(g.player, m);
      const known = g.seen.has(m.uid) || (m.team === "player" && g.canSee(m)), vis = known || this.inView(m);
      v.update(dt, this.time, this.camera.position, vis, facing(g, m), known);
      const base = this.rest(m.px, m.py);
      v.root.position.y = base + v.rise;
      this.shade(v, base);
      if (vis && m.status.size && !g.paused) this.vfx.statusAura(m, v.heights.top, dt);
      updateVines(v.root, (m.status.get("entangled") ?? 0) > 0, v.heights.top, m.sizeScale(), v.rise, dt);
    }
    for (const [uid, v] of this.monsterViews) {
      if (!alive.has(uid)) { this.scene.remove(v.root); v.dispose(); this.monsterViews.delete(uid); }
    }
    for (const v of this.dyingViews) {
      v.update(dt, this.time, this.camera.position, true);
      const base = this.rest(v.m.px, v.m.py);
      v.root.position.y = base + v.rise;
      this.shade(v, base);
    }
    this.dyingViews = this.dyingViews.filter((v) => {
      if (v.dying > v.deathTime) {
        const r = this.lies.get(v.m);
        if (r) this.bodies.settle(r, v, this.rest(v.m.px, v.m.py));
        this.scene.remove(v.root);
        v.dispose();
        return false;
      }
      return true;
    });
  }

  private syncChests(dt: number): void {
    const l = this.game.level;
    for (const c of l.chests ?? []) {
      let v = this.chestViews.get(c);
      if (!v) {
        v = new ChestView(c, (x, z) => this.levelView!.terrain.groundAt(x, z));
        this.chestViews.set(c, v);
        this.scene.add(v.root);
      }
      v.root.visible = l.explored[l.idx(c.x, c.y)] === 1;
      if (v.root.visible) v.update(dt, this.time, this.vfx);
    }
  }

  private syncLaunchers(dt: number): void {
    const g = this.game;
    for (const o of g.ongoing) {
      if (o.id !== "spike_launcher" || o.done || o.level !== g.level.key) continue;
      let v = this.launcherViews.get(o);
      if (!v) {
        v = new LauncherView(o, (x, z) => this.levelView!.terrain.groundAt(x, z), this.vfx);
        this.launcherViews.set(o, v);
        this.scene.add(v.root);
      }
      v.update(dt, this.time, this.vfx);
    }
    for (const [o, v] of this.launcherViews) if (!g.ongoing.includes(o) || o.level !== g.level.key) {
      if (o.level === g.level.key) v.gone(this.vfx);
      this.scene.remove(v.root);
      v.dispose();
      this.launcherViews.delete(o);
    }
  }

  private syncItems(dt: number): void {
    const l = this.game.level;
    const alive = new Set<number>();
    for (const fi of l.items) {
      alive.add(fi.item.uid);
      let o = this.itemViews.get(fi.item.uid);
      if (!o) {
        o = itemMesh(fi.item);
        o.rotation.y = hashStr(String(fi.item.uid)) * Math.PI * 2;
        this.itemViews.set(fi.item.uid, o);
        this.scene.add(o);
      }
      o.position.set((fi.x + 0.5 + fi.ox) * TILE, this.rest(fi.x + 0.5 + fi.ox, fi.y + 0.5 + fi.oy, true), (fi.y + 0.5 + fi.oy) * TILE);
      o.visible = l.explored[l.idx(fi.x, fi.y)] === 1;
      // On top of whoever lies there.
      if (o.visible) o.position.y += this.bodies.over(o.position.x, o.position.z);
      if (fi.toss) {
        // Flying out of a chest or a broken prop.
        const k = (this.game.time - fi.toss.at) / 0.55;
        if (k >= 1) {
          fi.toss = undefined;
          this.vfx.spray(this.vfx.flat(o.position).setY(0.08), { cols: [0x8a8070, 0x6a6258], n: 5, speed: [0.3, 0.8], life: [0.3, 0.6], size: [0.08, 0.15], grow: 2, flat: true, norm: true, alpha: 0.35, drag: 3 });
        } else {
          const x = fi.toss.x * TILE, z = fi.toss.y * TILE, h = 0.35 + this.ground(fi.toss.x, fi.toss.y);
          o.visible &&= k >= 0;
          o.position.lerpVectors(new THREE.Vector3(x, h, z), o.position, Math.max(0, k));
          o.position.y += Math.sin(Math.PI * Math.max(0, k)) * 0.9;
        }
      }
      const it = fi.item;
      if (o.visible && (it.cls === "weapon" || it.cls === "armour" || it.cls === "jewellery") && (it.art || (it.brand && it.brand !== "SPWPN_NORMAL") || it.plus > 0)
        && o.position.distanceToSquared(this.camera.position) < 100) {
        const legend = designOf(it);
        if (legend) this.vfx.floorAura(legend, this.vfx.flat(o.position), dt);
        this.vfx.glint(this.vfx.flat(o.position), it.art ? 0xffd040 : it.brand ? BRAND_COLOUR[it.brand] ?? 0xc080ff : 0x90b0ff, dt, it.art ? 4 : 2 + Math.max(0, it.plus) * 0.4);
      }
      o.children.forEach((c) => {
        if (c.userData.spin) { c.rotation.y = this.time * 1.5; c.position.y = 0.5 + Math.sin(this.time * 2) * 0.08; }
        // The Orb of Zot: afloat, turning slowly, its glow and light breathing.
        if (c.userData.hover) {
          c.position.y = 0.05 + Math.sin(this.time * 1.3) * 0.06;
          c.rotation.y = this.time * 0.35;
          const pulse = 0.8 + 0.2 * Math.sin(this.time * 2.1);
          c.children.forEach((s) => { if (s.userData.orbGlow) ((s as THREE.Sprite).material.opacity = s.userData.orbGlow * pulse); });
        }
        if (c.userData.orbLight) (c as THREE.PointLight).intensity = 3 + Math.sin(this.time * 2.1) * 0.8;
      });
    }
    for (const [uid, o] of this.itemViews) {
      if (!alive.has(uid)) { this.scene.remove(o); disposeTree(o); this.itemViews.delete(uid); }
    }
    this.lootLabel();
  }

  /** Whether nothing that hides what is behind it stands between the eye and a point in cell (tx, ty). */
  private clearTo(eye: THREE.Vector3, at: THREE.Vector3, tx: number, ty: number): boolean {
    const l = this.game.level, dx = at.x - eye.x, dz = at.z - eye.z, n = Math.ceil(Math.hypot(dx, dz) / (TILE * 0.05));
    for (let i = 1; i < n; i++) {
      const cx = Math.floor((eye.x + (dx * i) / n) / TILE), cy = Math.floor((eye.z + (dz * i) / n) / TILE);
      if ((cx !== tx || cy !== ty) && l.opaque(cx, cy)) return false;
    }
    return true;
  }

  private lootTag?: HTMLDivElement;
  /** The thing on the floor whose name shows, if any: E fetches it. */
  lookedLoot?: number;
  /** What the thing on the floor you look at, close by, is: a small word above it. */
  private lootLabel(): void {
    const g = this.game, l = g.level, cam = this.camera.position, ahead = new THREE.Vector3();
    this.camera.getWorldDirection(ahead);
    let best: { fi: (typeof l.items)[number]; o: THREE.Object3D } | undefined, most = 0.93;
    if (!g.over && !this.outside.shows) for (const fi of l.items) {
      const o = this.itemViews.get(fi.item.uid);
      // Not through walls, nor round corners: the straight line from the eye to it has to be clear.
      if (!o?.visible || fi.toss || !this.clearTo(cam, o.position, fi.x, fi.y)) continue;
      const to = o.position.clone().setY(o.position.y + 0.15).sub(cam), d = to.length();
      if (Math.hypot(to.x, to.z) > 2.6 * TILE || d < 0.01) continue;
      const k = to.dot(ahead) / d;
      if (k > most) { most = k; best = { fi, o }; }
    }
    this.lookedLoot = best?.fi.item.uid;
    if (!best || this.fixed) { if (this.lootTag) this.lootTag.style.display = "none"; return; }
    if (!this.lootTag) {
      this.lootTag = document.createElement("div");
      this.lootTag.id = "loottag";
      document.body.appendChild(this.lootTag);
    }
    const { fi, o } = best, here = l.itemsAt(fi.x, fi.y).length;
    const text = itemName(fi.item, { article: false }) + (here > 1 ? ` (+${here - 1} more)` : "");
    if (this.lootTag.textContent !== text) this.lootTag.textContent = text;
    const at = o.position.clone().setY(o.position.y + 0.45).project(this.camera), c = this.renderer.domElement;
    if (at.z > 1) { this.lootTag.style.display = "none"; return; }
    this.lootTag.style.display = "block";
    this.lootTag.style.left = `${((at.x + 1) / 2) * c.clientWidth}px`;
    this.lootTag.style.top = `${((1 - at.y) / 2) * c.clientHeight}px`;
  }

  private syncProjectiles(dt: number): void {
    const g = this.game;
    const alive = new Set<number>();
    const sorted = [...g.projectiles].sort((a, b) =>
      Math.hypot(a.x - g.player.px, a.y - g.player.py) - Math.hypot(b.x - g.player.px, b.y - g.player.py));
    this.projLights.forEach((l) => { l.intensity = 0; l.decay = 1.5; });
    const y = EYE_HEIGHT * 0.8;
    sorted.forEach((p, i) => {
      alive.add(p.id);
      // `pos` is relative to the ground, as the effects expect.
      const pos = new THREE.Vector3(p.x * TILE, y, p.y * TILE), lift = this.ground(p.x, p.y);
      if (!p.launcher && !p.item) {
        let s = this.spellViews.get(p.id);
        if (!s) {
          s = buildProjectile(p, lookOf(p), this.vfx.glowTexture, pos);
          this.spellViews.set(p.id, s);
          this.scene.add(s.root);
        }
        const L = s.look, solid = L.body === "stone" || L.body === "shards" || L.body === "iron" || (L.body === "arrow" && (L.el === "earth" || L.el === "magic"));
        // The element's own trail, under what this one leaves.
        if (!solid && L.body !== "lightning") this.vfx.trail(p, s.last, pos, dt);
        animateProjectile(s, p, pos, lift, dt, this.time, this.vfx);
        if (i < this.projLights.length && !solid) {
          const l = this.projLights[i];
          l.color.setHex(L.colour);
          l.intensity = (3 + L.tier * 6) * (L.body === "lightning" ? 0.6 + Math.random() * 0.8 : 1);
          l.position.copy(s.root.position);
        }
        return;
      }
      let v = this.projViews.get(p.id);
      if (!v) {
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(p.size, 8, 6), new THREE.MeshStandardMaterial({ color: p.colour, roughness: 0.5, metalness: 0.4 }));
        mesh.scale.set(0.6, 0.6, p.name === "bullet" ? 1 : 3.5);
        v = { mesh, last: pos.clone() };
        this.projViews.set(p.id, v);
        this.scene.add(mesh);
      }
      v.mesh.position.copy(pos);
      v.mesh.position.y += lift;
      v.mesh.rotation.y = Math.atan2(p.dx, p.dy);
      this.vfx.trail(p, v.last, pos, dt);
      v.last.copy(pos);
    });
    for (const [id, v] of this.projViews) {
      if (!alive.has(id)) {
        this.scene.remove(v.mesh);
        v.mesh.geometry.dispose();
        (v.mesh.material as THREE.Material).dispose();
        this.projViews.delete(id);
      }
    }
    for (const [id, s] of this.spellViews) {
      if (!alive.has(id)) {
        endProjectile(s, this.vfx);
        disposeProjectile(s);
        this.spellViews.delete(id);
      }
    }
  }

  /** Holy weapons on the floor and in other hands shine too, with the lights that no projectile needs. */
  private syncHolyLights(): void {
    const g = this.game, l = g.level, free = this.projLights.filter((x) => !x.intensity);
    if (!free.length) return;
    const at: { x: number; y: number; h: number; d: number }[] = [];
    const add = (x: number, y: number, h: number) => { const d = Math.hypot(x - g.player.px, y - g.player.py); if (d < 12) at.push({ x, y, h, d }); };
    for (const m of l.monsters) if (g.seen.has(m.uid) && radiant(m.inv.weapon)) add(m.px, m.py, 1.5);
    for (const f of l.items) if (radiant(f.item) && l.explored[l.idx(f.x, f.y)]) add(f.x + 0.5 + f.ox, f.y + 0.5 + f.oy, 0.6);
    at.sort((a, b) => a.d - b.d).slice(0, free.length).forEach((s, i) => {
      free[i].color.setHex(0xffffff);
      free[i].intensity = 1.6;
      free[i].decay = 0.8;
      free[i].position.set(s.x * TILE, s.h + this.ground(s.x, s.y), s.y * TILE);
    });
  }

  /** Inside a cloud of fog the view closes in. */
  private closeIn(dt: number): void {
    const l = this.game.level, p = this.game.player, inside = l.clouds.get(l.idx(tileX(p), tileY(p)))?.type === "fog" ? 1 : 0;
    if (inside === this.smoke) return;
    this.smoke = Math.abs(inside - this.smoke) < 0.01 ? inside : this.smoke + (inside - this.smoke) * Math.min(1, dt * 3.5);
    const fog = this.scene.fog as THREE.Fog, a = this.air, k = this.smoke;
    fog.near = a.near + (0.4 - a.near) * k;
    fog.far = a.far + (5.2 - a.far) * k;
    this.levelView?.dim(k > 0.5);
    fog.color.copy(a.colour).lerp(SMOKE, k);
    (this.scene.background as THREE.Color).copy(fog.color);
  }

  /** Particles for spell clouds and floor markers near the camera. */
  private syncClouds(dt: number): void {
    const l = this.game.level;
    this.closeIn(dt);
    if (!dt || (!l.clouds.size && !l.markers.size)) return;
    const cx = this.camera.position.x / TILE, cz = this.camera.position.z / TILE;
    const near = (i: number) => {
      const x = i % l.w, y = Math.floor(i / l.w);
      return l.explored[i] && Math.abs(x + 0.5 - cx) < 12 && Math.abs(y + 0.5 - cz) < 12 ? [x, y] : null;
    };
    for (const [i, c] of l.clouds) { const xy = near(i); if (xy) this.vfx.cloud(c.type, (xy[0] + 0.5) * TILE, (xy[1] + 0.5) * TILE, dt); }
    for (const [i, m] of l.markers) { const xy = near(i); if (xy) this.vfx.marker(m.kind, (xy[0] + 0.5) * TILE, (xy[1] + 0.5) * TILE, dt); }
  }

  /** Hand each new game effect to the VFX system once. */
  private syncEffects(): void {
    for (const e of this.game.effects) {
      if (this.seenEffects.has(e)) continue;
      this.seenEffects.add(e);
      const p = this.game.player, theirs = e.by !== undefined && e.by !== p.uid && Math.hypot(e.x - p.px, e.y - p.py) > 0.35;
      this.vfx.as(theirs ? { x: e.x, y: e.y } : undefined, () => this.vfx.play(e));
    }
  }

  private buildViewmodel(): void {
    const p = this.game.player;
    const w = p.equip.weapon;
    const off = p.equip.offhand;
    const itemKey = (i?: Item) => i ? `${i.cls}:${i.sub}:${i.brand ?? ""}:${i.plus}:${i.art ? i.uid + i.art.name : ""}` : "none";
    // A form you have taken shows in your hands.
    const form = [...p.status.keys()].find((k) => k.startsWith("form_"))?.slice(5), tint = form ? DATA.forms[form]?.unarmed_colour : undefined;
    const key = `${itemKey(w)}|${itemKey(off)}|${tint ?? ""}`;
    if (key === this.vmKey) return;
    this.vmKey = key;
    if (this.vmWeapon) { this.viewmodel.remove(this.vmWeapon); disposeTree(this.vmWeapon); }
    if (this.vmOff) { this.viewmodel.remove(this.vmOff); disposeTree(this.vmOff); this.vmOff = undefined; }
    const main = weaponModel(w, !off && !mutLevel(p, "MUT_MISSING_HAND"));
    this.vmGlow = { mats: [main.metal], meshes: main.glowMeshes, colour: main.glowCol, base: main.glowBase };
    this.vmAura = { brand: main.brand, plus: main.plus, design: main.design };
    this.vmLive = main.live;
    this.vmBow = main.bow;
    this.vmPose = main.pose;
    this.armR.blade = main.blade;
    this.armR.t = this.armL.t = 1;
    this.vmStrokes = strokesFor(w, main.thrust);
    this.vmWeapon = main.g;
    this.viewmodel.add(main.g);
    this.vmOffKind = "none";
    if (off?.cls === "weapon" || off?.cls === "staff") {
      // A mirror image of the main-hand model, held in the left hand.
      const o = weaponModel(off);
      if (o.glowCol) { o.metal.emissive = new THREE.Color(o.glowCol); o.metal.emissiveIntensity = o.glowBase; }
      const holder = new THREE.Group();
      holder.add(o.g);
      holder.scale.x = -1;
      this.vmOff = holder;
      this.vmOffKind = "weapon";
      this.armL.blade = o.blade;
      this.vmOffStrokes = strokesFor(off, o.thrust);
      this.vmOffPose = { pos: [-o.pose.pos[0], o.pose.pos[1], o.pose.pos[2]], rot: [o.pose.rot[0], -o.pose.rot[1], -o.pose.rot[2]] };
      // weaponModel positions its group for the right hand; the holder carries the pose instead.
      o.g.position.set(0, 0, 0);
      o.g.rotation.set(0, 0, 0);
      this.viewmodel.add(holder);
    } else if (off?.cls === "armour") {
      this.vmOff = this.offhandArmourModel(off);
      this.vmOffKind = "shield";
      this.viewmodel.add(this.vmOff);
    } else if (!w) {
      // Bare hands: both fists are up.
      const o = weaponModel(undefined);
      const left = new THREE.Group();
      left.add(o.g);
      // The model is a right hand.
      left.scale.x = -1;
      this.vmOff = left;
      o.g.position.set(0, 0, 0);
      this.vmOffKind = "fist";
      this.vmOffStrokes = "fist";
      this.armL.blade = o.blade;
      this.vmOffPose = { pos: [-main.pose.pos[0], main.pose.pos[1], main.pose.pos[2]], rot: [main.pose.rot[0], -main.pose.rot[1], -main.pose.rot[2]] };
      this.viewmodel.add(this.vmOff);
      if (tint) {
        const c = new THREE.Color(colourOf(tint));
        for (const g of [main.g, left]) g.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const tinted = (mt: THREE.Material) => { const n = mt.clone() as THREE.MeshStandardMaterial; n.color?.lerp(c, 0.65); if (n.emissive) { n.emissive = c.clone(); n.emissiveIntensity = 0.12; } return n; };
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tinted) : tinted(mesh.material);
        });
      }
    }
  }

  /** A melee attack begins: pick the stroke, and lean the camera into it. */
  private startBlow(): void {
    this.buildViewmodel();
    // The whole move takes as long as the attack's delay: once the weapon is back at rest, it can be swung again.
    // Punches don't: they snap out and back however long it is until the next one.
    const punch = this.vmStrokes === "fist", wait = Math.max(0.2, this.game.player.attackCooldown), secs = punch ? Math.min(wait, PUNCH_SECONDS) : wait;
    const weight = this.vmWeight = punch ? 0 : Math.max(0, Math.min(1, (secs - 0.5) / 0.9)), colour = this.vmGlow.colour || 0xc8d8f0;
    const fists = this.vmOffKind === "fist", left = fists && this.leftNext, arm = left ? this.armL : this.armR;
    this.leftNext = !this.leftNext;
    const heavy = this.vmStrokes === "heavy" || this.vmStrokes === "cleave" || this.vmStrokes === "pole";
    const delay = arm.swing(left ? this.vmOffStrokes : this.vmStrokes, left ? this.vmOff : this.vmWeapon, secs, weight, colour, this.vmAura.design ? 1.5 : fists ? 0.35 : heavy ? 0.8 : 0.9);
    const m = arm.move;
    // An off-hand weapon follows a beat later.
    if (this.vmOffKind === "weapon") this.vfx.after(delay * 1.1, () => this.armL.swing(this.vmOffStrokes, this.vmOff, Math.max(0.2, secs - delay * 1.1), weight, 0xc8d8f0, 0.8));
    this.vfx.blow = { dir: m.clone().applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())), delay, colour: this.vmGlow.colour || 0xe8f0ff, round: arm.round, design: this.vmAura.design };
    const k = (heavy ? 1.2 : fists ? 0.7 : 0.95) + weight * 0.35;
    this.recoil.kick(-m.y * 0.15 * k, m.x * 0.18 * k, m.x * 0.15 * k, 0, 0, 0.25 * k);
    this.vfx.after(delay * 0.6, () => this.recoil.kick(m.y * 0.5 * k, -m.x * 0.55 * k, -m.x * 0.6 * k, 0, 0, -1.1 * k));
  }

  /** How the camera, the weapon and the monsters answer to blows. */
  private hookBlows(): void {
    const vfx = this.vfx, jolt = () => Math.random() - 0.5;
    vfx.onBlow = (what, s) => {
      const arm = this.armL.busy && this.armL.t < this.armR.t ? this.armL : this.armR;
      if (what === "kill") { this.recoil.kick(-0.45 * s, jolt() * 0.4, jolt() * 0.7, 0, 0, 0.5 * s); return; }
      arm.bite((what === "land" ? 0.025 + s * 0.05 : 0.07) * (arm.round ? 0.4 : 1));
      const k = what === "land" ? 0.4 + s * 0.8 : 0.9;
      this.recoil.kick(-0.5 * k, jolt() * 0.5 * k, jolt() * 0.8 * k, 0, 0, 0.9 * k);
    };
    vfx.onHurt = (from, s) => {
      const p = this.game.player;
      if (!from) { this.recoil.kick(-0.4 * s, jolt() * 0.3 * s, jolt() * 0.6 * s); return; }
      const dx = from.px - p.px, dy = from.py - p.py, d = Math.hypot(dx, dy) || 1;
      // The attacker's place relative to where you look: your head is knocked the other way.
      const ahead = (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dy) / d, right = (Math.cos(p.yaw) * dx - Math.sin(p.yaw) * dy) / d;
      this.recoil.kick(ahead * 1.1 * s, (right + jolt() * 0.8) * 0.7 * s, (right + jolt()) * 1.3 * s, -right * 1.5 * s, -0.5 * s, ahead * 1.6 * s);
    };
    vfx.onBlock = () => { this.braceT = 0.35; this.recoil.kick(0.35, jolt() * 0.3, jolt() * 0.5, 0, 0, 1.1); };
    vfx.onBurst = (m, dir, drip, vanish) => {
      const v = this.dyingViews.find((x) => x.m === m) ?? this.monsterViews.get(m.uid);
      if (!v?.root.visible) return;
      if (!vanish) for (const o of v.pieces()) vfx.gore.limb(o, dir, drip);
      v.gone = true;
      v.root.visible = false;
    };
    vfx.onBlocked = (m) => this.monsterViews.get(m.uid)?.block();
    vfx.onDodge = (m, x, z, moved) => this.monsterViews.get(m.uid)?.dodge(x, z, moved);
    vfx.onWound = (m, dir, s) => (this.monsterViews.get(m.uid) ?? this.dyingViews.find((v) => v.m === m))?.flinch(dir.x, dir.z, s);
  }

  /** A shield (round buckler, kite or tower) or an orb in the left hand. */
  private offhandArmourModel(it: Item): THREE.Group {
    const g = new THREE.Group();
    const hand = gauntlet();
    hand.rotation.x = Math.PI / 2;
    hand.scale.x = -1;
    if (it.sub === "ARM_ORB") {
      g.add(hand);
      finely(g, (k) => orb(k, k.joint(k.body, [0, 0.085, -0.02]), 0.075, 0x8060ff));
      this.vmOffPose = { pos: [-0.28, -0.28, -0.55], rot: [0.1, 0, 0] };
      return g;
    }
    // Shields face forward and sit at the left edge of view so they don't block the centre.
    const face = new THREE.Group();
    const glow: [number, number] | undefined = it.art ? [0xc09030, 0.2] : it.plus > 0 ? [0x5078d0, Math.min(0.4, 0.08 + it.plus * 0.04)] : undefined;
    finely(face, (k) => shield(k, k.body, it.sub, it.sub === "ARM_BUCKLER" ? 0.135 : it.sub === "ARM_TOWER_SHIELD" ? 0.18 : 0.14, { glow, colour: shieldColour(it) }));
    // The hand grips the back of the shield.
    hand.position.set(0, 0, 0.04);
    face.add(hand);
    g.add(face);
    this.vmOffPose = it.sub === "ARM_BUCKLER" ? { pos: [-0.33, -0.26, -0.55], rot: [0.05, 0.35, 0.1] }
      : it.sub === "ARM_TOWER_SHIELD" ? { pos: [-0.46, -0.3, -0.6], rot: [0.05, 0.45, 0.05] }
      : { pos: [-0.4, -0.28, -0.58], rot: [0.05, 0.4, 0.08] };
    return g;
  }

  /** Your hand cannon goes off. */
  private fireGun(): void {
    const at = (what: string) => {
      const o = this.vmWeapon?.getObjectByName(what);
      o?.updateWorldMatrix(true, false);
      return o && this.vfx.flat(o.getWorldPosition(new THREE.Vector3()));
    }, muzzle = at("muzzle"), pan = at("pan"), d = this.camera.getWorldDirection(new THREE.Vector3());
    this.recoil.kick(1.3, (Math.random() - 0.5) * 0.4, 0.25, 0, 0, 2.2);
    this.vfx.gunshot(muzzle ?? this.vfx.flat(this.camera.position.clone().addScaledVector(d, 0.8)), d, pan);
  }

  private updateViewmodel(dt: number, moving: boolean): void {
    this.buildViewmodel();
    const g = this.vmWeapon!, vdt = this.game.paused ? 0 : dt;
    this.swingT = Math.min(1, this.swingT + dt * 3.5);
    this.bob += dt * (moving ? 9 : 2);
    const bobA = moving ? 0.012 : 0.004;
    const s = this.swingT < 1 ? Math.sin(this.swingT * Math.PI) : 0;
    const [bx, by, bz] = this.vmPose.pos;
    g.position.set(bx + Math.cos(this.bob * 0.5) * bobA, by + Math.abs(Math.sin(this.bob * 0.5)) * bobA, bz);
    g.rotation.set(...this.vmPose.rot);
    // The nocked arrow / bolt vanishes on release and is reloaded halfway through the recovery.
    const loaded = !(this.swingKind === "shoot" && this.swingT < 0.6);
    for (const c of g.children) if (c.userData.ammo) c.visible = loaded;
    this.armR.update(g, vdt);
    this.vmBow?.update(vdt);
    if (this.armR.busy || this.vmBow) { /* swinging, or drawing */ } else if (this.swingKind === "shoot") {
      g.position.z += s * 0.08;
    } else if (this.swingKind === "throw") {
      g.rotation.x += -s * 1.5;
      g.position.y += s * 0.1;
    }
    this.animateOffhand(s, bobA, vdt);
    // What you hold lags behind the camera's jolts.
    const [kp, ky, kr, , , kb] = this.recoil.x;
    // And it trails behind when you turn, the more so the heavier it is.
    const { yaw, pitch } = this.game.player, inert = 0.35 + this.vmWeight * 0.65;
    const turn = Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw)), ease = Math.exp(-dt * (13 - this.vmWeight * 6));
    this.lagX = Math.max(-0.16, Math.min(0.16, (this.lagX - turn * inert * 0.35) * ease));
    this.lagY = Math.max(-0.12, Math.min(0.12, (this.lagY - (pitch - this.lastPitch) * inert * 0.35) * ease));
    this.lastYaw = yaw;
    this.lastPitch = pitch;
    this.viewmodel.rotation.set(-kp * 0.7 + this.lagY, -ky * 0.7 + this.lagX, -kr * 0.5);
    this.viewmodel.position.z = -kb * 0.4;
    // Forearms come from elbows that are out of sight.
    for (const [o, x] of [[g, 0.36], [this.vmOff, -0.36]] as const) {
      if (!o) continue;
      o.traverse((c) => { if (c.userData.wrist) reach(c, this.viewmodel.localToWorld(new THREE.Vector3(...((c.userData.elbow as [number, number, number] | undefined) ?? [c.userData.left ? -0.36 : x, -0.52, 0.12])))); });
    }
    // Enchantment glow pulse, or the flash from an enchant/brand scroll.
    const wf = this.vfx.weaponFlash;
    const pulse = 0.75 + 0.25 * Math.sin(this.time * 3);
    for (const m of this.vmGlow.mats) {
      if (wf) { m.emissive.setHex(wf.colour); m.emissiveIntensity = 1.8 * Math.min(1, wf.t); }
      else if (this.vmGlow.colour) { m.emissive.setHex(this.vmGlow.colour); m.emissiveIntensity = this.vmGlow.base * pulse; }
    }
    // The light of a holy weapon falls on what is before you more than on the hand.
    const holy = radiant(this.game.player.equip.weapon) || radiant(this.game.player.equip.offhand);
    this.vmLight.position.set(0.3, holy ? 0.35 : -0.15, -0.7);
    // It reaches far without dazzling you with what is close.
    this.vmLight.distance = holy ? 14 : 3.5;
    this.vmLight.decay = holy ? 0.7 : 1.5;
    if (wf) { this.vmLight.color.setHex(wf.colour); this.vmLight.intensity = 3 * Math.min(1, wf.t); }
    else if (holy) { this.vmLight.color.setHex(0xffffff); this.vmLight.intensity = 4 * (0.75 + 0.25 * pulse); }
    else if (this.vmGlow.colour) { this.vmLight.color.setHex(this.vmGlow.colour); this.vmLight.intensity = (0.4 + this.vmGlow.base * 2) * pulse; }
    else this.vmLight.intensity = 0;
    const hm = this.vmHand.material as THREE.MeshBasicMaterial;
    const casting = this.game.casting;
    if (!casting) this.chargeT = 0;
    if (casting) {
      // Magic gathers in the hand until the spell is released.
      const k = 1 - casting.t / casting.dur;
      hm.color.setHex(casting.colour);
      hm.opacity = 0.2 + 0.7 * k;
      this.vmHand.scale.setScalar(0.4 + 0.6 * k);
      if (!this.game.paused) this.chargeT -= dt;
      if (this.chargeT < 0) { this.chargeT = 0.15; this.vfx.castCharge(casting.colour); }
    } else if (this.swingKind === "cast" && this.swingT < 1) {
      hm.color.setHex(this.castColour);
      hm.opacity = 0.9 * (1 - this.swingT);
      this.vmHand.scale.setScalar(1 + this.swingT * 2);
    } else hm.opacity = 0;
  }

  /** The off hand bobs with you; a weapon or fist in it strikes, and a shield is raised against blows. */
  private animateOffhand(s: number, bobA: number, dt: number): void {
    const o = this.vmOff;
    if (!o) return;
    const [bx, by, bz] = this.vmOffPose.pos;
    o.position.set(bx - Math.cos(this.bob * 0.5) * bobA, by + Math.abs(Math.sin(this.bob * 0.5)) * bobA, bz);
    o.rotation.set(...this.vmOffPose.rot);
    if (this.vmOffKind !== "shield") { this.armL.update(o, dt); return; }
    if (this.swingKind === "melee") { o.position.x += s * 0.04; o.position.z -= s * 0.04; }
    this.braceT = Math.max(0, this.braceT - dt);
    if (this.braceT > 0) {
      const k = this.braceT / 0.35, up = Math.min(1, k * 1.8), jar = Math.sin(k * 40) * k * 0.012;
      o.position.x += up * 0.14 + jar;
      o.position.y += up * 0.09;
      o.position.z += up * 0.05;
      o.rotation.y -= up * 0.3;
      o.rotation.z += jar * 3;
    }
  }

  /** Stretches of wall that a lever has lifted, on their way up into the ceiling. */
  private slabs: { mesh: THREE.Mesh; base: number; t: number; x: number; y: number }[] = [];
  private liftWall(x: number, y: number): void {
    const base = this.ground(x + 0.5, y + 0.5);
    const l = this.game.level, cell = l.idx(x, y), wall = [...(l.levers?.values() ?? [])].find((v) => v.door === cell)?.wall ?? l.wallFeat;
    const look = this.levelView?.wallLook(wall) ?? stuff("stone", 0x6a6660, { flatShading: true }, 1.2);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.999, WALL_HEIGHT, TILE * 0.999), look);
    mesh.position.set((x + 0.5) * TILE, base + WALL_HEIGHT / 2, (y + 0.5) * TILE);
    this.scene.add(mesh);
    this.slabs.push({ mesh, base, t: 0, x, y });
  }
  private raiseSlabs(dt: number): void {
    for (const s of [...this.slabs]) {
      s.t += dt;
      // A jolt, then a slow grinding climb, shaking a little, with dust falling from where it meets the floor.
      const k = Math.max(0, s.t - 0.25) / 2.4, up = Math.min(1, k) * WALL_HEIGHT;
      s.mesh.position.y = s.base + WALL_HEIGHT / 2 + up;
      s.mesh.position.x = (s.x + 0.5) * TILE + (k < 1 ? Math.sin(s.t * 47) * 0.012 : 0);
      if (k < 1 && Math.random() < dt * 14) this.vfx.spray(new THREE.Vector3((s.x + 0.5) * TILE, s.base + up + 0.05, (s.y + 0.5) * TILE), { cols: [0x8a7f70, 0x6a6258], n: 3, speed: [0.2, 0.6], life: [0.6, 1.2], size: [0.15, 0.3], grow: 2, norm: true, alpha: 0.4, spread: 0.6 });
      if (k >= 1) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        this.slabs.splice(this.slabs.indexOf(s), 1);
      }
    }
  }

  render(dt: number, moving: boolean): void {
    const g = this.game;
    this.time += dt;
    this.raiseSlabs(dt);
    const p = g.player;
    const lvl = g.level;
    if (this.levelView && this.levelView.level !== lvl) this.rebuildLevel();
    if (lvl.dirtyCells.size) this.levelView?.refreshCells();
    // In flight you hang a little above the ground, rising and sinking slowly, and take no steps.
    const flies = g.playerFlies() && g.over !== "dead";
    if (flies) moving = false;
    if (!g.paused) {
      this.aloft += ((flies ? 1 : 0) - this.aloft) * (1 - Math.exp(-dt * 3));
      this.hover += dt;
    }
    const sway = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.sin(this.hover * 1.9) * 0.05 + Math.sin(this.hover * 1.13) * 0.02;
    const bobY = this.aloft * (FLY_LIFT + sway) + (moving ? Math.abs(Math.sin(this.bob * 0.5)) * 0.04 : 0);
    const T = this.levelView?.terrain, inWell = !!T && lvl.get(Math.floor(p.px), Math.floor(p.py)) === F.STAIRS_DOWN;
    const wantStep = inWell ? T.rest(p.px, p.py, true) - T.stand(p.px, p.py) : 0;
    // Step by step, but smoothly; a new level or a fall puts you straight where you are.
    this.stepY = Math.abs(wantStep - this.stepY) > 1 ? wantStep : this.stepY + (wantStep - this.stepY) * (1 - Math.exp(-dt * 10));
    const floor = this.ground(p.px, p.py) + this.stepY;
    this.camera.position.set(p.px * TILE, floor + EYE_HEIGHT + bobY + (g.over === "dead" ? -1.1 : 0), p.py * TILE);
    this.camera.rotation.set(p.pitch, p.yaw, g.over === "dead" ? 0.5 : 0);
    const flicker = 1 + Math.sin(this.time * 13) * 0.03 + Math.sin(this.time * 7.3) * 0.04;
    this.torch.position.set(this.camera.position.x, floor + WALL_HEIGHT * 0.75, this.camera.position.z);
    this.torch.intensity = 5.5 * flicker;
    if (!g.paused) this.recoil.update(dt);
    if (g.over !== "dead") this.recoil.apply(this.camera);
    this.finale.frame(dt, g, this.camera);
    if (this.vfx.shake > 0) {
      const s = this.vfx.shake;
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s));
    }
    this.camera.updateMatrixWorld(true);
    // VFX freeze while the game is paused (menus), so effects play when you return.
    const vdt = g.paused ? 0 : dt;
    this.vfx.playerX = p.px;
    this.vfx.playerY = p.py;
    this.vfx.hand.copy(this.vfx.flat(this.vmHand.getWorldPosition(new THREE.Vector3())));
    if (this.levelView) { this.levelView.weather = weatherNow(g); this.levelView.onThunder = this.onThunder; }
    this.levelView?.update(dt, this.time, this.camera.position, this.renderer.domElement.height / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.takeRebuild();
    (this.approaches ??= new Approaches(this.scene)).update(vdt, g.time, g.level, this.levelView?.terrain, this.camera.position);
    this.syncMonsters(dt);
    this.syncItems(vdt);
    this.syncChests(vdt);
    this.syncLaunchers(vdt);
    this.syncProjectiles(vdt);
    this.syncHolyLights();
    this.syncEffects();
    this.syncClouds(vdt);
    this.updateViewmodel(dt, moving);
    this.camera.updateMatrixWorld(true);
    this.vfx.weaponAura(this.vmGlow.meshes, this.vmAura.brand, this.vmAura.plus, this.vmAura.design, vdt);
    animateWeapon(this.vmLive, this.time);
    this.vfx.playerVignette((s) => hasStatus(p, s));
    const base = this.rest(p.px, p.py) + this.stepY, lift = this.aloft * (FLY_LIFT + sway), out = this.outside;
    if (g.over) out.on = false;
    out.place(g, this.space, dt, base, lift, this.camera);
    out.show(g, vdt, this.time, base, lift, (v, b) => this.shade(v, b));
    this.viewmodel.visible = this.vmHand.visible = !out.shows && !this.finale.culled;
    this.snare.update(vdt, !out.shows && !g.over && hasStatus(p, "netted") ? (hasStatus(p, "webbed") ? "web" : "net") : undefined, p.yaw, p.pitch);
    this.vfx.bloody = OPTIONS.remains === "full";
    this.bodies.update(lvl, this.vfx.gore.ground, g.time, vdt, OPTIONS.remains, this.camera.position);
    this.layTracks(vdt);
    this.smallLife(vdt);
    this.marks.update(lvl, this.vfx.gore.ground, g.time, vdt, OPTIONS.remains);
    this.vfx.update(vdt, this.renderer.domElement.height, this.camera.fov);
    // Sleep comes on slowly and goes at once; being held, and rage, come quickly.
    const lv = this.gradeLv, held = hasStatus(p, "paralysed") && !g.over, slept = held && hasStatus(p, "slept");
    lv.sleep = slept ? Math.min(1, lv.sleep + dt / 3.5) : Math.max(0, lv.sleep - dt * 3);
    lv.held = held && !slept ? Math.min(1, lv.held + dt * 4) : Math.max(0, lv.held - dt * 3);
    lv.rage = hasStatus(p, "berserk") && !g.over ? Math.min(1, lv.rage + dt * 3) : Math.max(0, lv.rage - dt * 1.5);
    // Up on the tower the Orb is quiet: it is home, nearly.
    const roof = isRoof(lvl);
    lv.orb = p.hasOrb && !g.over && !roof ? Math.min(1, lv.orb + dt / 2) : Math.max(0, lv.orb - dt);
    const eye = out.shows ? out.camera : this.camera;
    if (watchMoon(dt, eye.getWorldDirection(this.facing), this.levelView?.moonDir, !!this.levelView?.moonZot, !!p.hasOrb && !roof, roof)) SOUND.stinger();
    this.grade.render(this.renderer, this.scene, eye, lv, this.time);
  }
  private readonly facing = new THREE.Vector3();

  /** Beetles may come out of these when they break. */
  private smashed = new Map<number, { x: number; y: number }>();
  readonly critters = new Critters();
  private puffIn = 2;

  /** Rats and bats, what stirs as you pass, breath in the cold, and what changes when the Orb is taken. */
  private smallLife(dt: number): void {
    const g = this.game, p = g.player, lv = this.levelView;
    if (!lv) return;
    stir(dt, p.px * TILE, p.py * TILE);
    if (this.restless !== UNREST.on && lv.level === g.level) { this.setMood(); lv.restage(); }
    this.camera.getWorldDirection(lv.gaze);
    this.critters.now = g.time;
    this.critters.update(dt, g.level, lv.terrain, p.px, p.py, g.aimX, g.aimY, this.time);
    if (!COLD.test(g.level.branch) || dt <= 0) return;
    const puff = (at: THREE.Vector3, d: THREE.Vector3, k: number) => this.vfx.spray(at, { cols: [0xd8e8f4, 0xb8ccdc], n: Math.round(7 * k), speed: [0.25, 0.6], life: [0.9, 1.7], size: [0.08, 0.16], grow: 3.2, norm: true, alpha: 0.34, spread: 0.03, dir: d, cone: 0.3, drag: 1.2, up: 0.08 });
    if ((this.puffIn -= dt) <= 0 && !this.outside.shows && !g.over) {
      this.puffIn = 3.1 + Math.random() * 0.8;
      const d = lv.gaze.clone();
      puff(this.camera.position.clone().addScaledVector(d, 0.45).add(new THREE.Vector3(0, -0.16, 0)), d, 1);
    }
    // And those of the others who have breath to show.
    for (const v of this.monsterViews.values()) {
      const m = v.m;
      if (!v.root.visible || !m.def.holiness.includes("natural") || m.rooted() || Math.floor((this.time + m.uid * 0.37) / 3.3) === Math.floor((this.time - dt + m.uid * 0.37) / 3.3) || Math.hypot(m.px - p.px, m.py - p.py) > 7) continue;
      const y = v.parts.root.rotation.y, d = new THREE.Vector3(-Math.sin(y), 0, -Math.cos(y)), at = v.root.position.clone().addScaledVector(d, 0.3 * m.sizeScale());
      at.y += v.heights.top * 0.86;
      puff(at, d, 0.7);
    }
  }

  /** Footprints of you and everybody in sight. */
  private layTracks(dt: number): void {
    const g = this.game, p = g.player, show = OPTIONS.remains, ground = this.vfx.gore.ground, muddy = /SWAMP|SEWER/.test(g.level.branch);
    this.tracks.update(g.level, dt, show);
    if (dt <= 0) return;
    if (!g.playerFlies() && !g.over) this.tracks.walk(p.uid, p.px, p.py, p.species.id === "SP_FELID" ? "paw" : "boot", 0.3, ground, show, muddy);
    for (const v of this.monsterViews.values()) {
      const m = v.m, foot = v.root.visible && !m.flies() && (m.avatarOf ? "boot" : footOf(m.def.shape, m.def.name));
      if (foot) this.tracks.walk(m.uid, m.px, m.py, foot, Math.min(0.6, 0.14 + 0.16 * m.sizeScale()), ground, show, muddy);
    }
  }

  /** Where the camera outside may go: not into walls, closed doors, the floor or the ceiling. */
  private readonly space: Space = {
    solid: (x, y) => { const f = this.game.level.get(x, y); return isSolid(f) || isWallLike(f) || isDoor(f) && f !== F.OPEN_DOOR; },
    floor: (x, z) => this.ground(x / TILE, z / TILE),
    ceiling: (x, z) => {
      const T = this.levelView?.terrain, tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
      return !T ? WALL_HEIGHT : T.roofed(tx, ty) ? T.ceiling(tx, ty) : Infinity;
    },
  };

  /** Project a monster's head position to screen space (for UI labels). */
  project(m: Monster, higher = 0): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(m.px * TILE, this.rest(m.px, m.py) + this.heights(m).top + higher, m.py * TILE).project(this.outside.shows ? this.outside.camera : this.camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight, visible: v.z < 1 };
  }

  playerTile(): [number, number] {
    return [tileX(this.game.player), tileY(this.game.player)];
  }
}
