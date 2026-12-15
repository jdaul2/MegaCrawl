import { ladderUp, stairFacing } from "../dungeon/stairs";
import { LADDER_HOLE, STAIR_COLOURS, buildLadder, buildStairs } from "./stairs";
import { doorwayAt } from "../dungeon/doors";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { brighten, glowsWithLight, light } from "./lightmap";
import { STATUES, statue, statueMaterial } from "./statues";
import { onDisplay } from "../game/keepers";
import type { ShopType } from "../game/shops";
import { Stall, planks } from "./stall";
import { stuff } from "./surface";
import { picture } from "../files";
import { GXM, GYM, TILE, WALL_HEIGHT, colourOf } from "../constants";
import { DATA } from "../data";
import { balconyCell } from "../dungeon/balcony";
import { F, isSolid, isWallLike } from "../dungeon/feature";
import type { Spot, Surroundings } from "../audio/places";
import type { Level } from "../dungeon/level";
import { Outlook, cutWall } from "./outlook";
import { WeatherFx } from "./weatherfx";
import { LevelDecor, averageColour, instanced, rippleTexture } from "./decor";
import { branchFlavour, drawTile, pickVariant, tileTexture, wallTileKey } from "./dungeonTiles";
import { buildCrown, buildTrunk } from "./props";
import { SkyDome, sunDirection } from "./sky";
import { AIR_DOWN, AIR_UP, type Terrain, hash2, terrainOf } from "./terrain";
import { type WallStyle, textSprite, wallTexture } from "./textures";
import { buildTrap, type TrapModel } from "./trapmodels";
import { WaypointModel } from "./waypoint";
import { OWN_STATUE, type PieceCtx, type PieceView, buildPiece } from "./pieceview";
import { type Lever, pulled } from "../game/secrets";
import { godDef } from "../game/religion";
import { gateColour } from "../dungeon/special";
import { dungeonTile } from "../ui/tiles";
import { UNREST } from "./themes";

const FLOOR_PX = 32;
/** Self-illumination for Crawl's (dark, 2D-lit) level tiles. */
const TILE_GLOW = 0.45;
/** Floors are the darkest of them, and under a roof no sky helps. */
const FLOOR_GLOW = 2.4;

function wallStyle(f: F): WallStyle {
  switch (f) {
    case F.STONE: return "stone";
    case F.METAL: return "metal";
    case F.CRYSTAL: return "crystal";
    case F.PERMAROCK: return "permarock";
    case F.SLIMY_WALL: return "slime";
    case F.CLEAR_ROCK: case F.CLEAR_STONE: case F.CLEAR_PERMAROCK: return "clear";
    default: return "rock";
  }
}

/** Walls darken towards the floor and ceiling; unlike plain vertex colours this also applies to the tiles' self-illumination. */
function shadeEmissive(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;");
  };
  m.customProgramCacheKey = () => "shadeEmissive";
}

/** A leaf of a door. The pivot is on its hinges. */
interface DoorView {
  pivot: THREE.Group;
  open: number;
  cells: [number, number][];
  /** Its direction when closed, and which way it turns. */
  base: number;
  turn: number;
}
const OPEN_ANGLE = (Math.PI / 2) * 0.95;
/** A lever's arm: tilted up and out from the wall, and swung down. */
const LEVER_UP = 0.55, LEVER_DOWN = Math.PI - 0.55;


const altarTextures = new Map<string, THREE.Texture>();
function altarTexture(name: string): THREE.Texture {
  let t = altarTextures.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(picture(`tiles/dngn/altars/${name}.png`));
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    altarTextures.set(name, t);
  }
  return t;
}

let halo: THREE.Texture | undefined, shaft: THREE.Texture | undefined;
/** A soft round glow, bright in the middle. */
function haloTexture(): THREE.Texture {
  if (halo) return halo;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,0.45)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (halo = new THREE.CanvasTexture(c));
}
/** Light that is strongest at the foot and fades away upwards, in faint streaks. */
function shaftTexture(): THREE.Texture {
  if (shaft) return shaft;
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const x = c.getContext("2d")!;
  for (let i = 0; i < 64; i++) {
    const a = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.9) * Math.sin(i * 0.37 + 1));
    const g = x.createLinearGradient(0, 64, 0, 0);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(i, 0, 1, 64);
  }
  return (shaft = new THREE.CanvasTexture(c));
}

/** A block on a broad foot, drawn in at the waist. Its middle is at the origin. */
function altarBlock(): THREE.BufferGeometry {
  const w = TILE * 0.8, d = TILE * 0.55, step = (y0: number, y1: number, a: number, b: number) => new THREE.CylinderGeometry(b * Math.SQRT1_2, a * Math.SQRT1_2, y1 - y0, 4, 1).rotateY(Math.PI / 4).scale(w, 1, d).translate(0, (y0 + y1) / 2, 0);
  return mergeGeometries([step(-0.4, -0.26, 1.1, 1.1), step(-0.26, -0.14, 1.02, 0.82), step(-0.14, 0.2, 0.8, 0.8), step(0.2, 0.4, 0.82, 1.08)])!;
}

export class LevelView {
  group = new THREE.Group();
  private doors: DoorView[] = [];
  private animated: { obj: THREE.Object3D; kind: "spin" | "pulse" | "water" | "shimmer"; phase: number }[] = [];
  private waterMats: THREE.MeshStandardMaterial[] = [];
  private stalls: { x: number; y: number; s: Stall; type?: ShopType }[] = [];
  private tendT = 0;
  private lanterns: { glass: THREE.MeshBasicMaterial; colour: THREE.Color; phase: number }[] = [];
  private waypoints: WaypointModel[] = [];
  /** Whether the player whose eyes these are has woken this floor's waypoint. */
  waypointLit: () => boolean = () => false;
  /** What its rock walls look like, on average (for rubble). */
  rockShade = 0x8a6a45;
  /** The traps, as models that move; and when each last went off, by cell. */
  private trapViews: { cell: number; model: TrapModel }[] = [];
  /** Levers in the walls: their arms swing down once pulled. */
  private leverViews: { v: Lever; arm: THREE.Object3D; angle: number }[] = [];
  /** Pieces of puzzles and scenes (pieceview.ts), in the order of the level's. */
  private pieceViews: (PieceView | undefined)[] = [];
  private fired = new Map<number, number>();
  private now = 0;
  private floorTex?: THREE.CanvasTexture;
  private decor?: LevelDecor;
  private skyDome?: SkyDome;
  outlook?: Outlook;

  /** The way to a moon with a face, overhead or out of the windows, if this level has one. */
  /** Is it the moon over Zot? */
  get moonZot(): boolean {
    return (this.terrain?.theme.sky ?? this.outlook?.sky)?.moonFace === "zot";
  }
  get moonDir(): THREE.Vector3 | undefined {
    const sky = this.terrain?.theme.sky;
    if (sky?.moonFace) return sunDirection(sky);
    return this.outlook?.sky.moonFace ? this.outlook.sun : undefined;
  }
  /** Rain, snow and mist blowing in, and what blows in now (set by the renderer). */
  weatherFx?: WeatherFx;
  weather?: string;
  /** Lightning was followed by thunder. */
  onThunder?: (delay: number, loud: number) => void;
  private heardWeather?: string;
  private heard?: Surroundings;
  terrain!: Terrain;
  private floorCtx?: CanvasRenderingContext2D;
  private disposables: { dispose(): void }[] = [];
  floorColour: number;
  rockColour: number;

  /** `later`: it makes nothing yet; another view makes it a few steps a frame (see stage()). */
  constructor(public level: Level, later = false) {
    const b = DATA.branches[level.branch];
    this.floorColour = colourOf(b?.floorColour, 0x9a9a9a);
    this.rockColour = colourOf(b?.rockColour, 0x8a6a45);
    if (this.rockColour === 0xa06a20) this.rockColour = 0x8a6a45;
    if (!later) this.build();
  }

  dispose(): void {
    this.retire()();
  }

  /** Takes everything out of the view, and returns what lets go of it. Until that is called, the shaders it shares
   * with whatever replaces it stay compiled: letting go first would have them all made again, which takes long. */
  retire(): (slowly?: boolean) => void {
    // A rebuild under way goes too.
    const staged = this.next?.view.retire();
    this.next = undefined;
    this.ready = undefined;
    const own = this.disposables, stalls = this.stalls, decor = this.decor, outlook = this.outlook, wx = this.weatherFx;
    this.disposables = [];
    this.stalls = [];
    this.decor = this.outlook = this.weatherFx = undefined;
    this.group.clear();
    const all: { dispose(): void }[] = [...own, ...stalls.map((o) => o.s)];
    if (decor) all.push(decor);
    if (outlook) all.push(outlook);
    if (wx) all.push(wx);
    return (slowly = false) => {
      staged?.(slowly);
      if (!slowly) { for (const d of all) d.dispose(); return; }
      // A little at a time: letting go of it all at once stops the card for a moment.
      const some = () => {
        const t0 = performance.now();
        while (all.length && performance.now() - t0 < 3) all.pop()!.dispose();
        if (all.length) setTimeout(some, 30);
      };
      some();
    };
  }

  rebuild(): void {
    const old = this.retire();
    this.doors = [];
    this.animated = [];
    this.statues = [];
    this.lanterns = [];
    this.waterMats = [];
    this.waypoints = [];
    this.trapViews = [];
    this.leverViews = [];
    this.pieceViews = [];
    this.build();
    // Once the new one has been drawn.
    setTimeout(old, 1500);
  }

  /** For the ears: what makes a sound, how high the place is and what lies outside. */
  get surroundings(): Surroundings {
    return (this.heard ??= this.listenTo());
  }

  private listenTo(): Surroundings {
    const l = this.level, T = this.terrain, spots: Spot[] = [...(this.decor?.sounds ?? [])];
    for (const o of this.outlook?.openings.values() ?? []) spots.push({ kind: "wind", x: o.x + 0.5 + o.dx * 0.55, y: o.y + 0.5 + o.dy * 0.55, h: 0.8, cx: o.x, cy: o.y, loud: o.kind === "window" ? 0.8 : 1.2 });
    // A balcony is heard from its ledge, but the wind and the rain come from the open air out beyond it.
    if (this.outlook) for (const b of l.balconies ?? []) {
      const [cx, cy] = balconyCell(b, 2, 0);
      spots.push({ kind: "wind", x: cx + 0.5 - b.dx * 0.5, y: cy + 0.5 - b.dy * 0.5, h: 0.8, cx, cy, loud: 1.5, from: { x: cx + 0.5 + b.dx * 3, y: cy + 0.5 + b.dy * 3 } });
    }
    const wet = this.weather === "rain" || this.weather === "storm";
    if (wet) for (const s of spots.filter((x) => x.kind === "wind")) spots.push({ ...s, kind: "rain", loud: (s.loud ?? 1) * (this.weather === "storm" ? 1.4 : 1) });
    return { spots, weather: this.weather, air: T.theme.sky?.air ?? (spots.some((s) => s.kind === "wind") ? this.outlook?.sky.air : undefined), roofed: (x, y) => T.roofed(x, y), height: (x, y) => T.ceiling(x, y) - T.ground(x + 0.5, y + 0.5) };
  }

  private track<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  private build(): void {
    for (const _ of this.steps()) { /* all at once */ }
    this.level.dirtyCells.clear();
    this.relight();
  }

  /** A rebuild under way, a few steps a frame, while this one is still shown: and the cells it was asked for. */
  private next?: { view: LevelView; steps: Generator<void>; dirty: number[] };
  /** The rebuild is made, and here: whoever draws can get its shaders ready, and then call adopt(). */
  ready?: THREE.Object3D;

  /** A rebuild, made beside this one over the next frames so that nothing stops while it is made (see adopt()). */
  private stage(): void {
    const view = new LevelView(this.level, true);
    this.next = { view, steps: view.steps(), dirty: [...this.level.dirtyCells] };
  }

  /** Some more of the rebuild under way, until `ms` have gone. */
  private advance(ms: number): void {
    const n = this.next;
    if (!n || this.ready) return;
    const t0 = performance.now();
    do {
      if (n.steps.next().done) { this.ready = n.view.group; return; }
    } while (performance.now() - t0 < ms);
  }

  /** The floor the rebuild painted is a large picture, and sending all of it to the card again stops everything for a
   * moment. Where the one shown now is there already, only what changed is painted onto it and sent. */
  patchFloor(r: THREE.WebGLRenderer): void {
    const n = this.next, was = this.floorTex, wasCtx = this.floorCtx, now = n?.view.floorTex, nowCtx = n?.view.floorCtx;
    if (!n || !this.ready || !was || !wasCtx || !now || !nowCtx || !n.dirty.length) return;
    const from = nowCtx.canvas, to = wasCtx.canvas;
    if (from.width !== to.width || from.height !== to.height || !(r.properties.get(was) as { __webglInit?: boolean }).__webglInit) return;
    let x0 = GXM, y0 = GYM, x1 = -1, y1 = -1;
    for (const i of n.dirty) {
      const x = i % GXM, y = Math.floor(i / GXM);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    // Cells blend into those beside them.
    x0 = Math.max(0, x0 - 2) * FLOOR_PX; y0 = Math.max(0, y0 - 2) * FLOOR_PX;
    x1 = Math.min(GXM, x1 + 3) * FLOOR_PX; y1 = Math.min(GYM, y1 + 3) * FLOOR_PX;
    const w = x1 - x0, h = y1 - y0;
    wasCtx.drawImage(from, x0, y0, w, h, x0, y0, w, h);
    const piece = document.createElement("canvas");
    piece.width = w;
    piece.height = h;
    piece.getContext("2d")!.drawImage(from, x0, y0, w, h, 0, 0, w, h);
    const pt = new THREE.CanvasTexture(piece);
    pt.colorSpace = was.colorSpace;
    // The picture goes in upside down, so its rows are counted from the bottom.
    r.copyTextureToTexture(pt, was, null, new THREE.Vector2(x0, to.height - y1));
    pt.dispose();
    n.view.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined;
      for (const mm of Array.isArray(m) ? m : m ? [m] : []) {
        if (mm.map === now) mm.map = was;
        if (mm.emissiveMap === now) mm.emissiveMap = was;
      }
    });
    // It stays when the rest of what is shown now goes.
    this.disposables = this.disposables.filter((d) => d !== was);
    n.view.disposables.push(was);
    n.view.floorTex = was;
    n.view.floorCtx = wasCtx;
  }

  /** Takes over what the rebuild made, and lets go of what it replaces once that has been drawn. */
  adopt(): void {
    const n = this.next;
    if (!n || !this.ready) return;
    this.next = undefined;
    this.ready = undefined;
    const v = n.view, old = this.retire();
    for (const c of [...v.group.children]) this.group.add(c);
    this.disposables = v.disposables; this.stalls = v.stalls; this.decor = v.decor; this.outlook = v.outlook; this.weatherFx = v.weatherFx; this.skyDome = v.skyDome; this.terrain = v.terrain;
    this.doors = v.doors; this.animated = v.animated; this.lanterns = v.lanterns; this.waterMats = v.waterMats; this.floorTex = v.floorTex; this.floorCtx = v.floorCtx;
    this.trapViews = v.trapViews;
    // Statues that have turned stay so.
    if (UNREST.on) for (const s of v.statues) { const was = this.statues.find((o) => o.position.distanceToSquared(s.position) < 0.01); if (was) s.rotation.y = was.rotation.y; }
    this.statues = v.statues;
    this.waypoints = v.waypoints;
    this.rockShade = v.rockShade;
    // A lever that was swinging goes on from where it was.
    for (const lv of v.leverViews) { const was = this.leverViews.find((o) => o.v === lv.v); if (was) { lv.angle = was.angle; lv.arm.rotation.x = was.angle; } }
    this.leverViews = v.leverViews;
    this.pieceViews = v.pieceViews;
    this.heard = undefined;
    for (const i of n.dirty) this.level.dirtyCells.delete(i);
    this.relight();
    setTimeout(() => old(true), 1500);
  }

  /** What it is made of, step by step: it yields where it is a good place to stop for a frame. */
  private *steps(): Generator<void> {
    const l = this.level;
    this.heard = undefined;
    this.terrain = terrainOf(l);
    this.outlook = Outlook.of(l, this.terrain);
    if (this.outlook) this.group.add(this.outlook.group);
    const wx = new WeatherFx(l, this.terrain, this.outlook, !!this.terrain.theme.sky);
    if (wx.any) { this.weatherFx = wx; this.group.add(wx.group); } else wx.dispose();
    this.buildFloorAndCeiling();
    yield;
    this.buildWalls();
    yield;
    const m4 = new THREE.Matrix4();
    const col = new THREE.Color();

    // Trees
    const trees: number[] = [];
    for (let i = 0; i < GXM * GYM; i++) if (l.feat[i] === F.TREE) trees.push(i);
    if (trees.length) {
      const trunkGeo = this.track(buildTrunk(WALL_HEIGHT * 0.55));
      const leafGeo = this.track(buildCrown());
      const trunkMat = this.track(stuff("wood", 0xffffff, { vertexColors: true }, 0.8));
      const leafMat = this.track(stuff("leaf", 0xffffff, { vertexColors: true }, 0.9));
      const sv = new THREE.Vector3();
      const trunks: THREE.Matrix4[] = [], leaves: THREE.Matrix4[] = [];
      for (const i of trees) {
        const x = i % GXM, y = (i / GXM) | 0;
        const s = 0.85 + hash2(x, y) * 0.35;
        m4.makeRotationY(hash2(x * 3, y) * 6.28).scale(sv.set(s, s, s)).setPosition((x + 0.5) * TILE, this.gy(x, y) - 0.04, (y + 0.5) * TILE);
        trunks.push(m4.clone());
        m4.setPosition((x + 0.5) * TILE, this.gy(x, y) + WALL_HEIGHT * 0.5 * s, (y + 0.5) * TILE);
        leaves.push(m4.clone());
      }
      const leafCol = (k: number) => {
        const x = trees[k] % GXM, y = (trees[k] / GXM) | 0;
        return col.setRGB(0.7 + hash2(y, x) * 0.5, 0.8 + hash2(x + 1, y) * 0.4, 0.7);
      };
      for (const m of [...instanced(trunkGeo, trunkMat, trunks), ...instanced(leafGeo, leafMat, leaves, leafCol)]) this.group.add(this.track(m));
    }

    yield;
    // Water and lava surfaces
    const shallow: number[] = [], deep: number[] = [], lava: number[] = [];
    for (let i = 0; i < GXM * GYM; i++) {
      if (l.feat[i] === F.SHALLOW_WATER) shallow.push(i);
      else if (l.feat[i] === F.DEEP_WATER) deep.push(i);
      else if (l.feat[i] === F.LAVA) lava.push(i);
    }
    const planeGeo = this.track(new THREE.PlaneGeometry(TILE, TILE));
    planeGeo.rotateX(-Math.PI / 2);
    const liquid = (cells: number[], colour: number, opacity: number, emissive: number) => {
      if (!cells.length) return;
      const ripple = this.track(rippleTexture().clone());
      const mat = this.track(new THREE.MeshStandardMaterial({
        map: ripple, ...(emissive ? { emissiveMap: ripple } : {}),
        color: colour, transparent: opacity < 1, opacity, roughness: 0.4, metalness: 0.1,
        emissive: new THREE.Color(emissive), emissiveIntensity: emissive ? 1 : 0, depthWrite: opacity >= 1,
      }));
      this.waterMats.push(mat);
      const mesh = new THREE.InstancedMesh(planeGeo, mat, cells.length);
      cells.forEach((i, k) => {
        const x = i % GXM, y = (i / GXM) | 0;
        m4.makeTranslation((x + 0.5) * TILE, this.terrain.surfaceAt(x, y), (y + 0.5) * TILE);
        mesh.setMatrixAt(k, m4);
      });
      this.group.add(mesh);
    };
    // Crawl's water/lava tiles are painted on the floor; these planes add a translucent sheen.
    const tiles = dungeonTile("DNGN_SHALLOW_WATER").length > 0;
    liquid(shallow, 0x6fb0f0, tiles ? 0.3 : 0.45, 0);
    liquid(deep, 0x2a60c0, tiles ? 0.45 : 0.82, 0x020a20);
    liquid(lava, 0xff5010, tiles ? 0.5 : 1, 0xff3000);

    yield;
    // Features
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const f = l.get(x, y);
      switch (f) {
        case F.DOOR: case F.OPEN_DOOR: case F.RUNED_DOOR: case F.SEALED_DOOR: this.addDoor(x, y, f); break;
        case F.STAIRS_DOWN: this.addStairs(x, y, "down", STAIR_COLOURS.down); break;
        case F.STAIRS_UP: this.addStairs(x, y, "up", STAIR_COLOURS.up); break;
        case F.EXIT_DUNGEON: this.addStairs(x, y, "up", STAIR_COLOURS.exit); break;
        case F.BRANCH_DOWN: this.addArch(x, y, gateColour(this.level.stairs.find((s) => s.x === x && s.y === y)?.destBranch) ?? 0xffa040); break;
        case F.BRANCH_UP: this.addArch(x, y, gateColour(this.level.branch) ?? 0xffa040); break;
        case F.STATUE: this.addStatue(x, y); break;
        case F.FOUNTAIN: case F.DRY_FOUNTAIN: case F.BLESSED_FOUNTAIN: this.addFountain(x, y, f !== F.DRY_FOUNTAIN, f === F.BLESSED_FOUNTAIN); break;
        case F.ALTAR: this.addAltar(x, y); break;
        case F.SHOP: case F.ABANDONED_SHOP: this.addShop(x, y, f === F.SHOP); break;
        case F.GRATE: this.addGrate(x, y); break;
        case F.ORB_PEDESTAL: this.addPedestal(x, y); break;
        case F.TRAP: this.addTrap(x, y); break;
        case F.WAYPOINT: this.addWaypoint(x, y); break;
      }
    }
    for (const [cell, v] of l.levers ?? []) this.addLever(cell, v);
    this.addPieces();
    const wk = wallTileKey(F.ROCK, l.branch);
    yield;
    const rock = averageColour(tileTexture(wk.key, 0, wk.hue), this.rockColour);
    this.rockShade = rock;
    // The fortress outside is built of what its walls are.
    this.outlook?.stone(rock);
    const outer = wallTileKey(l.wallFeat === F.TREE ? F.ROCK : l.wallFeat, l.branch);
    this.outlook?.wall(tileTexture(outer.key, 0, outer.hue));
    this.decor = new LevelDecor(l, { rock }, this.terrain, this.outlook, false, true);
    yield* this.decor.make();
    yield;
    for (const o of this.stalls) if (o.s.open) { o.s.group.updateMatrixWorld(); this.decor.addLight(o.s.group.localToWorld(o.s.lamp.clone().add(new THREE.Vector3(-0.2, 0, 0.25))), 0xffc070, 4.5, o.x, o.y); }
    yield* this.decor.paintingFloor(this.floorCtx!, FLOOR_PX);
    this.floorTex!.needsUpdate = true;
    this.group.add(this.decor.group);
    this.skyDome = undefined;
    if (this.terrain.theme.sky) {
      this.skyDome = this.track(new SkyDome(this.terrain.theme.sky));
      this.group.add(this.skyDome.mesh);
    }
    // The first time it is drawn, how far each thing reaches is worked out, which for this many takes long: here
    // instead, a few at a time.
    const all: THREE.Object3D[] = [];
    this.group.traverse((o) => { all.push(o); });
    let t = performance.now();
    for (const o of all) {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) { if (!m.boundingSphere) m.computeBoundingSphere(); }
      else if (m.geometry && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      if (performance.now() - t > 4) { yield; t = performance.now(); }
    }
  }

  /**
   * Walls as seen from the open cells beside them, following the floor below and the ceiling above. One mesh per tile
   * variant. Also the drops between ceilings of different heights, and the cliff tops under an open sky.
   */
  private buildWalls(): void {
    const l = this.level, T = this.terrain;
    const clear = (f: F) => f === F.CLEAR_ROCK || f === F.CLEAR_STONE || f === F.CLEAR_PERMAROCK;
    interface Bucket { f: F; v: number; pos: number[]; uv: number[]; col: number[] }
    const buckets = new Map<string, Bucket>();
    const bucket = (f: F, x: number, y: number): Bucket => {
      // The rock around the map's edge (and other permanent rock) looks like the level's own walls.
      if (f === F.PERMAROCK) f = l.wallFeat === F.TREE ? F.ROCK : l.wallFeat;
      const n = dungeonTile(wallTileKey(f, l.branch).key).length;
      const v = n ? pickVariant(n, hash2(x * 7 + 3, y * 13 + 1)) : -1;
      const k = `${f}:${v}`;
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = { f, v, pos: [], uv: [], col: [] }));
      return b;
    };
    // Corners of each side of a cell, in an order that makes the quad below face outwards.
    const SIDES = [[0, -1, 0, 0, 1, 0], [1, 0, 1, 0, 1, 1], [0, 1, 1, 1, 0, 1], [-1, 0, 0, 1, 0, 0]] as const;
    const ROWS: [number, number][] = [[0, 0.45], [0.1, 0.72], [0.25, 1], [0.8, 1], [1, T.sky ? 1 : 0.6]];
    const quad = (b: Bucket, ax: number, ay: number, bx: number, by: number, lo: [number, number], hi: [number, number], rows: [number, number][], tone: number) => {
      const vert = (side: 0 | 1, k: number, shade: number) => {
        const h = lo[side] + (hi[side] - lo[side]) * k;
        b.pos.push((side ? bx : ax) * TILE, h, (side ? by : ay) * TILE);
        b.uv.push(side ? 0 : 1, h / TILE);
        b.col.push(shade * tone, shade * tone, shade * tone);
      };
      for (let i = 1; i < rows.length; i++) {
        const [k0, s0] = rows[i - 1], [k1, s1] = rows[i];
        vert(0, k0, s0); vert(0, k1, s1); vert(1, k0, s0);
        vert(1, k0, s0); vert(0, k1, s1); vert(1, k1, s1);
      }
    };
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      // The rock around a balcony is permanent, but looks like the rest.
      const f = T.air(x, y) ? (l.wallFeat === F.TREE ? F.ROCK : l.wallFeat) : l.get(x, y), solid = isWallLike(f);
      const tone = 0.92 + hash2(x, y) * 0.1;
      for (const [dx, dy, ax, ay, bx, by] of SIDES) {
        const nx = x + dx, ny = y + dy;
        if (!l.inBounds(nx, ny)) continue;
        const nf = l.get(nx, ny);
        const A = [x + ax, y + ay] as const, B = [x + bx, y + by] as const;
        // Around a balcony: the building's outer face, and nothing between the ledge and the air.
        // A passage that happens to run past it still has its wall.
        if (T.air(x, y) && (T.deck(nx, ny) || T.air(nx, ny))) continue;
        if (T.air(nx, ny)) {
          if (!solid || !T.facade(x, y)) continue;
          const top = T.top(nx, ny, ...A), foot = top - AIR_UP - AIR_DOWN;
          quad(bucket(f, x, y), ...A, ...B, [foot, foot], [top, top], [[0, 0.3], [0.4, 0.9], [1, 1]], tone);
          continue;
        }
        if (isWallLike(nf) && !(clear(nf) && !clear(f))) continue;
        const hi: [number, number] = [T.top(nx, ny, ...A), T.top(nx, ny, ...B)];
        const opening = solid && this.outlook?.get(nx, ny, -dx, -dy);
        if (opening) cutWall(bucket(f, x, y), opening, A, B, [T.cornerFloor(...A) - 0.05, T.cornerFloor(...B) - 0.05], hi, ROWS, tone);
        else if (solid) quad(bucket(f, x, y), ...A, ...B, [T.cornerFloor(...A) - 0.05, T.cornerFloor(...B) - 0.05], hi, ROWS, tone);
        else if (T.roofed(x, y)) {
          const lo: [number, number] = [T.top(x, y, ...A), T.top(x, y, ...B)];
          if (hi[0] - lo[0] > 0.01 || hi[1] - lo[1] > 0.01) quad(bucket(l.wallFeat === F.TREE ? F.ROCK : l.wallFeat, x, y), ...A, ...B, lo, [Math.max(lo[0], hi[0]), Math.max(lo[1], hi[1])], [[0, 0.9], [1, T.sky ? 0.9 : 0.6]], tone);
        }
      }
      if (!solid || !T.sky || T.theme.built || clear(f)) continue;
      // The ground on top of a cliff, where any open cell is near enough to see it.
      let near = false;
      for (let oy = -4; oy <= 4 && !near; oy++) for (let ox = -4; ox <= 4; ox++) if (l.inBounds(x + ox, y + oy) && !isWallLike(l.get(x + ox, y + oy))) { near = true; break; }
      if (!near) continue;
      const b = bucket(f, x, y);
      for (const [ox, oy] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
        b.pos.push((x + ox) * TILE, T.top(x, y, x + ox, y + oy), (y + oy) * TILE);
        b.uv.push(ox, oy);
        b.col.push(tone, tone, tone);
      }
    }
    for (const { f, v, pos, uv, col } of buckets.values()) {
      const { key, hue } = wallTileKey(f, l.branch);
      const tex = v >= 0 ? tileTexture(key, v, hue) : null;
      let mat: THREE.MeshStandardMaterial;
      if (tex) {
        mat = new THREE.MeshStandardMaterial({
          vertexColors: true, map: tex, roughness: f === F.METAL ? 0.5 : 0.95, metalness: f === F.METAL ? 0.35 : 0,
          transparent: clear(f), opacity: clear(f) ? 0.55 : 1,
          // Crawl tiles are drawn for a fully lit 2D view; glow a little so they read under dungeon lighting.
          emissive: new THREE.Color(f === F.CRYSTAL ? 0x60ff80 : 0xffffff), emissiveMap: tex, emissiveIntensity: TILE_GLOW,
        });
        shadeEmissive(glowsWithLight(mat));
      } else {
        // Procedural fallback for anything without a Crawl tile.
        const style = wallStyle(f);
        const base = f === F.CRYSTAL ? 0x50d070 : f === F.METAL ? 0x7088a8 : f === F.STONE ? 0x9a9a9a
          : f === F.PERMAROCK ? 0x5a4a3a : f === F.SLIMY_WALL ? 0x4a8a3a : style === "clear" ? 0xa0d0ff : this.rockColour;
        mat = new THREE.MeshStandardMaterial({
          vertexColors: true, map: wallTexture(style, base), roughness: style === "metal" ? 0.45 : 0.92, metalness: style === "metal" ? 0.5 : 0.02,
          transparent: style === "clear", opacity: style === "clear" ? 0.35 : 1,
          emissive: style === "crystal" ? new THREE.Color(0x0a3a12) : new THREE.Color(0),
        });
      }
      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      this.group.add(new THREE.Mesh(geo, this.track(mat)));
    }
  }

  private buildFloorAndCeiling(): void {
    const l = this.level;
    const W = GXM * FLOOR_PX, H = GYM * FLOOR_PX;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d")!;
    this.floorCtx = ctx;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) this.paintFloorCell(x, y);
    const tex = this.track(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.floorTex = tex;
    const T = this.terrain;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], cpos: number[] = [], cuv: number[] = [];
    for (let y = 0; y <= GYM; y++) for (let x = 0; x <= GXM; x++) {
      pos.push(x * TILE, T.cornerFloor(x, y), y * TILE);
      uv.push(x / GXM, 1 - y / GYM);
    }
    const W1 = GXM + 1;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const f = l.get(x, y);
      if (isWallLike(f) && f !== F.CLEAR_ROCK && f !== F.CLEAR_STONE && f !== F.CLEAR_PERMAROCK) continue;
      const c = y * W1 + x;
      // Stairs down and shafts go through the floor.
      if (f !== F.STAIRS_DOWN && !(f === F.TRAP && l.traps.get(l.idx(x, y))?.type === "shaft")) idx.push(c, c + W1, c + 1, c + 1, c + W1, c + W1 + 1);
      if (!T.roofed(x, y)) continue;
      // A ladder up goes through a hole in the ceiling as wide as its shaft: the ceiling round it is eight pieces.
      const cuts = ladderUp(l, x, y) ? [0, 0.5 - LADDER_HOLE / TILE, 0.5 + LADDER_HOLE / TILE, 1] : [0, 1];
      const t00 = T.top(x, y, x, y), t10 = T.top(x, y, x + 1, y), t01 = T.top(x, y, x, y + 1), t11 = T.top(x, y, x + 1, y + 1);
      for (let j = 0; j < cuts.length - 1; j++) for (let i = 0; i < cuts.length - 1; i++) {
        if (cuts.length > 2 && i === 1 && j === 1) continue;
        for (const [oi, oj] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) {
          const fx = cuts[i + oi], fy = cuts[j + oj];
          cpos.push((x + fx) * TILE, (t00 * (1 - fx) + t10 * fx) * (1 - fy) + (t01 * (1 - fx) + t11 * fx) * fy, (y + fy) * TILE);
          cuv.push(x + fx, y + fy);
        }
      }
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    this.group.add(new THREE.Mesh(geo, this.track(glowsWithLight(new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.95,
      ...(dungeonTile(branchFlavour(l.branch).floor).length ? { emissive: new THREE.Color(0xffffff), emissiveMap: tex, emissiveIntensity: T.theme.sky ? TILE_GLOW : FLOOR_GLOW } : {}),
    })))));

    if (!cpos.length) return;
    const ceilGeo = this.track(new THREE.BufferGeometry());
    ceilGeo.setAttribute("position", new THREE.Float32BufferAttribute(cpos, 3));
    ceilGeo.setAttribute("uv", new THREE.Float32BufferAttribute(cuv, 2));
    ceilGeo.computeVertexNormals();
    const wallKey = wallTileKey(F.ROCK, l.branch);
    const crawlCeil = tileTexture(wallKey.key, 0, wallKey.hue);
    const ceilTex = crawlCeil ?? wallTexture("rock", this.shadeHex(this.rockColour, 0.7));
    this.group.add(new THREE.Mesh(ceilGeo, this.track(glowsWithLight(new THREE.MeshStandardMaterial({
      map: ceilTex, roughness: 1, color: crawlCeil ? 0x808080 : 0xd0d0d0, emissive: new THREE.Color(0xffffff), emissiveMap: ceilTex, emissiveIntensity: 0.35,
    })))));
  }

  private shadeHex(c: number, f: number): number {
    const r = Math.min(255, ((c >> 16) & 255) * f), g = Math.min(255, ((c >> 8) & 255) * f), b = Math.min(255, (c & 255) * f);
    return (r << 16) | (g << 8) | b;
  }

  private paintFloorCell(x: number, y: number): void {
    const ctx = this.floorCtx!;
    const f = this.level.get(x, y);
    const px = x * FLOOR_PX, py = y * FLOOR_PX;
    const flv = branchFlavour(this.level.branch);
    const key = f === F.SHALLOW_WATER ? "DNGN_SHALLOW_WATER" : f === F.DEEP_WATER ? "DNGN_DEEP_WATER" : f === F.LAVA ? "DNGN_LAVA" : flv.floor;
    if (drawTile(ctx, key, hash2(x * 5 + 1, y * 3 + 7), px, py, FLOOR_PX)) {
      if (f === F.STAIRS_DOWN || f === F.BRANCH_DOWN) {
        ctx.fillStyle = "#050505";
        ctx.fillRect(px + 4, py + 4, FLOOR_PX - 8, FLOOR_PX - 8);
      }
      return;
    }
    let base = this.floorColour;
    if (f === F.SHALLOW_WATER) base = 0x406080;
    else if (f === F.DEEP_WATER) base = 0x102040;
    else if (f === F.LAVA) base = 0x802000;
    else if (isSolid(f) && isWallLike(f)) base = this.shadeHex(this.rockColour, 0.5);
    const v = 0.7 + hash2(x, y) * 0.22;
    ctx.fillStyle = `#${this.shadeHex(base, v).toString(16).padStart(6, "0")}`;
    ctx.fillRect(px, py, FLOOR_PX, FLOOR_PX);
    // flagstone seams
    ctx.fillStyle = `#${this.shadeHex(base, v * 0.62).toString(16).padStart(6, "0")}`;
    ctx.fillRect(px, py, FLOOR_PX, 1);
    ctx.fillRect(px, py, 1, FLOOR_PX);
    if (hash2(x * 3, y * 7) > 0.8) {
      ctx.fillRect(px + 4 + hash2(x, y * 3) * 6, py + 3 + hash2(x * 5, y) * 8, 2, 2);
    }
    if (f === F.STAIRS_DOWN || f === F.BRANCH_DOWN) {
      ctx.fillStyle = "#050505";
      ctx.fillRect(px + 2, py + 2, FLOOR_PX - 4, FLOOR_PX - 4);
    }
  }

  private relightIn?: number;
  /** Has the light in the level worked out: see lightmap.ts. */
  private relight(): void {
    this.relightIn = undefined;
    const l = this.level, T = this.terrain, n = GXM * GYM, lo = new Float32Array(n), hi = new Float32Array(n), posts: number[] = [], sky = T.theme.sky;
    for (let y = 0; y < GYM; y++) for (let x = 0; x < GXM; x++) {
      const i = y * GXM + x, f = l.get(x, y), clear = f === F.CLEAR_ROCK || f === F.CLEAR_STONE || f === F.CLEAR_PERMAROCK, shut = f === F.DOOR || f === F.RUNED_DOOR || f === F.SEALED_DOOR;
      const ground = T.ground(x + 0.5, y + 0.5);
      if (T.air(x, y)) { lo[i] = ground - 1; hi[i] = 99; continue; }
      if ((isWallLike(f) && !clear) || shut) { lo[i] = sky && !shut ? T.ceiling(x, y) : 99; hi[i] = 99; continue; }
      lo[i] = ground;
      hi[i] = T.roofed(x, y) ? T.ceiling(x, y) : 99;
      const post = (r: number, a: number, b: number) => posts.push((x + 0.5) * TILE, (y + 0.5) * TILE, r, ground + a, ground + b);
      if (f === F.STATUE) { post(0.6, 0, 0.6); post(0.4, 0.6, 2.5); }
      else if (f === F.TREE) { post(0.24, 0, 1.6); post(0.95, 1.7, 3); }
      else if (f === F.SHOP || f === F.ABANDONED_SHOP) post(0.85, 0, 0.9);
      else if (f === F.ALTAR || f === F.FOUNTAIN || f === F.DRY_FOUNTAIN || f === F.BLESSED_FOUNTAIN) post(0.7, 0, 0.8);
    }
    const d = sky && sunDirection(sky);
    light(this, { w: GXM, h: GYM, tile: TILE, lo, hi, lights: this.decor!.shining(), posts: Float32Array.from(posts), sun: d && [d.x, d.y, d.z] });
  }

  /** Repaint the floor texture & rebuild after digging etc. */
  refreshCells(): void {
    if (!this.level.dirtyCells.size) return;
    let structural = false;
    for (const i of this.level.dirtyCells) {
      const f = this.level.feat[i] as F;
      if (f !== F.OPEN_DOOR && f !== F.DOOR) structural = true;
    }
    // Made beside this one over the next frames, rather than all at once in this one.
    if (structural) { if (!this.next) this.stage(); return; }
    this.level.dirtyCells.clear();
    // A door has opened or closed; the light follows when the rest has had time to happen too.
    this.relightIn ??= 0.15;
  }

  /** One leaf, or two for a gate, hung from the ends of the doorway. Built once, for its first tile. */
  private addDoor(x: number, y: number, f: F): void {
    const l = this.level, { alongX, cells } = doorwayAt(l, x, y), n = cells.length;
    if (cells[0][0] !== x || cells[0][1] !== y) return;
    const open = cells.some(([a, b]) => l.get(a, b) === F.OPEN_DOOR) ? 1 : 0, gate = n > 1;
    const colour = f === F.RUNED_DOOR ? 0x7050a0 : f === F.SEALED_DOOR ? 0x606060 : 0x7a4a22;
    const wood = this.track(stuff("wood", colour, { vertexColors: true }));
    const brass = this.track(stuff("metal", 0xb08a48, {}, 2));
    const iron = this.track(stuff("metal", 0x4a4a54, {}, 1.5));
    const half = (n * TILE) / 2 - 0.08, w = gate ? half - 0.01 : half * 2, h = WALL_HEIGHT * 0.95, strapW = Math.min(0.7, w * 0.45);
    const panelGeo = this.track(planks(w, h, 0.14)), knobGeo = this.track(new THREE.TorusGeometry(0.1, 0.026, 5, 10));
    const strapGeo = this.track(new THREE.BoxGeometry(strapW, 0.09, 0.17)), pinGeo = this.track(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 8));
    const mid = (n - 1) / 2, cx = (x + 0.5 + (alongX ? mid : 0)) * TILE, cz = (y + 0.5 + (alongX ? 0 : mid)) * TILE, ground = this.gy(x, y);
    // It swings to whichever side has more room.
    const room = (side: number) => {
      let free = 0;
      for (const [a, b] of cells) for (let d = 1; d <= Math.ceil(n / 2); d++) if (!isSolid(l.get(a + (alongX ? 0 : side * d), b + (alongX ? side * d : 0)))) free++;
      return free;
    };
    const usual = alongX ? -1 : 1, swing = room(-usual) > room(usual) ? -1 : 1;
    // A leaf hangs from one end (e = 1: the first) and reaches towards the other. A single one hangs from whichever end has wall.
    const wall = (a: number, b: number) => isSolid(l.get(a, b)) || isWallLike(l.get(a, b));
    const [fx, fy] = cells[0], [lx, ly] = cells[n - 1], ex = alongX ? 1 : 0, ey = alongX ? 0 : 1;
    const hung = !wall(fx - ex, fy - ey) && wall(lx + ex, ly + ey) ? -1 : 1;
    // A locked one (keys.ts) looks it, and still does once it has been unlocked: the door of a treasure room is iron-banded
    // black oak with a great lock plate, that of a cell plain iron with a barred grille.
    const lock = cells.map(([a, b]) => l.locks?.get(l.idx(a, b))).find((k) => k)?.kind;
    const black = lock && this.track(stuff("metal", 0x24242a, { roughness: 0.55 }, 1.5)), hole = lock && this.track(new THREE.MeshBasicMaterial({ color: 0x050403 }));
    const oak = lock === "vault" ? this.track(stuff("wood", 0x2e1c12, { vertexColors: true })) : undefined, plate = lock === "cell" ? this.track(stuff("metal", 0x3e4048, { roughness: 0.6 }, 1.2)) : undefined;
    const lockedLeaf = (pivot: THREE.Group, e: number) => {
      const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rot: [number, number, number] = [0, 0, 0], sc: [number, number, number] = [1, 1, 1]) => {
        const o = new THREE.Mesh(this.track(geo), m);
        o.position.set(e * x, y, z);
        o.rotation.set(...rot);
        o.scale.set(...sc);
        pivot.add(o);
        return o;
      };
      const both = (f: (z: number) => void) => { f(-1); f(1); };
      const stud = (x: number, y: number, z: number, r = 0.035) => put(new THREE.SphereGeometry(r, 6, 4), black!, x, y, z, [0, 0, 0], [1, 1, 0.6]);
      // The lock: a plate on each face near the free edge, a keyhole through it, and a bolt into the jamb.
      const lx = w - (lock === "vault" ? 0.38 : 0.32), ly = h * 0.46;
      both((s) => {
        const z = s * (lock === "vault" ? 0.1 : 0.07);
        put(new THREE.BoxGeometry(0.46, 0.6, 0.04), black!, lx, ly, z);
        put(new THREE.BoxGeometry(0.36, 0.5, 0.05), lock === "vault" ? brass : iron, lx, ly, z + s * 0.01);
        put(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 10), hole!, lx, ly + 0.08, z + s * 0.03, [Math.PI / 2, 0, 0]);
        put(new THREE.CylinderGeometry(0.025, 0.05, 0.16, 4), hole!, lx, ly - 0.03, z + s * 0.03, [0, 0, 0], [1, 1, 0.25]);
        for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) stud(lx + dx * 0.19, ly + dy * 0.25, z + s * 0.025, 0.03);
        put(new THREE.BoxGeometry(w - lx + 0.05, 0.09, 0.06), black!, (lx + w) / 2 + 0.05, ly - 0.2, z + s * 0.02);
        // A heavy ring to pull it by.
        put(new THREE.SphereGeometry(0.06, 8, 5), black!, lx, ly - 0.42, z + s * 0.02, [0, 0, 0], [1, 1, 0.7]);
        put(new THREE.TorusGeometry(0.13, 0.025, 5, 12), black!, lx, ly - 0.55, z + s * 0.045, [s * 0.2, 0, 0]);
      });
      if (lock === "vault") {
        put(planks(w, h, 0.16), oak!, w / 2, h / 2, 0);
        // Iron bands across, nailed with big round heads, and down both edges.
        for (const v of [0.07, 0.3, 0.62, 0.93]) {
          put(new THREE.BoxGeometry(w + 0.02, 0.17, 0.2), black!, w / 2, h * v, 0);
          const n = Math.max(3, Math.round(w / 0.26));
          for (let i = 0; i < n; i++) both((s) => { const x = 0.12 + (i * (w - 0.24)) / (n - 1); if (Math.abs(x - lx) > 0.26 || Math.abs(h * v - ly) > 0.4) stud(x, h * v, s * 0.105); });
        }
        for (const x of [0.07, w - 0.07]) put(new THREE.BoxGeometry(0.14, h, 0.19), black!, x, h / 2, 0);
        // Long hinge straps ending in spear points.
        for (const v of [0.18, 0.8]) both((s) => {
          put(new THREE.BoxGeometry(w * 0.6, 0.13, 0.03), black!, w * 0.3, h * v, s * 0.1);
          put(new THREE.ConeGeometry(0.11, 0.2, 4), black!, w * 0.6 + 0.09, h * v, s * 0.1, [0, 0, -e * Math.PI / 2], [1, 1, 0.3]);
        });
      } else {
        // Iron plates round a small barred grille near the top.
        const gw = Math.min(0.56, w * 0.4), g0 = h * 0.66, g1 = h * 0.84, gx = w / 2, t = 0.1;
        put(new THREE.BoxGeometry(w, g0, t), plate!, w / 2, g0 / 2, 0);
        put(new THREE.BoxGeometry(w, h - g1, t), plate!, w / 2, (g1 + h) / 2, 0);
        for (const sd of [-1, 1]) { const ww = (w - gw) / 2; put(new THREE.BoxGeometry(ww, g1 - g0, t), plate!, gx + sd * (gw + ww) / 2, (g0 + g1) / 2, 0); }
        both((s) => {
          for (const [x, y, bw, bh] of [[gx, g0 - 0.04, gw + 0.16, 0.08], [gx, g1 + 0.04, gw + 0.16, 0.08], [gx - gw / 2 - 0.04, (g0 + g1) / 2, 0.08, g1 - g0], [gx + gw / 2 + 0.04, (g0 + g1) / 2, 0.08, g1 - g0]]) put(new THREE.BoxGeometry(bw, bh, 0.04), black!, x, y, s * 0.06);
          // Riveted ribs across and round the edge.
          for (const v of [0.1, 0.4, 0.97]) { put(new THREE.BoxGeometry(w, 0.1, 0.03), black!, w / 2, h * v, s * 0.06); for (let i = 0; i < 6; i++) stud(0.1 + (i * (w - 0.2)) / 5, h * v, s * 0.075, 0.028); }
          for (const x of [0.05, w - 0.05]) put(new THREE.BoxGeometry(0.1, h, 0.03), black!, x, h / 2, s * 0.06);
          for (const v of [0.18, 0.8]) put(new THREE.BoxGeometry(w * 0.35, 0.12, 0.03), black!, w * 0.175, h * v, s * 0.07);
        });
        for (let i = 0; i < 4; i++) put(new THREE.CylinderGeometry(0.025, 0.025, g1 - g0 + 0.04, 6), black!, gx - gw / 2 + (gw * (i + 0.5)) / 4, (g0 + g1) / 2, 0);
        put(new THREE.BoxGeometry(gw, 0.04, 0.05), black!, gx, (g0 + g1) / 2, 0);
      }
    };
    for (const e of gate ? [1, -1] : [hung]) {
      const pivot = new THREE.Group();
      if (lock) lockedLeaf(pivot, e);
      else {
        const panel = new THREE.Mesh(panelGeo, wood);
        panel.position.set((e * w) / 2, h / 2, 0);
        pivot.add(panel);
        for (const z of [-0.1, 0.1]) {
          const knob = new THREE.Mesh(knobGeo, brass);
          knob.position.set(e * (w - 0.2), WALL_HEIGHT * 0.45, z);
          pivot.add(knob);
        }
      }
      for (const v of [0.18, 0.8]) {
        const strap = new THREE.Mesh(strapGeo, iron), pin = new THREE.Mesh(pinGeo, iron);
        if (!lock) { strap.position.set(e * (strapW / 2 + 0.1), h * v, 0); pivot.add(strap); }
        pin.position.set(e * 0.09, h * v, -swing * 0.09);
        pivot.add(pin);
      }
      const base = alongX ? 0 : -Math.PI / 2, turn = e * swing;
      pivot.position.set(cx - (alongX ? e * half : 0), ground, cz - (alongX ? 0 : e * half));
      pivot.rotation.y = base + open * turn * OPEN_ANGLE;
      this.group.add(pivot);
      this.doors.push({ pivot, open, cells, base, turn });
    }
    const span = n * TILE, lintel = new THREE.Mesh(this.track(new THREE.BoxGeometry(alongX ? span : 0.3, 0.12, alongX ? 0.3 : span)), this.track(stuff("wood", 0x4a3424)));
    lintel.position.set(cx, ground + WALL_HEIGHT - 0.06, cz);
    this.group.add(lintel);
  }

  private glowMat(colour: number): THREE.MeshStandardMaterial {
    return this.track(new THREE.MeshStandardMaterial({ color: colour, emissive: new THREE.Color(colour), emissiveIntensity: 0.9, transparent: true, opacity: 0.75 }));
  }

  private addStairs(x: number, y: number, dir: "up" | "down", colour: number): void {
    const wk = wallTileKey(F.ROCK, this.level.branch), [dx, dy] = stairFacing(this.level, x, y);
    // Dressed stone with a touch of the branch's own colour.
    const c = new THREE.Color(averageColour(tileTexture(wk.key, 0, wk.hue), this.rockColour)), most = Math.max(c.r, c.g, c.b, 0.01);
    c.multiplyScalar(0.22 / most).lerp(new THREE.Color(0.17, 0.165, 0.155), 0.6);
    // Out in the open, the way up mustn't stand in front of what is behind it: a ladder through the ceiling instead.
    const T = this.terrain, ladder = dir === "up" && ladderUp(this.level, x, y);
    const s = ladder ? buildLadder(colour, T.roofed(x, y) ? T.ceiling(x, y) - this.gy(x, y) : undefined, wallTexture("stone", c.getHex()))
      : buildStairs(dir, colour, wallTexture("stone", c.getHex()));
    for (const d of s.disposables) this.track(d);
    s.group.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    s.group.rotation.y = Math.atan2(dx, dy);
    this.group.add(s.group);
    this.lanterns.push({ glass: s.glass, colour: new THREE.Color(colour), phase: hash2(x, y) * 50 });
  }

  private addArch(x: number, y: number, colour: number): void {
    const cx = (x + 0.5) * TILE, cz = (y + 0.5) * TILE;
    const mat = this.track(stuff("stone", 0x8a7a6a));
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.3, WALL_HEIGHT * 0.85, 0.3)), mat);
      pillar.position.set(s * TILE * 0.38, WALL_HEIGHT * 0.425, 0);
      g.add(pillar);
    }
    const top = new THREE.Mesh(this.track(new THREE.BoxGeometry(TILE * 1.0, 0.3, 0.35)), mat);
    top.position.y = WALL_HEIGHT * 0.85;
    const portal = new THREE.Mesh(this.track(new THREE.PlaneGeometry(TILE * 0.62, WALL_HEIGHT * 0.8)), this.track(new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.35, side: THREE.DoubleSide })));
    portal.position.y = WALL_HEIGHT * 0.42;
    g.add(top, portal);
    this.animated.push({ obj: portal, kind: "pulse", phase: x });
    g.position.set(cx, this.gy(x, y), cz);
    g.rotation.y = hash2(x, y) * Math.PI;
    this.group.add(g);
  }

  private addStatue(x: number, y: number): void {
    if (this.level.pieces?.some((p) => p.x === x && p.y === y && OWN_STATUE.has(p.kind) || p.kind === "landmark" && Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1)) return;
    const g = new THREE.Group(), base = new THREE.Mesh(this.track(altarBlock()), this.track(stuff("stone", 0x84868c, { flatShading: true })));
    base.scale.set(0.82, 0.75, 1.15);
    base.position.y = 0.3;
    const mat = this.track(statueMaterial());
    statue(Math.floor(hash2(x + 5, y * 3) * STATUES) % STATUES, (geo) => { const m = new THREE.Mesh(geo, mat); m.position.y = 0.6; g.add(m); });
    g.add(base);
    g.rotation.y = Math.floor(hash2(x, y) * 4) * (Math.PI / 2);
    g.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    this.group.add(g);
    this.statues.push(g);
  }
  private statues: THREE.Group[] = [];

  /** With the Orb on its way out, they turn to face whoever carries it, whenever they aren't looked at. */
  private watch(dt: number, cam: THREE.Vector3): void {
    for (const s of this.statues) {
      const dx = cam.x - s.position.x, dz = cam.z - s.position.z, d = Math.hypot(dx, dz);
      if (d > 14 * TILE || d < 0.5 || (-dx * this.gaze.x - dz * this.gaze.z) / d > 0.45) continue;
      const off = Math.atan2(-dx, -dz) - s.rotation.y;
      s.rotation.y += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 6);
    }
  }
  /** Which way the player looks. */
  readonly gaze = new THREE.Vector3(0, 0, -1);

  /** The light is no longer what it was: all of it is made again, beside this one (see stage()). */
  restage(): void { if (!this.next) this.stage(); }

  private addFountain(x: number, y: number, wet: boolean, blessed = false): void {
    const stone = this.track(stuff("stone", 0x8a8c98, { flatShading: true }, 1.3));
    const g = new THREE.Group();
    // A heavy lipped basin, and a bowl on a stout stem.
    const turned = (pts: [number, number][], n: number) => new THREE.Mesh(this.track(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n)), stone);
    g.add(turned([[0.96, 0], [0.96, 0.12], [0.8, 0.2], [0.82, 0.38], [0.98, 0.46], [0.98, 0.58], [0.82, 0.58], [0.76, 0.36], [0, 0.32]], 10));
    g.add(turned([[0.3, 0.3], [0.28, 0.5], [0.13, 0.62], [0.12, 0.85], [0.2, 0.95], [0.44, 1.08], [0.46, 1.17], [0.36, 1.16], [0.2, 1.06], [0.09, 1.1], [0.12, 1.28], [0, 1.4]], 8));
    if (wet) {
      const water = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.78, 0.78, 0.05, 14)), this.track(blessed
        ? new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.9 })
        : new THREE.MeshStandardMaterial({ color: 0x4090ff, emissive: new THREE.Color(0x0a2050), transparent: true, opacity: 0.8 })));
      water.position.y = 0.47;
      g.add(water);
      if (blessed) {
        // Its power shows: the water shimmers gold, so does the top of the bowl, and a haze of light hangs over it.
        this.animated.push({ obj: water, kind: "shimmer", phase: x * 3 + y });
        const bowl = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 12)), this.track(new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0.9 })));
        bowl.position.y = 1.13;
        g.add(bowl);
        this.animated.push({ obj: bowl, kind: "shimmer", phase: x * 3 + y + 2 });
        const haze = (y0: number, size: number, phase: number) => {
          const s = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ map: haloTexture(), color: 0xffe0a0, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })));
          s.position.y = y0;
          s.scale.set(size, size, 1);
          s.userData.size = size;
          g.add(s);
          this.animated.push({ obj: s, kind: "shimmer", phase });
        };
        haze(0.6, 2.2, x + y);
        haze(1.25, 1.3, x + y + 1.7);
        // A shaft of light rising from the water, fading as it goes up.
        const shaft = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.55, 0.7, 2.6, 16, 1, true)), this.track(new THREE.MeshBasicMaterial({ map: shaftTexture(), color: 0xffe6a8, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
        shaft.position.y = 0.5 + 1.3;
        g.add(shaft);
        this.animated.push({ obj: shaft, kind: "shimmer", phase: x * 2 + y + 4 });
      }
    }
    g.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    this.group.add(g);
  }

  private addAltar(x: number, y: number): void {
    const g = new THREE.Group();
    const base = new THREE.Mesh(this.track(altarBlock()), this.track(stuff("stone", 0xa8a8ac, { flatShading: true })));
    base.position.y = 0.4;
    // Coloured for its god, with Crawl's altar tile floating above it.
    const god = godDef(this.level.altars.get(this.level.idx(x, y)));
    const c = new THREE.Color(god?.hex ?? new THREE.Color().setHSL(hash2(x, y), 0.7, 0.6).getHex());
    const top = new THREE.Mesh(this.track(new THREE.BoxGeometry(TILE * 0.85, 0.08, TILE * 0.6)), this.track(new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6 })));
    top.position.y = 0.84;
    g.add(base, top);
    const icon = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ map: altarTexture(god?.tile ?? "unknown"), transparent: true, alphaTest: 0.1 })));
    icon.scale.set(0.55, 0.55, 1);
    icon.position.y = 1.35;
    g.add(icon);
    this.animated.push({ obj: icon, kind: "pulse", phase: x * 7 + y });
    g.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    this.group.add(g);
  }

  private addShop(x: number, y: number, open: boolean): void {
    const [dx, dy] = stairFacing(this.level, x, y), shop = this.level.shops.get(this.level.idx(x, y)), s = new Stall(shop?.type ?? "general", open, x * 31 + y);
    s.group.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    s.group.rotation.y = Math.atan2(dx, dy);
    this.group.add(s.group);
    this.stalls.push({ x, y, s, type: shop?.type });
  }

  /** What has been sold is gone from the counter. */
  private tendStalls(): void {
    for (const o of this.stalls) {
      const shop = o.s.open ? this.level.shops.get(this.level.idx(o.x, o.y)) : undefined;
      if (!shop) continue;
      // With others, you learn what it is when you first see it.
      if (shop.type !== o.type) {
        o.type = shop.type;
        const s = new Stall(shop.type, true, o.x * 31 + o.y);
        s.group.position.copy(o.s.group.position);
        s.group.rotation.copy(o.s.group.rotation);
        this.group.remove(o.s.group);
        o.s.dispose();
        this.group.add((o.s = s).group);
      }
      o.s.show(onDisplay(shop));
    }
  }

  private addGrate(x: number, y: number): void {
    const l = this.level;
    const alongX = !isSolid(l.get(x, y - 1)) || !isSolid(l.get(x, y + 1));
    const mat = this.track(stuff("metal", 0x4a525e, {}, 1.5));
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const bar = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.055, 0.055, WALL_HEIGHT, 6)), mat);
      const o = -TILE * 0.4 + i * TILE * 0.2;
      bar.position.set(alongX ? o : 0, WALL_HEIGHT / 2, alongX ? 0 : o);
      g.add(bar);
    }
    // Rails at the floor and ceiling hold the bars together.
    for (const y of [0.06, WALL_HEIGHT - 0.06]) {
      const rail = new THREE.Mesh(this.track(new THREE.BoxGeometry(alongX ? TILE * 0.9 : 0.1, 0.12, alongX ? 0.1 : TILE * 0.9)), mat);
      rail.position.y = y;
      g.add(rail);
    }
    g.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    this.group.add(g);
  }

  private addPedestal(x: number, y: number): void {
    const p = new THREE.Mesh(this.track(new THREE.LatheGeometry(([[0.56, -0.45], [0.56, -0.32], [0.36, -0.22], [0.3, 0.12], [0.5, 0.3], [0.5, 0.45], [0, 0.45]] as const).map(([r, h]) => new THREE.Vector2(r, h)), 8)), this.track(stuff("stone", 0xb0a070, { flatShading: true }, 1.4)));
    p.position.set((x + 0.5) * TILE, this.gy(x, y) + 0.45, (y + 0.5) * TILE);
    this.group.add(p);
  }

  private addWaypoint(x: number, y: number): void {
    const w = this.track(new WaypointModel(x * 3 + y));
    w.group.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    this.group.add(w.group);
    this.waypoints.push(w);
  }

  /** Each kind of trap is a small model of its own, that moves when it goes off. */
  private addTrap(x: number, y: number): void {
    const cell = this.level.idx(x, y), t = this.level.traps.get(cell);
    const model = this.track(buildTrap(t?.type ?? "teleport", x * 31 + y * 17));
    model.group.position.set((x + 0.5) * TILE, this.gy(x, y), (y + 0.5) * TILE);
    // A shaft is square with its hole in the floor, so it only turns by quarters.
    model.group.rotation.y = t?.type === "shaft" ? Math.floor(hash2(x, y) * 4) * Math.PI / 2 : hash2(x, y) * Math.PI * 2;
    this.group.add(model.group);
    this.trapViews.push({ cell, model });
  }

  /** An iron lever on the face of a wall, up until it is pulled. */
  private addLever(cell: number, v: Lever): void {
    const l = this.level, x = cell % l.w, y = Math.floor(cell / l.w), g = new THREE.Group();
    const iron = this.track(stuff("metal", 0x77767e, {}, 1.5)), brass = this.track(stuff("metal", 0xb08a48, {}, 2)), wood = this.track(stuff("wood", 0x5a3a20));
    const plate = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.42, 0.72, 0.06)), iron);
    plate.position.z = 0.025;
    const slot = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.07, 0.56, 0.02)), this.track(new THREE.MeshBasicMaterial({ color: 0x080808 })));
    slot.position.z = 0.055;
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const bolt = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.025, 6, 4)), brass);
      bolt.position.set(s * 0.16, t * 0.3, 0.06);
      g.add(bolt);
    }
    const arm = new THREE.Group();
    arm.position.z = 0.07;
    const rod = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.03, 0.034, 0.5, 6)), iron);
    rod.position.y = 0.25;
    const grip = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8)), wood);
    grip.position.y = 0.55;
    arm.add(rod, grip);
    const angle = pulled(l, v) ? LEVER_DOWN : LEVER_UP;
    arm.rotation.x = angle;
    g.add(plate, slot, arm);
    const fx = x + v.dx, fy = y + v.dy;
    g.position.set((x + 0.5 + v.dx * 0.5) * TILE, this.gy(fx, fy) + 1.25, (y + 0.5 + v.dy * 0.5) * TILE);
    g.rotation.y = Math.atan2(v.dx, v.dy);
    this.group.add(g);
    this.leverViews.push({ v, arm, angle });
  }

  /** What a stretch of wall of this kind is made of, for one that moves. The caller disposes of it. */
  wallLook(f: F): THREE.Material {
    const { key, hue } = wallTileKey(f, this.level.branch), tex = tileTexture(key, 0, hue);
    if (!tex) return stuff("stone", this.rockColour, { flatShading: true }, 1.2);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, emissive: new THREE.Color(0xffffff), emissiveMap: tex, emissiveIntensity: TILE_GLOW });
    shadeEmissive(glowsWithLight(mat));
    return mat;
  }

  /** The pieces of puzzles and scenes not yet drawn. */
  private addPieces(): void {
    const l = this.level, ctx: PieceCtx = { level: l, gy: (x, y) => this.gy(x, y), ceiling: (x, y) => this.terrain.ceiling(x, y), track: (t) => this.track(t) };
    for (let i = this.pieceViews.length; i < (l.pieces?.length ?? 0); i++) {
      const v = l.pieces![i] ? buildPiece(l.pieces![i], ctx) : undefined;
      this.pieceViews.push(v);
      if (!v) continue;
      this.group.add(v.group);
      if (v.group.userData.world) this.group.add(v.group.userData.world as THREE.Object3D);
    }
  }

  /** A trap has gone off: it shows it. */
  fireTrap(x: number, y: number): void {
    this.fired.set(this.level.idx(x, y), this.now);
  }

  /** Floor height at the middle of a cell. */
  private gy(x: number, y: number): number {
    return this.terrain.ground(x + 0.5, y + 0.5);
  }

  /** Flames and motes can't be seen through thick smoke. */
  dim(on: boolean): void {
    this.decor?.group.children.forEach((o) => { if (o instanceof THREE.Points) o.visible = !on; });
  }

  breakProp(id: number): void {
    this.decor?.breakProp(id);
  }

  update(dt: number, time: number, cam: THREE.Vector3, viewScale: number): void {
    this.advance(6);
    if (this.relightIn !== undefined && (this.relightIn -= dt) <= 0) this.relight();
    brighten(dt);
    if ((this.tendT -= dt) <= 0) { this.tendT = 0.3; this.tendStalls(); }
    this.skyDome?.update(time, cam);
    this.outlook?.update(time);
    if (this.weatherFx) {
      this.weatherFx.thunder = this.onThunder;
      this.outlook?.weather(this.weatherFx.update(dt, cam, this.weather));
    }
    // The ears hear rain at the openings while it rains.
    if (this.heardWeather !== (this.weather ?? "")) { this.heardWeather = this.weather ?? ""; this.heard = undefined; }
    this.decor?.update(dt, time, cam, viewScale);
    if (UNREST.on) this.watch(dt, cam);
    for (const d of this.doors) {
      const target = d.cells.some(([x, y]) => this.level.get(x, y) === F.OPEN_DOOR) ? 1 : 0;
      d.open += Math.sign(target - d.open) * Math.min(Math.abs(target - d.open), dt * 4);
      d.pivot.rotation.y = d.base + d.open * d.turn * OPEN_ANGLE;
    }
    for (const s of this.lanterns) s.glass.color.copy(s.colour).multiplyScalar(0.9 + Math.sin(time * 7 + s.phase) * 0.06 + Math.sin(time * 17 + s.phase * 3) * 0.04);
    this.now = time;
    if ((this.level.pieces?.length ?? 0) > this.pieceViews.length) this.addPieces();
    for (const v of this.pieceViews) v?.update(time, dt);
    for (const t of this.trapViews) t.model.animate(time, time - (this.fired.get(t.cell) ?? -99));
    if (this.waypoints.length) { const lit = this.waypointLit(); for (const w of this.waypoints) w.animate(time, dt, lit); }
    for (const lv of this.leverViews) {
      const want = pulled(this.level, lv.v) ? LEVER_DOWN : LEVER_UP;
      if (lv.angle === want) continue;
      lv.angle += Math.sign(want - lv.angle) * Math.min(Math.abs(want - lv.angle), dt * 6);
      lv.arm.rotation.x = lv.angle;
    }
    for (const a of this.animated) {
      if (a.kind === "shimmer") {
        const k = 0.5 + 0.25 * Math.sin(time * 2.1 + a.phase) + 0.15 * Math.sin(time * 5.3 + a.phase * 2) + 0.1 * Math.sin(time * 9.7 + a.phase * 3);
        if (a.obj instanceof THREE.Sprite) {
          a.obj.material.opacity = 0.25 + 0.4 * k;
          const s = (a.obj.userData.size as number) * (0.92 + 0.12 * k);
          a.obj.scale.set(s, s, 1);
        } else if (a.obj instanceof THREE.Mesh) {
          const m = a.obj.material as THREE.MeshBasicMaterial;
          if (m.blending === THREE.AdditiveBlending) m.opacity = 0.2 + 0.3 * k;
          else m.color.setHSL(0.12 + 0.025 * Math.sin(time * 0.8 + a.phase), 1, 0.55 + 0.2 * k);
        }
      }
      if (a.kind === "pulse") {
        const s = 1 + Math.sin(time * 2.5 + a.phase) * 0.08;
        if (a.obj instanceof THREE.Sprite) {
          const img = a.obj.material.map?.image as { width: number; height: number } | undefined;
          const aspect = img ? img.width / img.height : 1;
          a.obj.scale.set(s * 0.4 * aspect, s * 0.4, 1);
        } else a.obj.scale.setScalar(s);
      }
    }
    for (const m of this.waterMats) {
      m.map?.offset.set(time * 0.03 + Math.sin(time * 0.4) * 0.05, time * 0.02 + Math.cos(time * 0.33) * 0.05);
      if (m.emissiveIntensity > 0.5) m.emissiveIntensity = 0.8 + Math.sin(time * 1.7) * 0.25;
    }
  }
}
