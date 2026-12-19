import { propCell, propCull, propInstances } from './instances';
import { pumpUploads } from './texload';
import { DESKTOP_BUDGET, PHONE_BUDGET, Warmup } from './warmup';
import { see } from './drawhook';
import * as THREE from 'three';
import { useRenderer } from './gltf';
import { releaseGeometry, setReleaseRenderer } from './release';
import { Sky } from 'three/addons/objects/Sky.js';
import { buildingMaterial, Buildings } from './buildings';
import { Boats, CARABINIERI_FENCE_OPENING, GIUNCO_WALL_TRIM, GUIDI_WALL_OPENING, PASSERELLA_FENCE_OPENING, Trees, Walls, setDeckCuts, setWallCuts, wallMaterial, type DetailsIndex } from './details';
import { DayNight, loadLamps, NAPOLEONE_LAMP_EXCLUSIONS } from './daynight';
import { Heroes } from './hero';
import { Models, modelGroundCuts, modelHideBoxes, modelShapes } from './models';
import { setPavingCuts } from './cuts';
import { CapreraInterior } from './interior';
import { CapreraBalconyGuy } from './caprera-balcony';
import { GARIBALDI_27, GARIBALDI_27_SPOT, Garibaldi27Guy } from './garibaldi27-guy';
import { enterLandscape, isTouch, setupTouch, toSettings } from './touch';
import { Character } from './character';
import { characterById, characterThumb, characterUrl, loadTemplate } from './characters';
import { Account } from './account';
import { askStartScreen, goStraightIn, httpBase, takeStartRequest } from './profile';
import { StartScreen } from './start';
import { formatDistance, initials, Minimap, onlinePlayerCount, onlinePlayers, OrthoTiles, playerColor } from './minimap';
import { inviteUrl, newRoomCode, roomFromSearch, ServerBar, showRoomCode, syncUrlForRoom, cleanRoomCode } from './rooms';
import { EMOTE_DURATIONS, EMOTES, type EmoteId } from './anims';
import { BigMap } from './bigmap';
import { Editor, LampLights } from './editor';
import { TerrainPaint } from './terrainpaint';
import { TerrainBrush } from './brush';
import { peerPose, storeAdminKey, Sync } from './sync';
import { bubbleSprite, fitBubble, RemotePlayers } from './players';
import { bubbleSeconds } from './chat';
import { MuseNpc, Npcs, npcNavReady, startBarPair, updateBarOutings } from './npc';
import { addressedToNpc, barTableCount, MUSE_PLACES, museReply, norm, NPC_BARS, NPC_PERSONAS, npcVehicleBody, npcWorldCollider, NpcThinking, parseMuseCommand, type MuseCommand, type NpcTrafficBody } from './musenpc';
import { npcSample, type NpcLogId } from './npclog';
import { encodeNpc, encodePatrol, npcSnapshotEvery, NpcReplica } from './npcnet';
import { ARREST_RESPAWN, Patrol, PATROL_ID, PATROL_PERSONA, type PatrolPlayer } from './patrol';
import { loadRaceCar, RaceMission } from './mission';
import { ZombieMode } from './zombies/mode';
import { PEACE_REFUSED, ZombieRules, flyRefusedText } from './zombies/rules';
import { grimTown } from './zombies/mood';
import { anchoredFrontSpot, FlyMission, flightDone, type AnchoredSpot, type MissionNpc } from './flymission';
import { Mission2, mission2HidesNavPanel } from './mission2';
import { FlamingoMission } from './flamingo';
import { bugPanel } from './bugreport';
import { Chat } from './chat';
import { Gunplay, worldHit } from './gunplay';
import { GunAudio, ShotFx } from './weapon';
import { noiseBehind, noiseGain, noisePan, type EngineSource } from './positional';
import { Breakables } from './breakables';
import { damageFor, hitPlayer, pickSpawn, SPAWNS } from './combat';
import { carHitsPerson, Knockdown, runOverDamage } from './runover';
import { aggroExpired, AGGRO_ESCAPE_M, mitraHitChance, MITRA_DAMAGE, MITRA_RANGE, MitraFire, shotThreatensNpc } from './aggro';
import { Voice } from './voice';
import { audioOut, audioSettings, mountAudioSettings } from './audiosettings';
import { loadingScreen } from './loading';
import { previewAsset } from './preview';
import { Mode, Player } from './player';
import { Gamepads, mountPadSettings, type PadAction } from './gamepad';
import { DynamicResolution } from './perf';
import { WebGLGpuTimer, type GpuTimer } from './gputime';
import { detectTier, gpuName, storeChoice, storedChoice, TIER_NAMES, TierGuard, TIERS, tierSpec, type Choice, type Tier } from './quality';
import { Post } from './post';
import { SkyEnvironment } from './skyenv';
import { Cascades } from './cascades';
import { ShadowReach } from './shadowreach';
import { relief } from './relief';
import { FpsCounter } from './fps';
import { setupPauseMenu } from './pause-menu';
import { renderUpdates } from './updates';
import { blendHours, loadTimePreference, nextTimePreference, preferenceHours, storeTimePreference, TIME_MODES, type TimePreference } from './time-mode';
import { cycleAt, sunMarks } from './cycle';
import { Terrain } from './terrain';
import { createWater } from './water';
import { Ferry } from './ferry';
import { BERTHS, FADE_FAR_M, FADE_NEAR_M, ferryPoseAt, routeBasins, type FerryPose } from './ferry/loop';
import { FerryWake } from './ferry/wake';
import { Gozzo, GozzoDrive, ExternalBoat, quayWall, quayBasin, pierQuay, type DrivableBoat } from './boat';
import { MOORINGS, QUAY_EDGES, cutEdges, type BoatType } from './moorings';
import { CANAL, canalBasins, canalColliders, canalDecks, canalMesh, canalPlanes } from './canale-saline';
import { rotondaColliders, rotondaDecks, rotondaMesh, rotondaPlanes, slopePavingCut } from './rotonda';
import { onSurface, surfaceY } from './decks';
import { patches } from './car/surface';
import { Fleet, carToWorld } from './car/fleet';
import { RecoveryQueue, repairCodeAt, repairGlassAt, unseenReset, REPAIR_SECONDS } from './car/recovery';
import { Driving } from './car/drive';
import { blastDamage, cleanDamage, crashDamage, FRESH_DAMAGE_CODE } from './car/damage';
import { STILL } from './car/model';
import { Helicopter, HELIPAD } from './helicopter';
import { damRamps, onDamRoad } from './dam';
import { SupGuidi } from './sup';
import { SandFx } from './sandfx';
import { Navigator } from './navigator';
import { mapNavCancelLabel } from './nav-hud';
import { shipMesh } from './ferry/model';
import { loadJSON, toUTM, type BuildingIndex, type Place, type World } from './world';
import { loadFileHashes, watchForNewVersion } from './version';
import { backendMode, isNodeBackend, webgpuHooks, type CascadesLike, type GameRenderer, type PostLike, type SkyEnvironmentLike } from './backend';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);

// the full character model on desktop, the light one (scripts/optimize_glb.py) on phones; ?lite forces it
const lite = matchMedia('(pointer: coarse)').matches || params.has('touch') || params.has('lite');
const modelOf = (id: string) => { const c = characterById(id); return characterUrl(lite ? c.lite : c.hd); };

async function main() {
  const fingerprints = loadFileHashes();   // asked for at once, awaited before the first world file
  const loading = loadingScreen();
  loading.step('Preparo il motore grafico');
  const canvas = $<HTMLCanvasElement>('view');
  // ?webgpu (#194): lazy-load the WebGPU chunk and build the complete game on its renderer with
  // TSL materials; without the flag nothing below changes and three/webgpu is never fetched
  const gpuRenderer = params.has('webgpu')
    ? await (await import('./webgpu')).startWebgpu(canvas, params) : undefined;
  if (params.has('webgpu') && !gpuRenderer) return;   // explicit fallback page already shown
  if (params.has('asset')) { await previewAsset(canvas, params.get('asset')!, params, gpuRenderer); return; }
  // the start screen first: name and character are chosen (and confirmed) while the island loads behind it.
  // Signing in with Google needs the game server (VITE_SYNC_URL or ?sync=) and VITE_GOOGLE_CLIENT_ID
  const officialSync = (import.meta.env as Record<string, string | undefined>).VITE_SYNC_URL;
  const syncUrl = params.get('sync') ?? officialSync;
  const googleId = (import.meta.env as Record<string, string | undefined>).VITE_GOOGLE_CLIENT_ID;
  const account = new Account(syncUrl && syncUrl !== 'off' ? httpBase(syncUrl) : undefined, googleId || undefined);
  if (isTouch()) document.body.classList.add('touch');
  const startScreen = new StartScreen(account);
  // which server: the global one, unless the link invites into a private one (?room=). The bar at the top of
  // the loading screen (rooms.ts) offers Nuovo server / Join; choosing before the connection exists just
  // changes where it will connect, choosing later reloads into that server (a clean island, edits and all)
  let roomChoice = roomFromSearch(location.search);
  let syncCreated = false;
  let enteredGame = params.has('nointro');
  // a newer deploy goes live while this page sits in the browser cache: reload onto it before
  // entering, offer it with a banner during play (version.ts)
  watchForNewVersion(() => enteredGame);
  let editorRef: Editor | undefined;
  let chat: Chat | undefined;
  let raceRef: RaceMission | undefined;
  let zombieRef: ZombieMode | undefined;
  /** the zombie shop's motorbikes: how many were bought, and the id of the last (zombies/mode.ts moto) */
  let hordeMotos = 0, hordeMotoId = '';
  let flyRef: FlyMission | undefined;
  let mission2Ref: Mission2 | undefined;
  let flamingoRef: FlamingoMission | undefined;
  const serverSay = (msg: string) => { startScreen.status(msg); chat?.add(msg); };
  const chooseRoom = (room: string | null) => {
    if (room === roomChoice) return;
    if (enteredGame) { location.href = inviteUrl(location.href, room); return; }
    roomChoice = room;
    if (syncCreated && syncUrl) { sync?.reconnect(syncUrlForRoom(syncUrl, room)); editorRef?.clearRemoteCarry(); }
    history.replaceState(null, '', inviteUrl(location.href, room));
    serverBar.refresh();
    serverSay(room ? `Server privato ${showRoomCode(room)}: dai il codice agli amici, o copia l'invito` : 'Server globale');
  };
  const serverBar = new ServerBar({ room: () => roomChoice, onChoose: chooseRoom, say: serverSay });
  if (!syncUrl || syncUrl === 'off' || params.has('nointro')) serverBar.hide();
  // a returning player (name and character already confirmed on this device) skips the start screen: the loading
  // screen, then straight into the game. "Esci dalla partita" brings the start screen back once, to change them there
  const straightIn = goStraightIn(startScreen.profile, takeStartRequest(), params.has('nointro'));
  if (straightIn) startScreen.hide();
  // keys move the player and open menus only in the game, not while the start screen is up
  addEventListener('keydown', (e) => { if (startScreen.visible && !startScreen.contains(e.target)) e.stopImmediatePropagation(); }, true);
  // the character picked is loaded at once (models are cached), before the island is ready; the one confirmed is
  // worn as soon as the player's character exists (`wear` below). Entra waits for the island and that model. It is
  // asked for once the fingerprints are in (a moment), so a returning player's copy comes from the worker's cache
  startScreen.onPick = (id) => { void fingerprints.then(() => loadTemplate(characterUrl(characterById(id).lite))).catch(() => undefined); };   // light first (#308), HD swaps in behind
  let wanted = startScreen.profile?.character ?? (params.has('nointro') ? characterById(null).id : undefined);
  if (wanted) startScreen.onPick(wanted);
  let wear = () => {};
  let islandReady = false, wearing: Promise<unknown> | undefined, worn = false;
  // (autoEnter: set once the game below is ready to be entered without Entra)
  let autoEnter = () => {};
  const readyToEnter = () => {
    startScreen.setLoading(!islandReady ? 'Caricamento dell’isola…' : wearing && !worn ? 'Carico il personaggio…' : null);
    if (islandReady && (!wearing || worn)) autoEnter();
  };
  readyToEnter();
  startScreen.onProfile = (p) => { wanted = p.character; startScreen.onPick?.(p.character); wear(); };
  // Reversed depth (EXT_clip_control where the browser offers it) keeps the whole island's depth
  // range precise without the logarithmic buffer, whose gl_FragDepth disables early-z and made
  // every overlapping fragment shade: the single biggest frame cost. Without the extension the
  // ordinary buffer is used, with a near plane and far plane tight enough for the island.
  // ?logdepth forces the old logarithmic buffer back, for comparison.
  const renderer: GameRenderer = gpuRenderer ?? new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance',
    reversedDepthBuffer: !params.has('logdepth'), logarithmicDepthBuffer: params.has('logdepth') });
  useRenderer(renderer);   // the KTX2 textures of the published models are transcoded for this GPU (gltf.ts)
  setReleaseRenderer(renderer);   // static objects give up their copies once on the card (release.ts)
  const coarse = matchMedia('(pointer: coarse)').matches || params.has('touch');
  // graphics quality (quality.ts): the player's choice, or what this device affords
  const device = globalThis.navigator as globalThis.Navigator & { deviceMemory?: number };
  const detected = detectTier({ gpu: isNodeBackend() ? webgpuHooks()?.gpuName ?? '' : gpuName((renderer as THREE.WebGLRenderer).getContext()), coarse, memory: device.deviceMemory, cores: device.hardwareConcurrency });
  let quality: Choice = storedChoice(params.get('quality'));
  let tier: Tier = quality === 'auto' ? detected.tier : quality;
  let basePixelRatio = Math.min(devicePixelRatio, tierSpec(tier, coarse).pixelCap);
  renderer.setPixelRatio(basePixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);   // the canvas is sized by CSS (always the whole screen)
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = params.get('shadows') !== '0';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // the shadow map is refreshed every second frame (frame loop): moving shadows lag 16 ms,
  // which nobody sees, and the shadow pass is a second render of everything near the player
  if (!isNodeBackend()) {
    (renderer as THREE.WebGLRenderer).shadowMap.autoUpdate = false;
    (renderer as THREE.WebGLRenderer).shadowMap.needsUpdate = true;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 16000);
  // bloom and colour grading on the high tier (post.ts)
  const makePost = (): PostLike | undefined => !tierSpec(tier, coarse).post ? undefined
    : isNodeBackend() ? webgpuHooks()?.createPost?.(renderer, scene, camera)
    : new Post(renderer as THREE.WebGLRenderer, scene, camera);
  let post: PostLike | undefined = makePost();

  // sky; sun position, light colours and fog are driven by DayNight below
  const sky = (isNodeBackend() ? webgpuHooks()!.createSky() : new Sky()) as Sky;
  sky.scale.setScalar(8000);
  sky.renderOrder = isNodeBackend() ? -10 : 10;   // GLSL Sky pins depth to far (0 under reversed depth, patched below) and draws last; SkyMesh pins z=w, which is the near plane under reversed depth, so it draws first with depthWrite off and the scene paints over it
  // Sky pins its depth to the far plane with gl_Position.z = gl_Position.w, which is the near
  // plane under reversed depth (far is 0 there): pin it to 0 instead, or the sky covers the world
  if (!isNodeBackend() && (renderer as THREE.WebGLRenderer).capabilities.reversedDepthBuffer) {
    sky.material.vertexShader = sky.material.vertexShader.replace('gl_Position.z = gl_Position.w;', 'gl_Position.z = 0.0;');
  }
  const su = sky.material.uniforms;
  su.mieCoefficient.value = 0.004;
  su.mieDirectionalG.value = 0.82;
  scene.add(sky);
  const fog = new THREE.FogExp2(0xb7cad8, 0.000085);
  scene.fog = fog;

  const hemi = new THREE.HemisphereLight(0xcfe3f5, 0x9a8a6f, 2.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(tierSpec(tier, coarse).shadowMap);
  const S = 120;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 1200 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  if (isNodeBackend()) { sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true; }
  scene.add(sun, sun.target);
  // shadows by distance (shadowreach.ts): small things cast theirs only near the camera. ?allshadows: every caster
  const shadowReach = new ShadowReach();
  shadowReach.enabled = !params.has('allshadows');
  shadowReach.watch(scene);

  // time of day: the game's cycle (cycle.ts: an hour of day, ten minutes of sunset, an hour of night, ten of dawn)
  // unless ?time=HH.H
  const clockStart: Partial<{ year: number; month: number; day: number; hours: number }> = {};
  // everybody shares the cycle; ?dev unlocks ?time= and the time keys for testing
  const devMode = params.has('dev');
  // shared map: server from the build (VITE_SYNC_URL) or ?sync=wss://…; ?sync=off keeps the edits on this device
  // the admin opens the game once with ?admin=<key>: the key stays in this browser, for that server only, and the
  // address is cleaned
  if (params.get('admin')) {
    if (syncUrl && syncUrl !== 'off') storeAdminKey(syncUrl, params.get('admin')!, officialSync);
    params.delete('admin');
    history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : ''));
  }
  if (devMode && params.has('time')) clockStart.hours = Number(params.get('time'));
  const daynight = new DayNight(scene, sky, sun, hemi, renderer, fog, clockStart);
  // the sky's reflections in glass and metal on the high tier (skyenv.ts)
  let skyEnv: SkyEnvironmentLike | undefined;
  const useSkyLight = (on: boolean) => {
    if (on && !skyEnv) skyEnv = isNodeBackend() ? webgpuHooks()?.createSkyEnvironment?.(renderer, sky, scene) : new SkyEnvironment(renderer as THREE.WebGLRenderer, sky, scene);
    else if (!on && skyEnv) { skyEnv.dispose(); skyEnv = undefined; }
  };
  useSkyLight(tierSpec(tier, coarse).ibl);
  // cascaded shadows on the high tier (cascades.ts): they replace the sun's single shadow map
  let cascades: CascadesLike | undefined;
  const useCascades = (on: boolean) => {
    if (on && !cascades && renderer.shadowMap.enabled) cascades = isNodeBackend() ? webgpuHooks()?.createCascades?.(scene, camera, tierSpec(tier, coarse).shadowMap) : new Cascades(scene, camera, tierSpec(tier, coarse).shadowMap);
    else if (!on && cascades) { cascades.dispose(sun); cascades = undefined; }
    cascades?.resize(tierSpec(tier, coarse).shadowMap);
    cascades?.refresh();
    if (!isNodeBackend()) (renderer as THREE.WebGLRenderer).shadowMap.needsUpdate = true; else sun.shadow.needsUpdate = true;
  };
  useCascades(tierSpec(tier, coarse).cascades);
  relief.value = tierSpec(tier, coarse).relief ? 1 : 0;
  propCull.value = tierSpec(tier, coarse).detail;   // fewer far props on phones (instances.ts, hero.ts)
  propCell.value = coarse ? 64 : 192;                 // bigger instancing cells where the CPU is the limit (instances.ts)
  if (params.has('speed')) { daynight.cycle = false; daynight.speed = Number(params.get('speed')); }

  const wallMat = wallMaterial();
  await fingerprints;                      // the published files' fingerprints and the worker that keeps them (version.ts)
  // every index at once (#308): they used to queue one after another, and the
  // hero/model indexes waited for the terrain before even being asked for
  const heroes = new Heroes(wallMat, daynight.lamps);
  const community = new Models(daynight.lamps);
  const [world, places, bindex, details] = await Promise.all([
    loadJSON<World>('world.json'),
    loadJSON<Place[]>('places.json'),
    loadJSON<BuildingIndex>('buildings.json'),
    loadJSON<DetailsIndex>('details.json'),
    heroes.init(),
    community.init(),
  ]);

  loading.step('Terreno, ortofoto e mare');
  const terrain = new Terrain(world, renderer);
  terrain.night = daynight.night;
  await terrain.init();
  scene.add(terrain.group);
  // footprints and kicked grains on the sand beaches (sand.ts, sandfx.ts)
  const sandFx = new SandFx((x, z) => terrain.heightAt(x, z), lite);
  scene.add(sandFx.group);

  const water = createWater(daynight.sunDir, daynight.horizon, (x, z) => terrain.heightAt(x, z));
  scene.add(water.mesh);

  const buildingStream = new Buildings(bindex, buildingMaterial(daynight.night));
  const buildings = buildingStream.group;
  scene.add(buildings);

  loading.step('Muri a secco, alberi e barche');
  const walls = new Walls(details, wallMat);
  const trees = new Trees(details);
  // the ferry GB Conte at its berth by Piazza Carlo Emanuele III: decks and stairs to walk, its berth dredged, and
  // no small boats moored where it lies
  const ferry = new Ferry();
  const ferryMesh = ferry.mesh(shipMesh);
  scene.add(ferryMesh, ferry.baseGroup!);
  // the ship's own materials, with their base opacity: far offshore she fades into the haze as seen
  // from the quay and disappears (#363), while whoever is aboard, close to her, sees her solid
  const ferryMats: { mat: THREE.Material; opacity: number; transparent: boolean; depthWrite: boolean }[] = [];
  ferryMesh.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      if (!ferryMats.some((m) => m.mat === mat))
        ferryMats.push({ mat, opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite });
  });
  releaseGeometry(ferryMesh);              // built once, never read again (its decks and walls are its own data)
  // the crossing loop (#363): a pure function of the wall clock, the same for everybody; ?dev&ferry=<s>
  // starts the cycle at that second and ?ferryspeed=<n> runs it faster, for checks and screenshots
  const ferryDev = devMode && params.has('ferry') ? Number(params.get('ferry')) : null;
  const ferrySpeed = devMode && params.has('ferryspeed') ? Number(params.get('ferryspeed')) : 1;
  let ferryJump: { cycle: number; elapsed: number } | null = null;
  let ferryElapsed = 0;
  const ferryClock = (elapsed: number) => {
    ferryElapsed = elapsed;
    if (ferryJump) return ferryJump.cycle + (elapsed - ferryJump.elapsed) * ferrySpeed;
    return ferryDev !== null ? ferryDev + elapsed * ferrySpeed : Date.now() / 1000;
  };
  let ferryPose: FerryPose = ferryPoseAt(ferryClock(0));
  let ferryDeckKey = '';
  ferry.setPose(ferryPose.x, ferryPose.z, ferryPose.yaw, ferryPose.rampUp);
  const ferryWake = new FerryWake();   // foam trail and bow wave, from the same clock pose
  scene.add(ferryWake.mesh);
  ferryWake.update(ferryClock(0), ferryPose.x, ferryPose.z, daynight.night.value);
  terrain.decks.set('ferry', ferry.floors);
  terrain.colliders.set('ferry', [...ferry.walls, ...ferry.circles]);
  terrain.decks.set('ferry-base', ferry.baseFloors);          // the iron base stays on the south quay
  terrain.colliders.set('ferry-base', ferry.baseWalls);
  terrain.addBasin(ferry.basin(), -5.5, 10);
  terrain.addBasin(ferry.basinAt(BERTHS[1]), -5.5, 10);
  for (const leg of [0, 1] as const) for (const ring of routeBasins(leg)) terrain.addBasin(ring, -5.5, 18);
  // the drivable boats at their berths round the port (moorings.ts: where the survey's boats lie, stern to the quay),
  // each with a passerella to the quay; the quays' edges are walls, open where the passerellas and the ferry's ramp land
  let boatDrive: GozzoDrive | undefined;
  scene.add(quayWall());
  terrain.addBasin(quayBasin(), -5.5, 2, 1.4);
  // the salt-pan channel: carved to a 1.5 m bed under the sea surface (no orthophoto, no
  // painted boats), vertical quay walls 1 m from the road down to the water, stone sidewalk,
  // asphalt road, wooden fence and cycle path on the far bank (canale-saline.ts)
  scene.add(canalMesh());
  // upTo well over the quay: inside the channel ring the terrain is the bed, whatever
  // the DTM embankment under the bridge says (the mound across the mouth, 2026-12-18);
  // outside the ring a basin never touches ground at or over the waterline
  for (const quad of canalBasins()) terrain.addBasin(quad, CANAL.bedY, 0.5, 3.2);
  terrain.addPlanes(canalPlanes());
  terrain.decks.set('canale-saline', canalDecks());
  terrain.colliders.set('canale-saline', canalColliders());
  // the roundabout where the channel road meets Viale Osservatorio Astronomico, the bridge over
  // the channel mouth (boats and swimmers pass underneath) and the ramp down to the cycle path (rotonda.ts)
  scene.add(rotondaMesh());
  terrain.addPlanes(rotondaPlanes());
  terrain.decks.set('rotonda-canale', rotondaDecks());
  terrain.colliders.set('rotonda-canale', rotondaColliders());
  const pier = pierQuay();
  terrain.decks.set('quay-pier', pier);
  // the quays' edges over the sea, open under the passerellas lying on them (GozzoDrive: openings)
  const quayEdges = (open: Parameters<typeof cutEdges>[1]) =>
    terrain.colliders.set('quay-edges', cutEdges(QUAY_EDGES, open)
      .filter(([x0, z0, x1, z1]) => !onDamRoad((x0 + x1) / 2, (z0 + z1) / 2))   // never across the dam road
      .map(([x0, z0, x1, z1]) => ({ x0, z0, x1, z1, top: 2.45 })));   // still a wall from the quays (1.3-1.8 m), no barrier across the dam top (2.4 m)
  quayEdges([]);
  const boats = new Boats([]);
  // trawler, sailboat and speedboat by vinish.dev (CC BY 4.0), centre-console CC0: url, length, beam, deck, waterline
  const EXT: Record<Exclude<BoatType, 'gozzo'>, [string, number, number, number, number]> = {
    peschereccio: ['boats/fishing-boat.glb.b64', 11.9, 4.55, 1.5, 1.3],
    vela: ['boats/sailboat.glb.b64', 8.45, 2.8, 1.1, 1.85],
    motoscafo: ['boats/speedboat.glb.b64', 6.44, 2.3, 0.8, 0.55],
    console: ['boats/centre-console.glb.b64', 7.99, 2.57, 0.9, 0.5],
  };
  const drivable: DrivableBoat[] = MOORINGS.map((m, i) => {
    const at = { x: m.x, z: m.z, yaw: m.yaw };
    const b = m.type === 'gozzo' ? new Gozzo(at, m.quay, `gozzo-${i}`)
      : new ExternalBoat(`${m.type}-${i}`, at, ...EXT[m.type], m.quay);
    scene.add(b.group);
    terrain.decks.set(b.name, b.floors);
    terrain.colliders.set(b.name, [...b.walls, ...b.circles]);
    return b;
  });
  const gozzo = drivable.find((b) => b instanceof Gozzo)!;
  scene.add(walls.group, trees.group, boats.group);
  scene.add(heroes.group);
  scene.add(propInstances.group);           // the detailed areas' library objects, drawn instanced (instances.ts)
  // the old low-poly LiDAR trees in front of Bar Napoleone duplicate the detailed ficus row: not drawn
  const napoleoneTrees = [{ x: 3430, z: -700, r: 25 }];
  trees.setExclusions([...heroes.exclusions, ...napoleoneTrees]);
  terrain.addRaises(heroes.heroes.flatMap((h) => h.raises ?? []));
  const planes = heroes.heroes.flatMap((h) => h.planes ?? []);
  terrain.addPlanes(planes);
  setWallCuts(planes.filter((p) => p.cut));
  setDeckCuts(heroes.heroes.flatMap((h) => h.deck_cut ?? []));
  for (const h of heroes.heroes) {
    // the porphyry walls along the road; the quay face to the sea stays open (swimmers climb out). Objects (railings,
    // lamps, benches...) get their colliders from the editor, which knows where they are now
    for (const p of h.props ?? []) {
      if (p.kind === 'wall' && p.pts && p.style === 'porphyry') terrain.colliders.addLine(p.pts.map(([x, z, , t]) => [x, z, t]));
    }
    // trunks, ring benches, chains and flower beds are editable objects now
    // (#310): their colliders come from the editor and follow/remove with them
    terrain.colliders.set(`hero:${h.id}`, []);
  }
  for (const h of heroes.heroes) places.unshift({ name: h.name, x: h.x, z: h.z, y: 0, kind: 'piazza' });
  { const [x, , z] = ferry.homeSpot('quay'); places.unshift({ name: 'Traghetto GB Conte', x, z, y: 0, kind: 'traghetto', yaw: BERTHS[0].yaw }); }
  // a model that replaces a generated building hides it in the client too, until a world release rebuilds
  // the buildings without it (the published world still has the old textured building under the model)
  buildingStream.hideBoxes = community.models.flatMap(modelHideBoxes);
  heroes.hideBoxes = buildingStream.hideBoxes;   // and the hero facade-detail meshes over the same buildings
  walls.hideBoxes = [...buildingStream.hideBoxes, GUIDI_WALL_OPENING, GIUNCO_WALL_TRIM, PASSERELLA_FENCE_OPENING, CARABINIERI_FENCE_OPENING];   // model-rebuilt walls, the Guidi/Giunco openings, the passerella and Carabinieri gate fence pieces (drawn and solid)
  // a model that laid its own paving (Partenope's lungomare slab) cuts the hero ground paving under
  // it: that mesh follows the DTM and its asphalt poked through the flat slab in dark blotches.
  // The grass bank down to the cycle path cuts the old-town sanpietrini laid over its apron the
  // same way (owner 2026-12-19), so the passerella descends through grass, not cobbles
  setPavingCuts([...community.models.flatMap(modelGroundCuts), slopePavingCut()]);
  scene.add(community.group);
  if (community.treeExclusions.length) trees.setExclusions([...heroes.exclusions, ...napoleoneTrees, ...community.treeExclusions]);
  for (const m of community.models) {                                                // walls and steps of the models
    if (m.interior) continue;   // interior collision is registered only while inside (interior.ts)
    const { segments, raises, decks } = modelShapes(m);
    if (segments.length) terrain.colliders.set(`model:${m.slug}`, segments);
    if (raises.length) terrain.addRaises(raises);
    if (decks.length) terrain.decks.set(`model:${m.slug}`, decks);
  }
  const islandLamps = await loadLamps(daynight.lamps, [...heroes.exclusions, ...community.lampExclusions, ...NAPOLEONE_LAMP_EXCLUSIONS]);
  scene.add(islandLamps.group);
  // the parked cars (world/cars): loaded in the background, they appear when ready
  const fleet = new Fleet(terrain.colliders, daynight.lamps, coarse);
  fleet.ground = (x, z, y) => terrain.driveAt(x, z, y);
  scene.add(fleet.group);
  void fleet.init().catch((e) => console.warn('cars', e));
  fleet.preload(loadRaceCar().kind);         // Paolino's race car picked last, lent at a race's start (car/drive.ts raceStart)
  // object editor (E / ✎) and the warm lights of the nearest lamps
  const editor = new Editor(scene, terrain, daynight.lamps, islandLamps, coarse, trees);
  editorRef = editor;
  heroes.onBuilt = (g) => editor.register(g);
  // the furniture baked into the community models (bar sud, Napoleone,
  // Partenope...) is editable too, not just hero props and added objects
  community.onEditables = (slug, objs) => editor.registerModel(slug, objs);
  community.onDrop = (slug) => editor.unregisterModel(slug);
  editor.setColliders(terrain.colliders);
  // the terrain brush (issue #337): painted ground is shared editor state,
  // so it persists on the server and everybody sees it (paint.ts)
  const paint = new TerrainPaint(scene, terrain);
  const brush = new TerrainBrush(scene, paint, (x, z) => terrain.heightAt(x, z), coarse);
  brush.aim = () => {
    // the ground under the middle of the screen: march the camera ray until
    // it meets the terrain (painted rock included), 140 m at most
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const o = camera.position;
    let prev = 0;
    for (let d = 1; d <= 140; d += d < 20 ? 0.5 : 2) {
      const x = o.x + dir.x * d, y = o.y + dir.y * d, z = o.z + dir.z * d;
      if (y <= terrain.heightAt(x, z)) {
        let lo = prev, hi = d;
        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;
          if (o.y + dir.y * mid <= terrain.heightAt(o.x + dir.x * mid, o.z + dir.z * mid)) hi = mid; else lo = mid;
        }
        return { x: o.x + dir.x * hi, z: o.z + dir.z * hi };
      }
      prev = d;
    }
    return null;
  };
  editor.onPaint = (strokes, op) => {
    if (op?.k === 'paint') paint.applyStroke(op.s);
    else if (op?.k === 'unpaint') paint.removeStroke(op.id);
    else paint.setStrokes(strokes);
  };
  editor.attachBrush(brush);
  buildingStream.colliders = terrain.colliders;
  trees.colliders = terrain.colliders;
  walls.colliders = terrain.colliders;   // dry-stone walls, fences and hedges of the loaded chunks
  walls.decks = terrain.decks;           // quay/mole/breakwater tops are floors, not just drawings (dam.ts)
  // signs, black lamp posts and small trees fall when a car hits them (#342)
  const breakables = new Breakables(editor, trees, terrain.colliders, (x, z) => terrain.heightAt(x, z));
  scene.add(breakables.group);
  breakables.onFallen = (f) => sync?.knocked(f);
  breakables.onRestored = (key) => sync?.restored(key);
  terrain.decks.set('diga-rampe', damRamps());   // graded access from the town quay onto the dam top
  // the others see the player once in the game (Entra), under the name confirmed on the start screen
  let entered = params.has('nointro');
  const sync = syncUrl && syncUrl !== 'off'
    ? new Sync(syncUrlForRoom(syncUrl, roomChoice), () => (entered ? startScreen.profile?.name ?? '' : ''), Editor.deviceId, officialSync) : undefined;
  syncCreated = !!sync;
  let peaceful = false;
  try { peaceful = localStorage.getItem('sanpietro-peaceful') === '1'; } catch { /* private mode */ }
  // the zombie house rules (zombies/rules.ts): no NPCs, no free-fly, no peaceful while the horde lasts
  const zombieRules = new ZombieRules();
  const ruleToast = document.createElement('div');
  ruleToast.id = 'zm-rules-toast'; ruleToast.hidden = true;
  document.body.appendChild(ruleToast);
  let ruleToastT = 0, ruleSaidAt = -1e9;
  const ruleSay = (msg: string) => {
    if (performance.now() - ruleSaidAt < 3000) return;   // no spam from a held/repeated key
    ruleSaidAt = performance.now();
    ruleToast.textContent = msg; ruleToast.hidden = false;
    clearTimeout(ruleToastT); ruleToastT = window.setTimeout(() => { ruleToast.hidden = true; }, 2600);
    chat?.add(msg);
  };
  if (sync) {
    sync.peaceful = peaceful;
    sync.onWelcome = (room) => {
      if (roomChoice && room !== roomChoice) serverSay('Questo server non supporta ancora i server privati: sei sul globale');
      else if (room) serverSay(`Server privato ${showRoomCode(room)}: Y cambia l'orario per tutti`);
    };
  }
  if (sync) editor.connect(sync);
  editor.anchor = () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z,
    heading: character.enabled && character.thirdPerson && !player.fly ? character.heading : player.yaw });
  const lampLights = new LampLights(coarse ? 4 : 6, daynight.lamps);
  scene.add(lampLights.group);
  const faro = places.find((p) => p.kind === 'faro');
  if (faro) daynight.addLighthouse(faro.x, terrain.heightAt(faro.x, faro.z) + 26, faro.z);

  // ?near=R (tests and screenshots on slow machines): only what is within about R m of the start is loaded and drawn
  const near = Number(params.get('near')) || 0;
  if (near > 0) {
    terrain.radius = Math.max(2 * near, 300);
    Buildings.RADIUS = 800;                               // building chunks are 1 km: their centre can be 700 m away
    Heroes.LOAD = near; Heroes.DROP = 1.5 * near;
    Models.LOAD = near;
    walls.radius = 2 * near;
    trees.near = Math.min(trees.near, near); trees.far = trees.loadRadius = 2 * near; trees.shrubFar = near;
    camera.far = Math.max(4 * near, 1000);
    sky.scale.setScalar(0.9 * camera.far);               // the sky dome inside the shorter view
    camera.updateProjectionMatrix();
  }
  // the human walker is not stopped by the quay-edge walls (owner 2026-12-17: walking to the
  // edge of the quay he must fall in and swim, not block against an invisible wall): those
  // walls stay for the NPCs and the cars, which must not wander/drive into the sea
  const playerGround = {
    heightAt: (x: number, z: number) => terrain.heightAt(x, z),
    floorAt: (x: number, z: number, feet: number) => terrain.floorAt(x, z, feet),
    topAt: (x: number, z: number) => terrain.topAt(x, z),
    collide: (x: number, z: number, feet: number, px: number, pz: number) =>
      terrain.collide(x, z, feet, px, pz, 0.3, (k) => k === 'quay-edges'),
    ray: (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number) => terrain.ray(x0, z0, y0, x1, z1, y1),
  };
  const player = new Player(camera, playerGround, canvas);
  player.flyLocked = () => !zombieRules.canFly() || !!mission2Ref?.active || !!flamingoRef?.carrying;   // no free flight during mission 2
  player.onFlyRefused = () => ruleSay(flyRefusedText({ zombies: !zombieRules.canFly(), mission2: !!mission2Ref?.active, flamingo: !!flamingoRef?.carrying }));
  player.seaAt = (x, z) => water.heightAt(x, z);       // swimmers ride the swell
  // start: one of the five spawn points in Carloforte (combat.ts), at random among those with nobody near (or
  // ?x=&z=&yaw= for tests)
  const start = SPAWNS[pickSpawn([...(sync?.players.values() ?? [])].filter((p) => p.x !== undefined && !p.dead) as { x: number; z: number }[])];
  // where you left off last time on this device (unless ?x=&z= says otherwise)
  let saved: { x: number; z: number; yaw: number; pitch: number } | null = null;
  try { saved = JSON.parse(localStorage.getItem('sanpietro-last-pos') ?? 'null'); } catch { /* private mode */ }
  if (saved && (!Number.isFinite(saved.x) || !Number.isFinite(saved.z))) saved = null;
  const sx = Number(params.get('x') ?? saved?.x ?? start.x);
  const sz = Number(params.get('z') ?? saved?.z ?? start.z);
  terrain.update(sx, sz);
  walls.update(sx, sz);
  if (params.has('fly')) player.fly = true;
  // ?y= absolute height, ?above= metres above the ground (used by the contribution tools)
  const sy = params.has('y') ? Number(params.get('y')) : params.has('above') ? terrain.heightAt(sx, sz) + Number(params.get('above')) : undefined;
  player.place(sx, sz, Number(params.get('yaw') ?? saved?.yaw ?? (params.has('x') ? 1.9 : start.yaw)), sy);
  player.pitch = Number(params.get('pitch') ?? saved?.pitch ?? 0);
  // remember where you are, so closing and reopening the game brings you back to the same spot
  const savePos = () => {
    try {
      localStorage.setItem('sanpietro-last-pos', JSON.stringify(
        { x: Math.round(player.pos.x * 10) / 10, z: Math.round(player.pos.z * 10) / 10,
          yaw: Math.round(player.yaw * 1000) / 1000, pitch: Math.round(player.pitch * 1000) / 1000 }));
    } catch { /* private mode */ }
  };
  setInterval(savePos, 2000);
  addEventListener('pagehide', savePos);
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePos(); });
  // third-person character (GTA-style); ?fp starts in first person
  const character = new Character(player, camera, terrain);
  scene.add(character.root);
  if (params.has('fp')) character.thirdPerson = false;
  // the character confirmed on the start screen (with ?nointro, the one of this device, or the first)
  let wornId: string | undefined;
  wear = () => {
    if (!wanted || wanted === wornId) return;
    const c = characterById(wornId = wanted);
    // #308: enter wearing the light character; the HD one (several MB on
    // desktop) loads behind and swaps in when it arrives
    const w: Promise<unknown> = wearing = character.load(characterUrl(c.lite)).then((ok) => {
      if (ok && !lite) void character.load(modelOf(c.id));
      return ok;
    });
    worn = false;
    readyToEnter();
    void w.then(() => { if (w === wearing) { worn = true; readyToEnter(); } });
  };
  wear();
  // what is visible from the start point first; the rest streams in while playing (frame loop)
  loading.step('Edifici, piazze e personaggi intorno a te');
  const groundAt = () => player.pos.y - terrain.heightAt(player.pos.x, player.pos.z);
  const viewOf = () => ({ x: -Math.sin(player.yaw), z: -Math.cos(player.yaw) });
  // #308: enter with only the spawn's surroundings — its building chunk, the
  // hero areas and models within a short walk. Everything else streams in
  // behind the player through the queues (frame loop), nearest/in-view
  // first; colliders for all of it are already registered from the indexes,
  // so nothing invisible can be walked through while it arrives.
  // ?near= already caps the radii for screenshots: then wait for all of it.
  const nearOnly = near > 0;
  await Promise.all([
    buildingStream.update(player.pos.x, player.pos.z, groundAt(), viewOf(), nearOnly ? undefined : 750),
    heroes.update(player.pos.x, player.pos.z, camera, nearOnly ? Heroes.LOAD : 170, viewOf()),
    community.update(player.pos.x, player.pos.z, nearOnly ? Models.LOAD : 100, viewOf()),
  ]);
  // ask for the rest now; it arrives in the background while playing
  if (!nearOnly) {
    void buildingStream.update(player.pos.x, player.pos.z, groundAt(), viewOf());
    void heroes.update(player.pos.x, player.pos.z, camera, Heroes.LOAD, viewOf());
    void community.update(player.pos.x, player.pos.z, Models.LOAD, viewOf());
  }
  // discreet background-loading pill (#308): how much of the island around
  // the player is still arriving; gone once the queues drain
  const streamPill = document.createElement('div');
  streamPill.id = 'stream-pill';
  streamPill.hidden = true;
  document.body.appendChild(streamPill);
  const streamTotal = () => buildingStream.queue.done + buildingStream.queue.pending
    + heroes.queue.done + heroes.queue.pending + community.queue.done + community.queue.pending;
  const streamPending = () => buildingStream.queue.pending + heroes.queue.pending
    + community.queue.pending + terrain.pending;

  // HUD, places menu
  const hud = $('hud');
  const placeEl = $('place');
  const clockEl = $<HTMLButtonElement>('clock');
  const clockIconEl = $('clock-icon');
  const clockTimeEl = $('clock-time');
  const pause = $('pause');
  const menu = $('places');
  // the big map (M, a click on the minimap, 🗺 on phones), with the places list beside it
  const orthoTiles = new OrthoTiles(world);
  const bigmap = new BigMap(orthoTiles);
  const playersEl = document.createElement('section');
  playersEl.id = 'players';
  bigmap.panel.append(playersEl, menu);
  const heading = () => (character.enabled && character.thirdPerson && !player.fly ? character.heading : player.yaw);
  hud.hidden = !params.has('hud');
  // the FPS counter (fps.ts): on by default, P or the FPS button on phones turns it off, remembered
  const fpsCounter = new FpsCounter($('fps'), localStorage, !isTouch());   // off by default on a phone
  const toggleFps = () => {
    const on = fpsCounter.toggle();
    const b = document.getElementById('t-fps');
    if (b) b.textContent = on ? 'FPS Contatore FPS: sì' : 'FPS Contatore FPS: no';
    b?.classList.toggle('active', on);
    b?.setAttribute('aria-pressed', String(on));
    return on;
  };
  const touch = isTouch();
  // (refused without a click or a key, e.g. after Esc: the pause card stays, a click locks)
  const lock = (): Promise<boolean> => touch ? Promise.resolve(false)
    : Promise.resolve(canvas.requestPointerLock()).then(() => true, () => false);
  loading.done();
  islandReady = true;
  readyToEnter();
  startScreen.onEnter = () => {
    if (entered) return;
    entered = true;
    enteredGame = true;
    startScreen.enter();
    serverBar.hide();
    sync?.hello();                                          // now the others see the player come in
    showMe();
    gunAudio.resume();
    drive?.audio.resume();
    if (touch) enterLandscape(); else lock();
  };
  if (params.has('nointro')) startScreen.hide();
  // the pause card (Esc on desktop): the player's name and character, the keys; to change them, leave the game
  const showMe = () => {
    const p = startScreen.profile;
    if (!p) return;
    const c = characterById(p.character);
    $('p-me').innerHTML = `<img src="${characterThumb(c)}" alt=""> <span><b></b><small>${c.name}</small></span>`;
    $('p-me').querySelector('b')!.textContent = p.name;
  };
  const keys = document.getElementById('keys') as HTMLTemplateElement | null;
  if (keys) {
    $('p-keys').appendChild(keys.content.cloneNode(true));
    // the controller, wheel and server key groups belong to their own tabs, not to Comandi
    for (const group of [...$('p-keys').querySelectorAll<HTMLElement>('[data-move]')]) {
      $(group.dataset.move === 'pad' ? 'p-pad-keys' : 'p-server-note').appendChild(group);
    }
  }
  const pauseMenu = setupPauseMenu(pause);
  // Aggiornamenti: the whole update history, desktop only; on touch the tab does not exist
  if (touch) pauseMenu.setVisible('updates', false);
  else renderUpdates($('p-updates'));
  // Only an explicit way back into the game resumes it (Continua, ✕, a click outside the panel):
  // clicks inside the panel belong to its tabs and controls, never to the pointer lock.
  pause.addEventListener('click', (e) => { const el = e.target as HTMLElement;
    const resume = el === pause || el.id === 'p-close' || !!el.closest('#p-continue');
    if (!resume) return;
    if (touch) { pause.hidden = true; return; }   // ⚙ settings, closed by ✕, Continua or outside
    gunAudio.resume(); drive?.audio.resume(); lock(); });
  $('p-home').addEventListener('click', () => { askStartScreen(); location.reload(); });
  const pauseTitle = pause.querySelector('h1')!;
  document.addEventListener('pointerlockchange', () => {
    // the pointer locked again while writing (a click back into the game) is stopping
    // writing, like Escape: cancel the chat instead of leaving it open over a locked pointer
    if (document.pointerLockElement && chat?.open) chat.cancel();
    // the pointer locked again while Paolino's panel is up (a click back into the game)
    // closes the panel instead of leaving the races unclickable over a locked pointer
    if (document.pointerLockElement && raceRef?.panelOpen) raceRef.closePanel();
    // the pointer locked again while the object inventory is up closes it, like Paolino's panel
    if (document.pointerLockElement && editorRef?.inventoryOpen) editorRef.closeInventory(false);
    // the chat releases the pointer to let the player type, and Paolino's panel to click a
    // race: neither is a pause, and the pause card would cover the field / the races
    pause.hidden = !entered || !!document.pointerLockElement || !menu.hidden || !!chat?.open || !!raceRef?.dialogOpen || !!flyRef?.dialogOpen || !!mission2Ref?.dialogOpen || !!flamingoRef?.dialogOpen || !!zombieRef?.dialogOpen || !!editorRef?.inventoryOpen;
    // Escape in a race lands on the Gara tab: its actions used to be HUD icons the locked
    // pointer could never click, and this card hid them anyway
    if (!pause.hidden) { if (raceRef?.active || flyRef?.active) pauseMenu.show('race'); renderPause(); }
    if (document.pointerLockElement) pauseTitle.textContent = 'Pausa';
  });
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  menu.innerHTML = '<h2>Luoghi</h2><p class="nav-help">🧭 Tocca un punto sulla mappa, o 📍 accanto a un luogo, per impostare la destinazione del navigatore. Il nome teletrasporta, come sempre.</p><button type="button" class="nav-cancel-map" data-nav-cancel="1" hidden></button><input id="q" placeholder="Cerca…" autocomplete="off">' +
    places.map((p, i) => `<div class="place-row"><button data-i="${i}">${esc(p.name)} <small>${esc(p.kind ?? '')}</small></button><button data-nav="${i}" class="place-nav" title="Imposta come destinazione" aria-label="Imposta ${esc(p.name)} come destinazione">📍</button></div>`).join('');
  const q = menu.querySelector<HTMLInputElement>('#q')!;
  q.addEventListener('input', () => {
    const term = q.value.toLowerCase();
    menu.querySelectorAll<HTMLElement>('.place-row').forEach((r) => { r.hidden = !r.textContent!.toLowerCase().includes(term); });
  });
  // cancelling must be clickable where the mouse is free: on desktop the panel buttons are
  // unreachable while the pointer is locked, so the map offers it whenever a destination is set
  const navCancelBtn = menu.querySelector<HTMLButtonElement>('.nav-cancel-map')!;
  const refreshNavCancel = () => {
    const label = mapNavCancelLabel(nav?.destination);
    navCancelBtn.hidden = !label;
    navCancelBtn.textContent = label ?? '';
  };
  let cancelEmote: (standUp?: boolean) => void = () => {};
  const teleport = (p: Place) => {
    cancelEmote(false);
    // buildings: stand 30 m south of them, looking north; other places: on the spot
    const dz = p.kind === 'edificio' ? 30 : 0;
    terrain.update(p.x, p.z + dz);
    player.place(p.x, p.z + dz, p.yaw ?? 0);
  };
  menu.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.navCancel !== undefined) {
      // stay on the map: the route line and this button disappear, a new destination can be
      // picked straight away, and closing the map returns to the game as usual
      nav?.cancel();
      refreshNavCancel();
      return;
    }
    if (b.dataset.nav !== undefined) {
      const p = places[Number(b.dataset.nav)];
      void nav?.setDestination(p.x, p.z, p.name);
      closeMap();
      return;
    }
    teleport(places[Number(b.dataset.i)]);
    closeMap();
  });
  // the real players online, in the map's side panel: who, how far, Raggiungi (teleport just behind them).
  // NPC companions are not players (#312): no rows here, no Raggiungi, and they never count as online.
  const renderPlayers = () => {
    const list = onlinePlayers(sync ? [...sync.players.values()] : []);
    const dist = (p: (typeof list)[number]) => p.x === undefined || p.z === undefined ? Infinity
      : Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
    list.sort((a, b) => dist(a) - dist(b));
    const server = roomChoice ? `🔒 Privato ${showRoomCode(roomChoice)}` : '🌍 Globale';
    playersEl.innerHTML = `<h2>Giocatori online (${onlinePlayerCount(list, !!sync?.connected)})</h2><p class="srv">${server}${sync && !sync.connected ? ' · connessione…' : ''}</p>` +
      (!sync ? '<p class="none">Multiplayer non attivo</p>'
        : list.map((p) => {
            const d = dist(p);
            const can = Number.isFinite(d) && !p.dead && !drive?.busy;
            return `<div class="prow"><span class="dot" style="background:${playerColor(p.id)}">${esc(initials(p.name))}</span>` +
              `<span class="pname">${esc(p.name)}${p.peace ? ' 🕊' : ''}${p.dead ? ' 💀' : ''}</span>` +
              `<span class="pdist">${Number.isFinite(d) ? formatDistance(d) : '…'}</span>` +
              `<button type="button" class="pmute${audioSettings.isPlayerMuted(p.name) ? ' on' : ''}" data-mute-player="${esc(p.name)}" title="${audioSettings.isPlayerMuted(p.name) ? 'Riattiva la voce di' : 'Silenzia la voce di'} ${esc(p.name)}" aria-label="${audioSettings.isPlayerMuted(p.name) ? 'Riattiva la voce di' : 'Silenzia la voce di'} ${esc(p.name)}" aria-pressed="${audioSettings.isPlayerMuted(p.name)}">${audioSettings.isPlayerMuted(p.name) ? '🔇' : '🔊'}</button>` +
              `<button type="button" data-player="${esc(p.id)}" ${can ? '' : 'disabled'}>Raggiungi</button></div>`;
          }).join(''));
  };
  playersEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    // silence one player's voice only (issue #361): listening only, they still hear us
    if (b?.dataset.mutePlayer) {
      const muted = audioSettings.togglePlayerMuted(b.dataset.mutePlayer);
      chat?.add(muted ? `🔇 Voce di ${b.dataset.mutePlayer} silenziata (solo per te)` : `🔊 Voce di ${b.dataset.mutePlayer} riattivata`);
      renderPlayers();
      return;
    }
    const p = b?.dataset.player ? sync?.players.get(b.dataset.player) : undefined;
    if (!p || p.x === undefined || p.z === undefined || p.dead) return;
    const h = p.h ?? 0;
    teleport({ name: p.name, x: p.x + Math.sin(h) * 3, z: p.z + Math.cos(h) * 3, y: 0, yaw: h });
    closeMap();
    chat?.add(`Sei da ${p.name}`);
  });
  // a tap on the big map sets the destination there (named after the nearest place, when close)
  bigmap.onPick = (x, z) => {
    let name = 'Punto sulla mappa', bd = 150 * 150;
    for (const p of places) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; name = p.name; }
    }
    void nav?.setDestination(x, z, name);
    closeMap();
  };
  // open: the cursor is freed to move and zoom the map; closed: back in the game (the pause card if the pointer
  // cannot be locked at once, as after Esc)
  const openMap = () => {
    if (!entered || bigmap.isOpen) return;
    bigmap.open(player.pos.x, player.pos.z, heading());
    renderPlayers();
    refreshNavCancel();
    menu.hidden = false;
    if (!touch) document.exitPointerLock();
    pause.hidden = true; q.value = ''; q.dispatchEvent(new Event('input'));
  };
  const closeMap = () => {
    if (!bigmap.isOpen) return;
    bigmap.close();
    menu.hidden = true;
    if (!touch) pause.hidden = false;
    lock();
  };
  bigmap.onClose = closeMap;
  const toggleMenu = () => (bigmap.isOpen ? closeMap() : openMap());
  // time of day, shared: the cycle, or the hour fixed by the admin (button ☀ on phones, key Y on desktop).
  // On top of it, each player's own choice (time-mode.ts): the 🌓/☀️/🌙 symbol beside the HUD clock, or key O,
  // cycles shared cycle -> day -> night for this device only, remembered between sessions.
  const modes: [string, number | null][] = [['Giorno (11:00)', 11], ['Tramonto (18:00)', 18], ['Notte (22:00)', 22], ['Ciclo (1 h giorno, 1 h notte)', null]];
  let mode = -1;
  let sharedHours: number | null = clockStart.hours ?? null;   // null: the shared cycle
  let sharedSpeed = params.has('speed') ? Number(params.get('speed')) : 1;
  // ?dev with ?time=/?speed= is for testing: it wins over the remembered choice for this visit
  let timePref: TimePreference = devMode && (params.has('time') || params.has('speed')) ? 'auto' : loadTimePreference();
  let timeBlend = false;   // easing toward the chosen hour (a short sunset/dawn, not a jump)
  const marks = sunMarks();
  const sharedTarget = () => sharedHours ?? cycleAt(Date.now(), marks).hours;
  const applyShared = () => {
    if (sharedHours === null) daynight.cycle = true;
    else { daynight.cycle = false; daynight.setHours(sharedHours); daynight.speed = sharedSpeed; }
  };
  const applyTimePref = (instant = false) => {
    const h = inPrivate() ? null : preferenceHours(timePref);
    if (h === null && instant) { timeBlend = false; applyShared(); return; }
    daynight.cycle = false; daynight.speed = 0;
    if (instant && h !== null) { daynight.setHours(h); timeBlend = false; }
    else timeBlend = true;
  };
  const inPrivate = () => roomChoice !== null;
  const showTimePref = () => {
    if (inPrivate()) {
      clockIconEl.textContent = sharedHours === null ? '🌓' : sharedHours >= 20 || sharedHours < 6 ? '🌙' : '☀️';
      clockEl.title = 'Ora del server privato: tocca per cambiarla per tutti (ciclo, giorno, tramonto, notte)';
      clockEl.setAttribute('aria-label', clockEl.title);
      return;
    }
    const { icon, label } = TIME_MODES[timePref];
    const next = TIME_MODES[nextTimePreference(timePref)].label.toLowerCase();
    clockIconEl.textContent = icon;
    clockEl.title = `Ora per te: ${label.toLowerCase()}. Tocca per ${next}`;
    clockEl.setAttribute('aria-label', `Ora per te: ${label}. Tocca per ${next}. Cambia solo la tua vista`);
  };
  const dayNightBtn = document.createElement('button');
  dayNightBtn.id = 'p-daynight'; dayNightBtn.type = 'button';
  const showDayNightBtn = () => {
    dayNightBtn.textContent = inPrivate() ? `${clockIconEl.textContent} Ora per tutti` : `${TIME_MODES[timePref].icon} Ora per te: ${TIME_MODES[timePref].label}`;
  };
  const toggleTimePref = () => {
    if (inPrivate()) { chat?.add(`Ora per tutti: ${cycleTime()}`); return; }
    timePref = nextTimePreference(timePref);
    storeTimePreference(timePref);
    showTimePref();
    applyTimePref();
    chat?.add(`Ora per te: ${TIME_MODES[timePref].label} (solo per te)`);
  };
  clockEl.addEventListener('click', (e) => { toggleTimePref(); (e.currentTarget as HTMLButtonElement).blur(); });
  dayNightBtn.addEventListener('touchend', (e) => { e.preventDefault(); toggleTimePref(); showDayNightBtn(); });
  showDayNightBtn();
  showTimePref();
  applyTimePref(true);
  const setSharedTime = (h: number | null, speed = 0) => {
    sharedHours = h; sharedSpeed = speed;
    if ((timePref === 'auto' || inPrivate()) && !timeBlend) applyShared();
    showTimePref();
  };
  const cycleTime = () => {
    mode = (mode + 1) % modes.length;
    const [label, h] = modes[mode];
    if (sync && !devMode) sync.setTime(h === null ? 'real' : 'fixed', h ?? undefined);   // for everybody (admin)
    else setSharedTime(h);
    return label;
  };
  // the shared time of day comes from the server: the cycle, or the hour fixed by the admin
  if (sync && !devMode) {
    sync.onTime = (m, h) => setSharedTime(m === 'fixed' && h !== undefined ? h : null);
    sync.onTime(sync.time.mode, sync.time.hours);
  }
  // only the admin (or ?dev) changes the shared time: key Y, ☀ on phones. Everybody changes their own: key O, the clock symbol
  const canSetTime = () => devMode || !!sync?.admin || inPrivate();
  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.repeat) return;
    if (e.code === 'KeyY' && canSetTime()) chat?.add(`Ora per tutti: ${cycleTime()}`);
    else if (e.code === 'KeyO') toggleTimePref();
  });
  if (touch) {
    setupTouch(player, canvas, toggleMenu, (() => (canSetTime() ? cycleTime() : '')) as () => string,
      () => character.toggleView(), { toggle: toggleFps, enabled: fpsCounter.enabled },
      () => { pauseTitle.textContent = 'Impostazioni'; pause.hidden = false; renderPause(); showDayNightBtn(); });
    // the rest of the old top row goes into ⚙ too: day/night, the clock (display-only on phones: off the screen, the
    // time is in the card) and the object editor's ✎, which closes the card when it opens the editor
    toSettings(dayNightBtn);
    toSettings(clockEl);
    const editBtn = document.getElementById('t-edit') as HTMLButtonElement | null;
    if (editBtn) { toSettings(editBtn, '✎ Modifica oggetti'); editBtn.addEventListener('touchend', () => { pause.hidden = true; }); }
    const flyBtn = document.getElementById('t-fly');
    flyBtn?.addEventListener('touchend', () => { pause.hidden = true; });   // flying starts at once, card away
  }
  const showAdmin = () => { const b = document.getElementById('t-time'); if (b && canSetTime()) b.hidden = false; };
  showAdmin();
  if (sync) sync.onAdmin = () => { showAdmin(); chat?.add('Sei l’admin: Y (☀ nelle impostazioni sul telefono) cambia giorno e notte per tutti'); };
  showAdmin();   // in a private server the ☀ button is everybody's

  // multiplayer: the other players, what they carry, the chat
  const others = new RemotePlayers();
  others.useCars(fleet, daynight.lamps);
  // remote engines start on the first gesture, like every other sound (issue #314)
  addEventListener('pointerdown', () => others.engines.resume());
  addEventListener('keydown', () => others.engines.resume());
  scene.add(others.group);
  // the NPCs (npc.ts): Paolino in front of the ferry, the same for everybody; solid, like a person standing there
  const npcs = new Npcs(ferry, (x, z) => terrain.heightAt(x, z));
  scene.add(npcs.group);
  // the young man leaning from the upper-left balcony of Via Caprera 51a, rifle towards the street
  const balconyGuy = new CapreraBalconyGuy();
  balconyGuy.bake();
  scene.add(balconyGuy.group);
  // the young man leaning on the door of Via Garibaldi 27, hands in his pockets
  const garibaldiGuy = new Garibaldi27Guy();
  garibaldiGuy.bake();
  scene.add(garibaldiGuy.group);
  // Muse, the free mixed NPC (musenpc.ts): strolls while somebody is online, obeys chat
  // commands at once, and forwards what it cannot parse to the server inbox for Andrea's Muse
  const companions = NPC_PERSONAS.map((persona) => new MuseNpc((x, z) => terrain.heightAt(x, z), persona,
    (x, z, px, pz) => terrain.collide(x, z, terrain.heightAt(px, pz), px, pz, 0.45, (k) => k.startsWith('npc:'))));
  const muse = companions[0];
  for (const c of companions) c.brain.seatAvailable = (bar) => {
    if (!editor.objectIntactAt(bar.table[0], bar.table[1])
      || !bar.chairs.every(([x, z]) => editor.objectIntactAt(x, z))) return false;
    // occupied (#356): a player (local or remote) seated on one of the pair's
    // chairs, or another pair already heading for this same table. The incumbent
    // pair is never evicted by the check itself.
    const onChair = (x: number, z: number) => bar.chairs.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 0.5);
    if (player.seated && onChair(player.pos.x, player.pos.z)) return false;
    for (const p of sync?.players.values() ?? [])
      if (p.e === EMOTES.sit && p.x !== undefined && p.z !== undefined && onChair(p.x, p.z)) return false;
    const incumbent = c.brain.mode === 'bar' && c.brain.bar?.id === bar.id
      && Math.hypot(c.brain.bar.table[0] - bar.table[0], c.brain.bar.table[1] - bar.table[1]) < 0.1;
    if (!incumbent && companions.some((o) => o !== c && o.brain.mode === 'bar' && o.brain.bar?.id === bar.id
      && o.brain.barPartner !== c.persona.id
      && Math.hypot(o.brain.bar.table[0] - bar.table[0], o.brain.bar.table[1] - bar.table[1]) < 0.1)) return false;
    return true;
  };
  for (const c of companions) scene.add(c.root);
  // the Carabinieri patrol (#349): one officer, no name, liveried car, the giro
  // walls-barracks-Porta Leone-lungomare-Peglia and back; host-simulated and
  // shared like the companions, but never a companion: no bar, mission, chat
  // commands, online list or map marker
  const patrolNpc = new MuseNpc((x, z) => terrain.heightAt(x, z), PATROL_PERSONA,
    (x, z, px, pz) => terrain.collide(x, z, terrain.heightAt(px, pz), px, pz, 0.45, (k) => k.startsWith('npc:')), true);
  scene.add(patrolNpc.root);
  const patrol = new Patrol(patrolNpc.brain);
  const allNpcs = [...companions, patrolNpc];
  let applyArrest: () => void = () => {};
  let patrolArrestSeen = 0, patrolSaySeen = 0;
  patrol.onSay = (text) => { patrolNpc.say(text); chat?.add(text, 'Carabinieri'); };
  patrol.onArrest = (id) => { if (!sync || id === sync.id || id === 'local') applyArrest(); };
  patrol.onRestore = () => patrolNpc.resetRideDamage();
  const npcById = (id: string) => allNpcs.find((c) => c.persona.id === id) ?? muse;
  // shared NPCs (#338): the server elects one client per room as NPC host; only the
  // host steps the companion brains and broadcasts their state, everybody else
  // renders the replicas. No host named (offline, or an older server): simulate
  // locally exactly as before, so nothing breaks until the deploy lands.
  const npcReplicas = allNpcs.map((c) => new NpcReplica(c.brain));
  let npcSnapT = 0, npcSnapKey = '';
  const npcAuthority = () => !sync?.connected || !sync.npcShared || sync.npcHost === sync.id;
  /** a companion line generated by whoever simulates her: everybody's chat, not only ours */
  const npcChat = (text: string, c: MuseNpc) => {
    chat?.add(text, c.persona.name);
    if (sync?.connected && sync.npcHost === sync.id) sync.npcSay(c.persona.id, text);
  };
  if (sync) {
    sync.onNpcHost = () => { npcSnapT = 0; };   // handover: the new host broadcasts at once
    // a background tab stops simulating (rAF pauses): hand the companions to
    // somebody visible at once, and offer ourselves again when we come back
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) sync.npcResign();
      else sync.hello();
    });
    setInterval(() => { if (!document.hidden && sync.npcShared && sync.npcHost !== sync.id) sync.npcCap(); }, 3000);
    sync.onNpcs = (list, host, patrolState) => {
      if (host === sync.id || host !== sync.npcHost) return;
      list.forEach((st, i) => { if (st) npcReplicas[i].apply(st); });
      if (patrolState) {
        npcReplicas[companions.length].apply(patrolState.npc);
        const ps = patrolState.patrol;
        if (ps.saySeq > patrolSaySeen) { patrolSaySeen = ps.saySeq; if (ps.sayText) { patrolNpc.say(ps.sayText); chat?.add(ps.sayText, 'Carabinieri'); } }
        // arrested by the host's officer: our own client applies it, once
        if (ps.arrestSeq > patrolArrestSeen) {
          patrolArrestSeen = ps.arrestSeq;
          if (ps.arrestTarget === sync.id) applyArrest();
        }
      }
    };
    sync.onNpcSay = (npc, text) => chat?.add(text, npcById(npc).persona.name);
  }
  // mission companions (#313): a mission reserves the real roaming companion (never a
  // spawned copy) through the server, so two players cannot take the same one and
  // everybody sees her come, take part, and afterwards resume her routine where she
  // stands. Offline (or a server too old to answer) the reservation is local.
  const missionOwnerId = () => sync?.id || 'local';
  // Where the host walks a mission companion to: a spot in FRONT of the owner,
  // anchored until the owner actually moves (anchoredFrontSpot). Targeting the
  // owner's exact position every frame made her orbit them for ever — personal
  // space pushes her off the target, she never reaches the dialogue spot, and
  // the mission is never proposed (Andrea, phone: "l'npc mi gira intorno").
  const missionSpots = new Map<string, AnchoredSpot>();
  const missionSafeSpot = (x: number, z: number) => {
    const y = terrain.heightAt(x, z);
    if (y < 0.4) return null;
    const [cx, cz] = terrain.collide(x, z, y, x, z, 0.45, (k) => k.startsWith('npc:'));
    return Math.hypot(cx - x, cz - z) < 0.35 ? { x, z } : null;
  };
  const missionSpotFor = (npcId: string, at: { x: number; z: number; yaw: number }) => {
    const next = anchoredFrontSpot(missionSpots.get(npcId) ?? null, at, missionSafeSpot);
    if (next) missionSpots.set(npcId, next);
    return next?.spot ?? null;
  };
  const applyMissionReserve = (npc: MissionNpc, owner: string, spot: { x: number; z: number }): boolean => {
    if (!npcAuthority()) return true;   // the host walks her over; her state arrives by snapshot (#338)
    const partner = npc.brain.reserveMission(owner, spot.x, spot.z);
    if (partner === null) return false;
    if (partner) companions.find((c) => c.persona.id === partner)?.brain.leaveBarPair();
    return true;
  };
  const missionPending = new Map<string, { resolve: (ok: boolean) => void; timer: ReturnType<typeof setTimeout>; spot: { x: number; z: number } }>();
  const reserveMissionNpc = (mission: string) => (npc: MissionNpc, spot: { x: number; z: number }): Promise<boolean> => {
    const owner = missionOwnerId();
    if (npc.brain.missionOwner === owner) {   // renewal: extend the lease, move the target
      if (npcAuthority()) npc.brain.missionTo(spot.x, spot.z);
      sync?.missionNpc(npc.persona.id, 'reserve', mission);
      return Promise.resolve(true);
    }
    if (!sync?.connected) return Promise.resolve(applyMissionReserve(npc, owner, spot));
    sync.missionNpc(npc.persona.id, 'reserve', mission);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {   // a server without #313 yet: reserve locally so the mission still works
        missionPending.delete(npc.persona.id);
        resolve(applyMissionReserve(npc, owner, spot));
      }, 2500);
      missionPending.set(npc.persona.id, { resolve, timer, spot });
    });
  };
  const releaseMissionNpc = (mission: string) => (npc: MissionNpc) => {
    missionSpots.delete(npc.persona.id);
    sync?.missionNpc(npc.persona.id, 'release', mission);
    if (npcAuthority()) npc.brain.releaseMission(missionOwnerId());
  };
  if (sync) sync.onMissionNpc = (m) => {
    if ((typeof m.room === 'string' ? m.room : null) !== sync.room) return;   // another island
    const applyRemote = (npcId: string, owner: string) => {
      const npc = companions.find((c) => c.persona.id === npcId);
      if (!npc || owner === missionOwnerId()) return;
      const at = sync.players.get(owner);
      const spot = at?.x !== undefined && at.z !== undefined
        ? missionSpotFor(npcId, { x: at.x, z: at.z, yaw: at.h ?? 0 }) : null;
      applyMissionReserve(npc, owner, spot ?? { x: npc.brain.x, z: npc.brain.z });
    };
    if (m.act === 'list' && Array.isArray(m.list)) {
      for (const r of m.list as { npc?: unknown; owner?: unknown }[])
        if (typeof r.npc === 'string' && typeof r.owner === 'string') applyRemote(r.npc, r.owner);
      return;
    }
    if (typeof m.npc !== 'string' || typeof m.owner !== 'string') return;
    if (m.act === 'granted') {
      if (m.owner === missionOwnerId()) {
        const pending = missionPending.get(m.npc);
        if (pending) {
          missionPending.delete(m.npc); clearTimeout(pending.timer);
          pending.resolve(applyMissionReserve(npcById(m.npc), m.owner, pending.spot));
        }
      } else applyRemote(m.npc, m.owner);
    } else if (m.act === 'denied' && m.owner === missionOwnerId()) {
      const pending = missionPending.get(m.npc);
      if (pending) { missionPending.delete(m.npc); clearTimeout(pending.timer); pending.resolve(false); }
    } else if (m.act === 'released') {
      if (npcAuthority()) companions.find((c) => c.persona.id === m.npc)?.brain.releaseMission(m.owner);
    }
  };
  // off-script questions: silence, then a thinking line, then the inbox answer (musenpc.ts)
  const thinking = new Map(companions.map((c) => [c.persona.id,
    new NpcThinking(c.persona.id, (text) => chat?.add(text, c.persona.name))]));
  const huntMine = new Map<string, boolean>(), shotT = new Map<string, number>();
  const preyOf = (npc: MuseNpc) => {
    if (!npc.brain.prey) return null;
    if (npc.brain.prey.startsWith('self:')) {
      const id = npc.brain.prey.slice(5);
      if (!sync || id === sync.id || id === 'local') return { id: sync?.id ?? 'local', name: startScreen.profile?.name ?? 'tu', x: player.pos.x, y: player.pos.y - 1.7, z: player.pos.z, peace: peaceful, dead: gunplay.dead };
      return sync?.players.get(id) ?? null;
    }
    const want = norm(npc.brain.prey);
    for (const p of sync ? sync.players.values() : [])
      if (norm(p.name) === want || norm(p.name).startsWith(want)) return p;
    return null;
  };
  // retaliation (aggro.ts): a companion shot at takes out her mitra and hunts the shooter.
  // Every client checks the same shot segment — the shooter's game as it fires, the others
  // from the server's relay — so she is on the same target on every screen, while the
  // damage is applied only on the target's own client (the firing loop below).
  const aggro = new Map<string, { fire: MitraFire; aggroT: number; farT: number; noLosT: number }>();
  const triggerAggro = (c: MuseNpc, shooterId: string, at: { x: number; z: number }, shooterName = '') => {
    if (!npcAuthority()) return;   // the host retaliates for everybody (#338)
    if (zombieRules.active || !shooterId || c.brain.dead || companions.some((x) => x.persona.id === shooterId)) return;
    if (c === patrolNpc) {   // shot at: he answers like a companion, car parked where it stopped (#349)
      if (patrol.shotAt(shooterId, at)) {
        huntMine.set(c.persona.id, false);
        aggro.set(c.persona.id, { fire: new MitraFire(), aggroT: 0, farT: 0, noLosT: 0 });
      }
      return;
    }
    if (c.brain.mitra && c.brain.prey === `self:${shooterId}`) return;   // already on them
    if (!c.brain.retaliate(`self:${shooterId}`, at)) return;
    huntMine.set(c.persona.id, false);
    aggro.set(c.persona.id, { fire: new MitraFire(), aggroT: 0, farT: 0, noLosT: 0 });
    npcChat(`${shooterName ? `${shooterName}, mi` : 'Mi'} hai sparato?! Prendo il mitra: ora ti faccio vedere io!`, c);
  };
  const museDo = (cmd: MuseCommand, me: { x: number; z: number }, name: string, mine: boolean, npcId = 'lisanna', commanderId = '') => {
    if (zombieRules.active) return;   // no NPCs in the zombie mission: no commands, no replies
    // shared NPCs (#338): only the host executes a command (it reaches the host by
    // the chat relay like everybody else); the asker still forwards free-form
    // questions to the inbox and everybody sees her thinking line. Editor objects
    // (place/remove) are shared ops and run on the asker's own client.
    if (!npcAuthority() && cmd.k !== 'refly' && cmd.k !== 'place' && cmd.k !== 'remove') {
      if (cmd.k === 'unknown') {
        thinking.get(npcId)?.ask();
        if (mine && syncUrl && syncUrl !== 'off') {
          void fetch(`${httpBase(syncUrl)}/muse-inbox${roomChoice ? `?room=${roomChoice}` : ''}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, text: `${npcById(npcId).persona.name}: ${cmd.text}`, x: me.x, z: me.z }),
          }).catch(() => { /* old server without the inbox */ });
        }
      }
      return;
    }
    const npc = npcById(npcId), npcName = npc.persona.name;
    if (npc.brain.missionOwner && cmd.k !== 'refly') {   // reserved by a mission (#313)
      npcChat('Sono impegnata in una missione, un attimo!', npc);
      return;
    }
    // every companion can do everything: combat, objects, free messages
    if (cmd.k === 'remove' && mine && sync && !sync.admin) { chat?.add('Le rimozioni le faccio solo per Andrea e i collaboratori.', npcName); return; }
    if (cmd.k === 'refly') {
      // redo the first flight mission to check it: Andrea/admin only, and only on his own
      // client (the mission is personal) — normal players are never re-offered it
      if (!mine) return;
      if (sync && !sync.admin && !devMode) { chat?.add('La prima missione si fa una volta sola: rifarla è solo per Andrea, per controllare che sia tutto a posto.', npcName); return; }
      flyRef?.replay();
      chat?.add('Va bene, te la ripropongo: chiudi la chat e la più vicina di noi arriva a proportela!', npcName);
      return;
    }
    if (cmd.k === 'hunt') {
      const selfTarget = cmd.target === '__self__';
      if (selfTarget && !commanderId) { if (mine) chat?.add('Non so chi sei online.', npcName); return; }
      npc.brain.prey = selfTarget ? `self:${commanderId}` : cmd.target;
      const prey = preyOf(npc);
      npc.brain.prey = '';
      if (!prey || prey.x === undefined || prey.z === undefined) { npcChat(`Non vedo ${selfTarget ? name : cmd.target} online.`, npc); return; }
      if (prey.peace || prey.dead) { npcChat(prey.peace ? `${prey.name} è in modalità pacifica: non gli sparo.` : `${prey.name} è già a terra.`, npc); return; }
      if (mine && peaceful) { chat?.add('Sei in modalità pacifica: non posso sparare per te.', npcName); return; }
      huntMine.set(npcId, mine);
      npc.command(cmd, me);
      npc.brain.prey = selfTarget ? `self:${commanderId}` : cmd.target;   // command() stores '__self__': preyOf needs who
      if (Math.hypot(npc.brain.x - prey.x, npc.brain.z - prey.z) > 80) { npc.brain.x = prey.x + 18; npc.brain.z = prey.z + 18; }
      npcChat(selfTarget ? 'Va bene, combatto con te.' : `Vado a prendere ${prey.name}.`, npc);
      return;
    }
    huntMine.set(npcId, false);

    if (cmd.k === 'bar') {
      const partner = companions.find((c) => c.persona.id === cmd.partner && c !== npc && !c.brain.missionOwner)
        ?? companions.find((c) => c !== npc && !c.brain.dead && !c.brain.missionOwner && c.brain.mode !== 'hunt');
      const venue = cmd.venue ?? NPC_BARS[Math.floor(Math.random() * NPC_BARS.length)];
      // any of the venue's tables, not just the first four: at La Fontana the
      // west-side tables under Andrea's editor umbrellas are indices 4-6 (#356)
      const seated = partner ? startBarPair(npc, partner, venue, Math.floor(Math.random() * barTableCount(venue))) : false;
      npcChat(seated
        ? `Andiamo a sederci a ${venue.name}${partner ? ' con ' + partner.persona.name : ''}.`
        : `A ${venue.name} non c'è un tavolo libero adesso.`, npc);
      return;
    }
    npc.command(cmd, me);
    // command() clears prey: store who to follow after it, so the host walks
    // her to the commander, not to itself (#338)
    if ((cmd.k === 'follow' || cmd.k === 'passenger') && commanderId) npc.brain.prey = `follow:${commanderId}`;
    if (cmd.k === 'unknown') {
      // off-script: no instant fallback — everybody who saw the question gets the same
      // silence, then her thinking line; the asker forwards it to the inbox as before
      thinking.get(npcId)?.ask();
      if (mine) {
        npc.brain.meet(name);
        if (syncUrl && syncUrl !== 'off') {
          void fetch(`${httpBase(syncUrl)}/muse-inbox${roomChoice ? `?room=${roomChoice}` : ''}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, text: `${npcName}: ${cmd.text}`, x: me.x, z: me.z }),
          }).catch(() => { /* old server without the inbox: the chat line itself is the record */ });
        }
      }
      return;
    }
    if (!mine) {
      // the host answers for everybody; place/remove already ran on the asker's client
      if (sync?.connected && sync.npcHost === sync.id && cmd.k !== 'place' && cmd.k !== 'remove')
        npcChat(museReply(cmd, name, npcName, npc.brain.meet(name)), npc);
      return;
    }
    if (cmd.k === 'place') editor.placeAt(cmd.asset, me.x + 1.8, me.z + 1.8, npc.brain.heading);
    if (cmd.k === 'remove') {
      const gone = editor.removeNearest(me.x, me.z, 5);
      chat?.add(gone ? `Rimosso: ${gone}.` : 'Non trovo niente da rimuovere qui vicino.', npcName);
      return;
    }
    chat?.add(museReply(cmd, name, npcName, npc.brain.meet(name)), npcName);
  };
  for (const s of npcs.spots()) terrain.colliders.set(`npc:${s.x},${s.z}`, [{ x: s.x, z: s.z, r: 0.35, top: s.y + 1.8 }]);
  terrain.colliders.set('npc:garibaldi27', [{ ...GARIBALDI_27_SPOT }]);
  // the shoot-out: a pistol in everybody's hand, health, shots seen and heard, born again at a spawn point
  const shotFx = new ShotFx(), gunAudio = new GunAudio();
  scene.add(shotFx.group);
  let drive: Driving | undefined;
  let nav: Navigator | undefined;
  let gamepads: Gamepads | undefined;
  let caprera: CapreraInterior | undefined;
  let heli: Helicopter | undefined;
  let sup: SupGuidi | undefined;
  const gunplay = new Gunplay({
    player, character, camera, world: terrain, fx: shotFx, audio: gunAudio, touch,
    // in a co-op horde the players are friends: their shots pass through each other (zombies/coop.ts)
    others: { targets: () => (zombieRef?.friendly ? [] : others.targets()), name: (id: string) => others.name(id) },
    npcs: {
      targets: () => [...allNpcs.filter((c) => !c.brain.dead && !zombieRef?.active).map((c) => ({ id: c.persona.id, name: c.persona.name, ...c.targetPos() })),
        ...(zombieRef?.targets() ?? [])],
      hit: (id, dmg, part) => {
        if (id.startsWith('z:')) return zombieRef?.hit(id, dmg, part) ?? false;     // the horde (zombies/mode.ts)
        if (!npcAuthority()) return false;   // the host applies it from the shot relay (#338)
        const c = npcById(id); const died = c.brain.hurt(dmg);
        if (died && c !== patrolNpc) npcChat('A terra… rinasco tra poco.', c); return died;
      },
    },
    cars: { shoot: (o, d, maxT) => [fleet.shoot(o, d, maxT), others.shootCar(o, d, maxT),
      ...allNpcs.map((c) => c.shootCar(o, d, maxT))].filter(Boolean).sort((a, b) => a!.t - b!.t)[0] ?? null },
    onGlass: (at, dir) => drive?.glassFx(at, dir),
    onShot: (o, e, npcHitId) => {
      flamingoRef?.onShot(o, e, true);
      for (const c of allNpcs)
        if (npcHitId === c.persona.id || shotThreatensNpc(o, e, c.targetPos()))
          triggerAggro(c, sync?.id ?? 'local', player.pos, startScreen.profile?.name ?? '');
    },
    busy: () => editor.active || !menu.hidden || !!flamingoRef?.carrying || !!editor.carryInfo() || !!drive?.busy || !!caprera?.actionActive || !!heli?.busy || !!sup?.busy,
    onUse: () => cancelEmote(true),
    onAction: () => caprera?.action() ?? false,
    net: sync ? {
      get id() { return sync.id; },
      shot: (o, e, hit, weapon) => sync.shot(o, e, hit, weapon),
      respawn: () => sync.respawn(),
      reload: (weapon) => sync.reload(weapon),
      others: () => [...sync.players.values()].filter((p) => p.x !== undefined && !p.dead) as { x: number; z: number }[],
    } : undefined,
  });
  // cars: steal one (F by one of its front doors), drive it, leave it (car/drive.ts)
  drive = new Driving({
    player, character, camera, scene, fleet, touch, lamps: daynight.lamps,
    world: { ground: (x, z, y) => terrain.driveAt(x, z, y), push: (x, z, y, r) => terrain.colliders.push(x, z, y, r), sea: (x, z) => water.heightAt(x, z),
      surface: (x, z, y) => terrain.surfaceAt(x, z, y) },
    ray: (x0, z0, y0, x1, z1, y1) => terrain.ray(x0, z0, y0, x1, z1, y1),
    heightAt: (x, z) => terrain.heightAt(x, z),
    blocked: () => editor.active || !menu.hidden || !!editor.carryInfo() || bigmap.isOpen || !!sup?.busy,
    dead: () => gunplay.dead,
    onBump: (strength) => gamepads?.rumble(strength, 150),
    onExplode: (id, at, inside) => carExploded(id, at, inside),
    onRespawnKey: () => { race.respawn(); },
    autopilot: (manual, dt) => nav?.driveControls(manual, dt) ?? null,
    heldOnGrid: () => !!raceRef?.countdown,   // Paolino's countdown: rev all you like, the car leaves at VIA
    left: sync ? (c) => sync.leftCar(c) : undefined,
    // passengers (car/seats.ts): who drives what, and the server assigns the seats
    others: sync ? () => [...sync.players.values()] : undefined,
    seat: sync ? (car) => sync.seatRequest(car) : undefined,
    online: sync ? () => sync.connected : undefined,
  });
  const driving = drive;
  // arrested (#349): out of the car, weapon away (peaceful), respawn on the
  // street in front of the barracks (the station's own point is indoors)
  applyArrest = () => {
    if (zombieRef?.active) return;   // the horde's house rules: no Carabinieri in the mission, whoever hosts the NPCs (zombies/rules.ts)
    driving.arrestedExit();
    player.fly = false;
    applyPeaceful(true, true);
    gunplay.hp = 100; gunplay.dead = false;
    player.place(ARREST_RESPAWN.x, ARREST_RESPAWN.z, ARREST_RESPAWN.yaw);
    chat?.add('🚔 Sei stato arrestato! Rilasciato davanti ai Carabinieri, in modalità pacifica.');
  };
  breakables.listener = () => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw });
  if (sync) {
    sync.onFallen = (list, full) => breakables.applyShared(list, !!full);
    sync.onRestored = (key) => breakables.restore(key, false);
    if (sync.fallen.length) breakables.applyShared(sync.fallen, true);   // arrived before we listened
  }
  // a car exploded (damage.ts): inside it kills, nearby it hurts by distance, peaceful
  // protects. Applied here at once (also offline) and told to the server, which does the
  // same for everybody else, once per car; a wreck learnt later never blasts again.
  const explodedCars = new Set<string>();
  function carExploded(id: string, at: { x: number; y: number; z: number }, inside = false, tell = true, npcInside?: string) {
    if (id && explodedCars.has(id)) return;
    if (id) explodedCars.add(id);
    // inside is the driver or a passenger (#317): the passenger was not counted, took
    // the nearby 80 instead of dying, and stayed seated in the wreck (peaceful: for ever)
    const seatedHere = inside || (driving.parked?.id === id && driving.seated) || driving.ride?.car === id;
    // the explosion itself, positional and strict 50 m like every user noise (issue #314)
    gunAudio.resume();
    gunAudio.boom(Math.hypot(player.pos.x - at.x, player.pos.y - at.y, player.pos.z - at.z),
      noisePan(player.yaw, at.x - player.pos.x, at.z - player.pos.z),
      noiseBehind(player.yaw, at.x - player.pos.x, at.z - player.pos.z));
    const dmg = blastDamage(Math.hypot(player.pos.x - at.x, player.pos.z - at.z), seatedHere, peaceful);
    if (dmg > 0) gunplay.npcHit(dmg, "l'esplosione");
    if (id) driving.explodedRide(id);   // out of the wreck at once, peaceful too (#317)
    if (id === `npc-car:${PATROL_ID}` && npcAuthority()) patrol.carExploded();
    for (const c of allNpcs) {
      if (c.brain.dead) continue;
      const t = c.targetPos();
      // the mission companion in the front seat is inside, like the driver (#317): her
      // seat is within a metre of the blast centre, where a bystander would only be near
      const npcSeated = npcInside === c.persona.id
        || (!!c.brain.rideSeat && Math.hypot(t.x - at.x, t.z - at.z) < 2.5);
      const d = blastDamage(Math.hypot(t.x - at.x, t.z - at.z), npcSeated, false);
      if (d > 0 && npcAuthority() && c.brain.hurt(d) && c !== patrolNpc) npcChat('A terra… rinasco tra poco.', c);
    }
    if (tell && id) sync?.boom(id, at);
  }

  // run over (runover.ts): a car that hits a person on foot throws them down, hurt by the
  // relative speed, dead at 50 km/h, peaceful protected. The driver's game sees the impact:
  // companions fall here at once (and the server relays it), other players are told to the
  // server, which applies the damage and tells everybody; our own fall is the same Knockdown.
  const myKnock = new Knockdown();
  const runOverCool = new Map<string, number>();
  let myVel = { x: 0, z: 0 }, myPrev = { x: 0, z: 0 };
  function knockMe(vx: number, vz: number, byName: string) {
    if (peaceful || gunplay.dead || player.fly || driving.busy || player.seated) return;
    if (!myKnock.start(player.pos.x, player.pos.z, vx, vz)) return;
    character.heading = myKnock.heading;
    gunplay.runOverHit(runOverDamage(Math.hypot(vx, vz)), byName);
  }
  function checkRunOvers(dt: number) {
    for (const [id, t] of runOverCool) { if (t - dt <= 0) runOverCool.delete(id); else runOverCool.set(id, t - dt); }
    if (dt > 0) myVel = { x: (player.pos.x - myPrev.x) / dt, z: (player.pos.z - myPrev.z) / dt };
    myPrev = { x: player.pos.x, z: player.pos.z };
    // our car against the companions and the other players
    const car = driving.car;
    if (driving.driving && car && driving.model) {
      const [cx, cz] = car.centre();
      const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw), lx = -Math.cos(car.yaw), lz = Math.sin(car.yaw);
      const body = { x: cx, z: cz, yaw: car.yaw, L: car.spec.L, W: car.spec.W,
        vx: fx * car.vx + lx * car.vy, vz: fz * car.vx + lz * car.vy };
      zombieRef?.runOver(body);   // the horde's dead are hurt by how fast we go (zombies/mode.ts)
      for (const c of allNpcs) {
        const b = c.brain;
        if (b.dead || b.seated || b.rideSeat || b.heliSeat || b.scooterPassenger || b.fly || b.knock.active || runOverCool.has(c.persona.id)) continue;   // our own passenger is not run over by her own seat
        const hit = carHitsPerson(body, { x: b.x, z: b.z, vx: -Math.sin(b.heading) * b.speed, vz: -Math.cos(b.heading) * b.speed });
        if (!hit) continue;
        runOverCool.set(c.persona.id, 3);
        const died = npcAuthority() ? b.runOver(hit.vx, hit.vz) : false;   // the host throws her for everybody (#338)
        driving.model.hurt(hit.vz * fz + hit.vx * fx >= 0 ? 'front' : 'rear', Math.hypot(hit.vx, hit.vz) > 8 ? 3 : 1);
        if (died && c !== patrolNpc) npcChat('Mi hai investita… rinasco tra poco.', c);
        sync?.runOver(`npc:${c.persona.id}`, hit.vx, hit.vz);
      }
      if (sync) for (const p of sync.players.values()) {
        if (p.x === undefined || p.z === undefined || p.dead || p.peace || p.car || p.ride || p.fly || runOverCool.has(p.id)) continue;
        const hit = carHitsPerson(body, { x: p.x, z: p.z, vx: -Math.sin(p.h ?? 0) * (p.s ?? 0), vz: -Math.cos(p.h ?? 0) * (p.s ?? 0) });
        if (!hit) continue;
        runOverCool.set(p.id, 3);
        others.knock(p.id, hit.vx, hit.vz);            // seen falling at once; the server confirms the damage
        sync.runOver(p.id, hit.vx, hit.vz);
      }
    }
    // a companion driving against us (offline too: no server in between)
    if (!peaceful && !gunplay.dead && !driving.busy && !player.fly) {
      for (const c of allNpcs) {
        const b = c.brain;
        if (!b.seated || (b.vehicle !== 'car' && b.vehicle !== 'scooter') || b.speed < 1.4) continue;
        const hit = carHitsPerson(
          { x: b.vehicleX, z: b.vehicleZ, yaw: b.vehicleHeading, L: b.vehicle === 'car' ? 4.2 : 1.9, W: b.vehicle === 'car' ? 1.8 : 0.7,
            vx: -Math.sin(b.vehicleHeading) * b.speed, vz: -Math.cos(b.vehicleHeading) * b.speed },
          { x: player.pos.x, z: player.pos.z, vx: myVel.x, vz: myVel.z });
        if (hit) { knockMe(hit.vx, hit.vz, c.persona.name); break; }
      }
    }
  }
  /** our fall, stepped before the character is drawn: the body where the Knockdown says */
  function stepMyKnock(dt: number) {
    if (!myKnock.active) { character.knockPose = 0; character.knockRoll = 0; return; }
    myKnock.step(dt);
    player.pos.x = myKnock.x; player.pos.z = myKnock.z;
    player.pos.y = terrain.floorAt(myKnock.x, myKnock.z, player.pos.y - 1.7) + 1.7 + myKnock.h;
    player.vy = 0;
    player.frozen = true;
    character.knockPose = gunplay.dead ? 0 : myKnock.pose;
    character.knockRoll = gunplay.dead ? 0 : myKnock.roll;
    if (!myKnock.active && !gunplay.dead) player.frozen = false;
  }
  fleet.onExplode = (id, at) => carExploded(id, at);
  others.onExplode = (id, at) => carExploded(id, at);
  for (const c of allNpcs) c.onExplode = (at, inside) => carExploded(`npc-car:${c.persona.id}`, at, false, false, inside ? c.persona.id : undefined);
  // a companion crashed (#324): the parked/left car she hit bends too, as in a player's crash
  for (const c of allNpcs) c.onImpact = (impact) => { c.brain.recoveryCar ? fleet.hurtCar(c.brain.recoveryCar, impact.zone, crashDamage(impact.speed))
      : fleet.hurtNear(impact.x, impact.z, crashDamage(impact.speed) * 0.8); };
  // Broken abandoned cars (#339): outside town a wreck nobody is near quietly returns
  // new to its bay; in town the nearest free companion walks to it, hammers it back to
  // new over a minute, then drives the real fleet car home and parks it in its bay.
  // The host decides (npcAuthority, #338); guests repair/move the same car from the
  // snapshot fields. One job at a time, so the town never empties for a wreck.
  const recoveryQueue = new RecoveryQueue();
  let recoveryNow = 0, recoveryScanT = 0;
  interface RecoveryJob {
    npc: MuseNpc; carId: string; phase: 'go' | 'hammer' | 'waitHome' | 'drive' | 'park'; skipHammer?: boolean; parkFrom?: { x: number; y: number; z: number; yaw: number }; spin: number;
    t: number; hammerT: number; startDm: number; startGlass: number;
    stand: { x: number; z: number }; carAt: { x: number; z: number }; strike: number; lastDm: number;
  }
  let recoveryJob: RecoveryJob | null = null;
  /** repaired but not yet home (drive aborted): still owed a return trip (#339) */
  const pendingReturn = new Set<string>();
  const recoveryPlayers = () => [
    { x: player.pos.x, z: player.pos.z },
    ...(sync ? [...sync.players.values()].filter((pl) => pl.x !== undefined && pl.z !== undefined)
      .map((pl) => ({ x: pl.x!, z: pl.z! })) : []),
  ];
  const recoveryTaken = () => {
    const taken = new Set<string>();
    if (driving.parked && driving.busy) taken.add(driving.parked.id);
    if (driving.ride) taken.add(driving.ride.car);
    if (sync) for (const pl of sync.players.values()) {
      if (pl.car) taken.add(pl.car.id);
      if (pl.ride) taken.add(pl.ride.id);
    }
    return taken;
  };
  const recoverySyncHome = (carId: string) => {
    const home = fleet.homeOf(carId);
    if (!home) return;
    sync?.leftCar({ id: carId, x: +home.x.toFixed(2), y: +home.y.toFixed(2), z: +home.z.toFixed(2),
      yaw: +home.yaw.toFixed(4), dm: FRESH_DAMAGE_CODE });
  };
  const recoveryAbort = (cool = 30) => {
    const job = recoveryJob;
    if (!job) return;
    recoveryJob = null;
    if (job.hammerT >= REPAIR_SECONDS || job.phase === 'drive' || job.phase === 'park' || job.phase === 'waitHome')
      pendingReturn.add(job.carId);
    fleet.reserve(job.carId, false);
    job.npc.recoveryModel = undefined;
    // leave the car as it stands now, for everybody, then she resumes her routine
    const at = fleet.where(job.carId);
    if (at && !fleet.isTaken(job.carId))
      sync?.leftCar({ id: job.carId, x: +at.x.toFixed(2), y: +at.y.toFixed(2), z: +at.z.toFixed(2),
        yaw: +at.yaw.toFixed(4), g: at.glass ?? 0, ...(at.dm ? { dm: at.dm } : {}) });
    if (job.npc.brain.recoveryCar === job.carId) job.npc.brain.clearRecovery();
    recoveryQueue.cool(job.carId, recoveryNow, cool);
  };
  const recoveryFinish = () => {
    const job = recoveryJob;
    if (!job) return;
    recoveryJob = null;
    pendingReturn.delete(job.carId);
    fleet.restoreHome(job.carId);
    recoverySyncHome(job.carId);
    job.npc.recoveryModel = undefined;
    job.npc.brain.clearRecovery();
  };
  /** guests (and the host's own view): the car follows the snapshot — hammered back
   *  to new in step, then moved with her while she drives it home */
  const guestReserved = new Set<string>();
  const guestStrike = new Map<string, number>();
  const recoveryGuestFrame = () => {
    const active = new Set(companions.map((c) => c.brain.recoveryCar).filter(Boolean));
    for (const id of [...guestReserved]) if (!active.has(id)) { fleet.reserve(id, false); guestReserved.delete(id); }
    for (const c of companions) {
      const b = c.brain;
      if (!b.recoveryCar) { if (c.recoveryModel) c.recoveryModel = undefined; continue; }
      fleet.ensureLoose(b.recoveryCar);
      c.recoveryModel = fleet.modelOf(b.recoveryCar);
      if (b.recoveryPhase === 2) {
        fleet.setRepair(b.recoveryCar, repairCodeAt(b.recoveryDm, b.recoveryP), repairGlassAt(b.recoveryGlass, b.recoveryP));
        const strike = Math.floor(b.recoveryP * REPAIR_SECONDS / 0.9);
        if (guestStrike.get(c.persona.id) !== strike) {
          guestStrike.set(c.persona.id, strike);
          const at = fleet.where(b.recoveryCar);
          if (at) gunAudio.hammerAt(Math.hypot(player.pos.x - at.x, player.pos.z - at.z),
            noisePan(player.yaw, at.x - player.pos.x, at.z - player.pos.z),
            noiseBehind(player.yaw, at.x - player.pos.x, at.z - player.pos.z));
        }
      }
      else if (b.recoveryPhase === 3 && b.seated) {
        fleet.reserve(b.recoveryCar, true); guestReserved.add(b.recoveryCar);
        fleet.moveLoose(b.recoveryCar,
          { x: b.vehicleX, y: terrain.driveAt(b.vehicleX, b.vehicleZ, terrain.heightAt(b.vehicleX, b.vehicleZ)), z: b.vehicleZ, yaw: b.vehicleHeading },
          { ...STILL, brake: b.vehicleBrake > 0.08, steer: b.vehicleSteer, wheel: b.vehicleSteer * 2.4 });
      }
    }
  };
  const updateRecovery = (dt: number) => {
    if (!entered || zombieRef?.active || !fleet.ready) return;
    recoveryNow += dt;
    if (!npcAuthority()) { recoveryGuestFrame(); return; }
    // adopt a job a previous host started (handover mid-repair, #338/#339)
    if (!recoveryJob) {
      const c = companions.find((x) => x.brain.recoveryCar);
      const at = c && fleet.where(c.brain.recoveryCar);
      if (c && at) {
        const spec = fleet.classOf(fleet.get(c.brain.recoveryCar)?.kind ?? '')?.spec;
        const [sx, sz] = carToWorld(at.x, at.z, at.yaw, -((spec?.W ?? 1.8) / 2 + 0.8), -(spec?.L ?? 4.2) * 0.28);
        recoveryJob = { npc: c, carId: c.brain.recoveryCar,
          phase: c.brain.recoveryPhase === 3 ? 'drive' : c.brain.recoveryPhase === 2 ? 'hammer' : 'go',
          t: 0, hammerT: c.brain.recoveryP * REPAIR_SECONDS, startDm: c.brain.recoveryDm,
          startGlass: c.brain.recoveryGlass, stand: { x: sx, z: sz }, carAt: { x: at.x, z: at.z }, strike: 0, spin: 0, lastDm: c.brain.recoveryDm };
        if (recoveryJob.phase === 'drive') {
          const home = fleet.homeOf(recoveryJob.carId);
          if (!home) recoveryAbort(5);
          else { fleet.reserve(recoveryJob.carId, true);
            c.brain.driveRecovery({ vehicle: 'car', label: 'la macchina riparata',
              board: [c.brain.vehicleX, c.brain.vehicleZ], loop: [[home.x, home.z]], pace: 6.5,
              returnToBoard: false }, c.brain.vehicleHeading); }
        }
      }
    }
    recoveryScanT -= dt;
    if (recoveryScanT <= 0) {
      recoveryScanT = 2;
      const broken = fleet.brokenCars();
      const taken = recoveryTaken();
      // outside town: unseen by everybody, it is simply back new in its bay
      for (const car of broken) {
        if (recoveryJob?.carId === car.id || taken.has(car.id)) continue;
        const home = fleet.homeOf(car.id);
        if (home && unseenReset(car, home, recoveryPlayers())) {
          fleet.restoreHome(car.id);
          recoverySyncHome(car.id);
        }
      }
      const owed = [...pendingReturn].filter((id) => recoveryJob?.carId !== id && !taken.has(id))
        .flatMap((id) => { const at = fleet.where(id); return at ? [{ id, x: at.x, z: at.z, dm: at.dm, glass: at.glass ?? 0 }] : []; });
      recoveryQueue.observe([...broken, ...owed], taken, recoveryNow);
      if (!recoveryJob) {
        const next = recoveryQueue.next(undefined, recoveryNow);
        if (next) {
          const at = fleet.where(next.id);
          const free = companions.filter((c) => c.brain.missionEligible)
            .sort((a, b) => (a.brain.mode === 'bar' ? 1 : 0) - (b.brain.mode === 'bar' ? 1 : 0)
              || Math.hypot(a.brain.x - next.x, a.brain.z - next.z) - Math.hypot(b.brain.x - next.x, b.brain.z - next.z));
          const npc = free[0];
          if (at && npc) {
            const partner = npc.brain.startRecovery(next.id, next.dm ?? 0, next.glass);
            if (partner !== null) {
              if (partner) companions.find((c) => c.persona.id === partner)?.brain.leaveBarPair();
              fleet.ensureLoose(next.id);
              const spec = fleet.classOf(fleet.get(next.id)?.kind ?? '')?.spec;
              const [sx, sz] = carToWorld(at.x, at.z, at.yaw, -((spec?.W ?? 1.8) / 2 + 0.8), -(spec?.L ?? 4.2) * 0.28);
              recoveryJob = { npc, carId: next.id, phase: 'go', t: 0,
                hammerT: pendingReturn.has(next.id) ? REPAIR_SECONDS : 0,
                skipHammer: pendingReturn.has(next.id),
                startDm: next.dm ?? 0, startGlass: next.glass, stand: { x: sx, z: sz },
                carAt: { x: at.x, z: at.z }, strike: 0, spin: 0, lastDm: next.dm ?? 0 };
              npcChat('Quella macchina è distrutta: vado a ripararla e la riporto al suo parcheggio.', npc);
            }
          }
        }
      }
    }
    const job = recoveryJob;
    if (!job) return;
    const b = job.npc.brain;
    job.t += dt;
    // she was taken from the job (command, mitra, death, mission) or the car was
    // taken/damaged again by a player: abandon cleanly, the queue retries later
    const at = fleet.where(job.carId);
    const taken = recoveryTaken();
    if (b.recoveryCar !== job.carId || b.dead || b.mitra || b.missionOwner || !at
        || taken.has(job.carId) || fleet.isTaken(job.carId)) { recoveryAbort(); return; }
    if (job.phase === 'go' || job.phase === 'hammer' || job.phase === 'waitHome') {
      const moved = Math.hypot(at.x - job.carAt.x, at.z - job.carAt.z);
      // worse than the state her hammering last left it in (not than this frame's
      // target: at the burnt-shell transition the target jumps a stage ahead)
      const worse = at.dm !== job.lastDm
        && ((cleanDamage(at.dm)?.hp ?? 100) < (cleanDamage(job.lastDm)?.hp ?? 100) - 2
          || (cleanDamage(at.dm)?.stage ?? 0) > (cleanDamage(job.lastDm)?.stage ?? 0));
      if (moved > 2.5 || worse) { recoveryAbort(); return; }
    }
    if (job.phase === 'go') {
      if (b.mode === 'bar') return;   // standing up from the table first
      b.goTo(job.stand.x, job.stand.z, 3.9);
      if (Math.hypot(b.x - job.stand.x, b.z - job.stand.z) < 0.9) {
        job.t = 0;
        if (job.skipHammer) { job.phase = 'waitHome'; b.recoveryPhase = 2; b.recoveryP = 1; }
        else { job.phase = 'hammer'; b.hammerAt(at.x, at.z); }
      } else if (job.t > 150) recoveryAbort(60);   // unreachable: try again later
      return;
    }
    if (job.phase === 'hammer') {
      b.hammerAt(at.x, at.z);
      job.hammerT += dt;
      const p = Math.min(1, job.hammerT / REPAIR_SECONDS);
      b.recoveryP = p;
      job.lastDm = repairCodeAt(job.startDm, p);
      fleet.setRepair(job.carId, job.lastDm, repairGlassAt(job.startGlass, p));
      const strike = Math.floor(job.hammerT / 0.9);
      if (strike !== job.strike) {
        job.strike = strike;
        gunAudio.hammerAt(Math.hypot(player.pos.x - at.x, player.pos.z - at.z),
          noisePan(player.yaw, at.x - player.pos.x, at.z - player.pos.z),
          noiseBehind(player.yaw, at.x - player.pos.x, at.z - player.pos.z));
      }
      if (p >= 1) {
        fleet.setRepair(job.carId, undefined, 0);
        job.phase = 'waitHome'; job.t = 0;
        b.emote = null;
      }
      return;
    }
    if (job.phase === 'waitHome') {
      b.face(at.x, at.z);
      if (!fleet.homeOccupied(job.carId)) {
        const home = fleet.homeOf(job.carId)!;
        fleet.reserve(job.carId, true);
        job.phase = 'drive'; job.t = 0;
        b.driveRecovery({ vehicle: 'car', label: 'la macchina riparata',
          board: [at.x, at.z], loop: [[home.x, home.z]], pace: 6.5, returnToBoard: false }, at.yaw);
      } else if (job.t > 90) recoveryAbort(60);   // bay blocked: leave it repaired, retry later
      return;
    }
    if (job.phase === 'park') {
      const home = fleet.homeOf(job.carId)!;
      const from = job.parkFrom ?? at;
      const k = Math.min(1, job.t / 2.5), e = k * k * (3 - 2 * k);
      let dyaw = home.yaw - from.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      fleet.moveLoose(job.carId, {
        x: from.x + (home.x - from.x) * e, y: from.y + (home.y - from.y) * e,
        z: from.z + (home.z - from.z) * e, yaw: from.yaw + dyaw * e,
      }, { ...STILL, steer: Math.sign(dyaw) * 0.4 * (1 - k), wheel: Math.sign(dyaw) * (1 - k) });
      b.face(home.x, home.z);
      if (k >= 1) recoveryFinish();
      return;
    }
    // drive: the real fleet car moves with her; parked in its bay, job done
    job.npc.recoveryModel = fleet.modelOf(job.carId);
    if (b.seated) {
      fleet.moveLoose(job.carId,
        { x: b.vehicleX, y: terrain.driveAt(b.vehicleX, b.vehicleZ, terrain.heightAt(b.vehicleX, b.vehicleZ)), z: b.vehicleZ, yaw: b.vehicleHeading },
        { ...STILL, brake: b.vehicleBrake > 0.08, steer: b.vehicleSteer, wheel: b.vehicleSteer * 2.4,
          spinF: job.spin += b.vehicleSpeed * dt / 0.32, spinR: job.spin });
    }
    const home = fleet.homeOf(job.carId)!;
    if (!b.vehicle && job.t > 2) {
      // trip ended near home: she manoeuvres it the last metres into its exact
      // bay (park phase below); given up far from home: never teleport the car
      if (Math.hypot(at.x - home.x, at.z - home.z) < 7) {
        job.phase = 'park'; job.t = 0; job.parkFrom = { ...at };
      } else recoveryAbort(45);
    } else if (job.t > 420) { b.stopRideAndExit(); recoveryAbort(60); }
  };

  // the yellow helicopter on the dam helipad (helicopter.ts): F gets in/out, V cockpit/chase
  heli = new Helicopter({ player, character, camera, scene, touch,
    heightAt: (x, z) => terrain.topAt(x, z), seaAt: (x, z) => water.heightAt(x, z),   // lands on decks too (the dam top)
    blocked: () => editor.active || !menu.hidden || !!editor.carryInfo() || bigmap.isOpen || driving.busy || !!sup?.busy, share: (h) => sync?.heli(h), ownId: () => sync?.id || undefined });
  { const c = Math.cos(HELIPAD.yaw), sn = Math.sin(HELIPAD.yaw), h = 3.8;
    const ring = [[-h,-h],[h,-h],[h,h],[-h,h]].map(([dx, dz]) => [HELIPAD.x + dx * c - dz * sn, HELIPAD.z + dx * sn + dz * c] as [number, number]);
    terrain.decks.set('eliporto-emergenza', [{ ring, y: HELIPAD.y, ceiling: false, stepUp: 1.35, driveStep: true }]); }   // deck inside the ~8 m paved dam arm
  // SUP activity at Spiaggia Guidi (sup.ts): boards on the shore, F takes one or joins
  // in two, big right-hand button strokes, left arrows steer, sit/lie smaller on the right
  sup = new SupGuidi({ player, character, camera, scene, touch,
    heightAt: (x, z) => terrain.heightAt(x, z), seaAt: (x, z) => water.heightAt(x, z),
    blocked: () => editor.active || !menu.hidden || !!editor.carryInfo() || bigmap.isOpen || driving.busy || !!heli?.busy || gunplay.dead,
    net: sync ? { id: () => sync.id || undefined, connected: () => sync.connected, send: (m) => sync.sup(m) } : undefined });
  if (sync) sync.onSup = (m) => sup?.netMsg(m);
  // Via Caprera 51a: F by the doors enters Danilo's room, F by its door leaves (interior.ts)
  const interior = new CapreraInterior({ player, models: community, scene, touch, terrain, character,
    outside: () => [terrain.group, buildings, walls.group, trees.group, heroes.group, propInstances.group, islandLamps.group, fleet.group] });
  caprera = interior;
  boatDrive = new GozzoDrive(drivable, {
    player, camera, heightAt: (x, z) => terrain.heightAt(x, z),
    sync: (b) => { terrain.decks.set(b.name, b.floors); terrain.colliders.set(b.name, [...b.walls, ...b.circles]); },
    // ashore: the ground and the big pier's quay deck (not the boats' decks)
    quayAt: (x, z) => pier.reduce((y, s) => (onSurface(s, x, z) ? Math.max(y, surfaceY(s, x, z)) : y), terrain.heightAt(x, z)),
    openings: quayEdges,
    // a boat left somewhere: kept there for everybody, as the cars are
    left: (b) => sync?.leftBoat({ id: b.name, x: Math.round(b.at.x * 100) / 100, z: Math.round(b.at.z * 100) / 100,
      yaw: Math.round(b.at.yaw * 1000) / 1000 }),
  });
  // Paolino's race (mission.ts): talk to him by the ferry, statue -> La Caletta against the clock
  const race = new RaceMission({
    scene,
    npcSpot: () => npcs.spots()[0],
    player: () => ({ x: player.pos.x, z: player.pos.z }),
    car: () => {
      if (!driving.driving || !driving.car) return null;
      const v = driving.car.view();
      return { x: v.cx, z: v.cz, speed: driving.car.speed, y: v.y, yaw: v.yaw, sunk: driving.car.wet > 0.5 };
    },
    ghostModel: () => driving.ghostModel(),
    heightAt: (x, z) => terrain.heightAt(x, z),
    restartCar: (x, z, yaw, fresh) => driving.teleport(x, z, yaw, fresh),
    startCar: (x, z, yaw, kind) => driving.raceStart(x, z, yaw, kind),
    preloadCar: (kind) => fleet.preload(kind),
    navTo: (x, z, name) => { nav?.setAutopilotBlocked(true); void nav?.setDestination(x, z, name); },
    navOff: () => { nav?.cancel(); nav?.setAutopilotBlocked(false); },
    // the shared leaderboard and the group races (racenet.ts), through the server
    net: sync ? { id: () => sync.id, online: () => sync.connected, lap: (r, t) => sync.lap(r, t), askBoards: () => sync.askBoards(), rally: (m) => sync.rally(m) } : undefined,
    // E at Paolino opens only his panel: no pause card over the races, no edit mode either;
    // closing back into the game (Chiudi, Escape, a race picked) locks the pointer again,
    // with the pause card waiting for a click if the browser refuses (too soon after Escape)
    touch,
    canTalk: () => entered && pause.hidden && menu.hidden && !chat?.open && !editor.inventoryOpen && !zombieRules.active,
    onPanelChange: (open, backToGame = true) => {
      if (open) { pause.hidden = true; if (editor.active) editor.toggle(false); return; }
      if (backToGame && entered && !touch)
        void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden && !raceRef?.dialogOpen) pause.hidden = false; });
    },
  });
  raceRef = race;
  // the first onboarding mission (#270, flymission.ts): the nearest available companion approaches a player who
  // has not finished it, only while free; personal to this client, rings and timer included
  const flyMission = new FlyMission({
    scene,
    heightAt: (x, z) => terrain.heightAt(x, z),
    safeSpot: (x, z) => {
      const y = terrain.heightAt(x, z);
      if (y < 0.4) return null;   // not in the sea
      const [cx, cz] = terrain.collide(x, z, y, x, z, 0.45, (k) => k.startsWith('npc:'));
      return Math.hypot(cx - x, cz - z) < 0.35 ? { x, z } : null;
    },
    player: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw, fly: player.fly }),
    free: () => entered && pause.hidden && menu.hidden && !chat?.open && !race.active && !race.dialogOpen
      && !mission2Ref?.active && !mission2Ref?.dialogOpen && !flamingoRef?.active && !flamingoRef?.dialogOpen
      && !editor.active && !editor.inventoryOpen && !driving.busy && !heli?.busy && !gunplay.dead
      && !player.fly && player.mode === 0 && !player.seated && !bigmap.isOpen && !interior.actionActive
      && !zombieRef?.active && !zombieRef?.dialogOpen,   // not in the middle of the zombie horde
    paused: () => !pause.hidden || !!chat?.open || bigmap.isOpen,
    interrupted: () => gunplay.dead || driving.busy || !!heli?.busy,
    // the real companions (#313): the nearest eligible one within 50 m is reserved
    // and walks over; nobody in range, nobody appears
    companions: () => companions,
    reserve: reserveMissionNpc('volo'),
    release: releaseMissionNpc('volo'),
    touch,
    enableFly: () => { if (!player.fly) player.toggleFly(); },
    padConnected: () => [...(navigator.getGamepads?.() ?? [])].some((g) => !!g?.connected),
    profileName: () => startScreen.profile?.name ?? '',
    say: (msg, name) => chat?.add(msg, name),
    force: params.has('volo'),
    onDialogChange: (open, backToGame = true) => {
      if (open) { pause.hidden = true; if (editor.active) editor.toggle(false);
        if (document.pointerLockElement) document.exitPointerLock(); return; }
      if (backToGame && entered && !touch)
        void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden && !raceRef?.dialogOpen && !flyRef?.dialogOpen) pause.hidden = false; });
    },
  });
  flyRef = flyMission;
  // dying cancels the race/mission on (#331): any cause passes through Gunplay.die once; the
  // respawn is the normal free-play one, the interrupted run records nothing (mission.ts)
  gunplay.onDeath = () => { race.onDeath(); flyMission.onDeath(); flamingoRef?.onDeath(); };
  // the second mission (mission2.ts): the sealed package of Piazza Pegli, personal like the first
  const mission2 = new Mission2({
    scene,
    heightAt: (x, z) => terrain.heightAt(x, z),
    safeSpot: (x, z) => {
      const y = terrain.heightAt(x, z);
      if (y < 0.4) return null;
      const [cx, cz] = terrain.collide(x, z, y, x, z, 0.45, (k) => k.startsWith('npc:'));
      return Math.hypot(cx - x, cz - z) < 0.35 ? { x, z } : null;
    },
    collide: (x, z, px, pz) => terrain.collide(x, z, terrain.heightAt(px, pz), px, pz, 0.45, (k) => k.startsWith('npc:')),
    player: () => {
      const car = driving.car, centre = car ? car.centre() : [player.pos.x, player.pos.z] as [number, number];
      const v = car?.view(), bike = driving.model?.spec.bike;
      return { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: driving.driving && car ? car.yaw : player.yaw,
        fly: player.fly, dead: gunplay.dead, driving: driving.driving, seated: player.seated, kind: driving.parked?.kind ?? '',
        speed: car?.speed ?? 0, carX: centre[0], carY: v?.y ?? player.pos.y - 1.7, carZ: centre[1], carYaw: car?.yaw ?? player.yaw,
        // the vehicle's full attitude as drawn (car/drive.ts place): she leans with it
        carPitch: v ? v.slopePitch + v.leanPitch : 0,
        carRoll: v ? (bike ? v.lean : -(v.slopeRoll + v.leanRoll)) : 0,
        carSeat: driving.model?.spec.seat ?? null };
    },
    free: () => entered && pause.hidden && menu.hidden && !chat?.open && !race.active && !race.dialogOpen
      && !flyMission.active && !flyMission.dialogOpen && !flamingoRef?.active && !flamingoRef?.dialogOpen
      && !editor.active && !editor.inventoryOpen && !driving.busy && !heli?.busy && !gunplay.dead
      && !player.fly && player.mode === 0 && !player.seated && !bigmap.isOpen && !interior.actionActive
      && !zombieRef?.active && !zombieRef?.dialogOpen,
    firstDone: () => flightDone(startScreen.profile?.name ?? ''),
    companions: () => companions,
    reserve: reserveMissionNpc('pacco'),
    release: releaseMissionNpc('pacco'),
    makeNpc: (persona) => {   // only the Carabiniere officer is a local copy
      const npc = new MuseNpc((x, z) => terrain.heightAt(x, z), persona,
        (x, z, px, pz) => terrain.collide(x, z, terrain.heightAt(px, pz), px, pz, 0.45, (k) => k.startsWith('npc:')));
      npc.root.visible = false;
      scene.add(npc.root);
      return npc;
    },
    profileName: () => startScreen.profile?.name ?? '',
    say: (msg, name) => chat?.add(msg, name),
    navigate: (x, z, name) => { void nav?.setDestination(x, z, name); },
    clearNav: () => nav?.cancel(),
    carveGate: (x, z, r) => terrain.colliders.carve(x, z, r),
    sitAt: (x, z, heading) => {
      // feet on the ground at the chair's centre, like the bench emote and the companions
      // at their bar chairs: the sit clip itself drops the hips onto the seat (anims.ts).
      // Lifting the root by the seat height instead left the player floating above it.
      player.pos.set(x, terrain.heightAt(x, z) + 1.7, z);
      player.yaw = heading;
      player.seated = true;
      character.heading = heading;
      emoteSeq = (emoteSeq + 1) % 1_000_000;
      // stand back up behind the chair, away from the table
      emote = { id: EMOTES.sit, seq: emoteSeq, until: Infinity,
        seat: { exitX: x + Math.sin(heading) * 0.9, exitZ: z + Math.cos(heading) * 0.9, heading } };
      character.animator?.setEmote(EMOTES.sit, emoteSeq, 0);
      gunplay.emoteActive = true;
    },
    touch,
    force: params.has('missione2'),
    onDialogChange: (open, backToGame = true) => {
      if (open) { pause.hidden = true; if (editor.active) editor.toggle(false);
        if (document.pointerLockElement) document.exitPointerLock(); return; }
      if (backToGame && entered && !touch)
        void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden && !raceRef?.dialogOpen && !flyRef?.dialogOpen) pause.hidden = false; });
    },
  });
  mission2Ref = mission2;
  // mission 3 (#247, flamingo.ts): Tore at the saline, the shy flock in the pans
  const flamingo = new FlamingoMission({
    scene,
    heightAt: (x, z) => terrain.heightAt(x, z),
    player: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw,
      fly: player.fly, dead: gunplay.dead, driving: driving.driving,
      speed: driving.car?.speed ?? 0 }),
    others: () => sync ? [...sync.players.values()]
      .filter((pl) => pl.x !== undefined && pl.z !== undefined && !pl.dead)
      .map((pl) => ({ x: pl.x!, z: pl.z! })) : [],
    gameHours: () => daynight.clock.hours,
    daySeed: () => Math.floor(Date.now() / 86400000),
    peaceful: () => peaceful,
    canTalk: () => entered && pause.hidden && menu.hidden && !chat?.open && !editor.inventoryOpen && !zombieRules.active,
    profileName: () => startScreen.profile?.name ?? '',
    say: (msg, name) => chat?.add(msg, name),
    touch,
    force: params.has('missione3'),
    onDialogChange: (open, backToGame = true) => {
      if (open) { pause.hidden = true; if (editor.active) editor.toggle(false);
        if (document.pointerLockElement) document.exitPointerLock(); return; }
      if (backToGame && entered && !touch)
        void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden && !raceRef?.dialogOpen && !flyRef?.dialogOpen && !flamingoRef?.dialogOpen) pause.hidden = false; });
    },
  });
  flamingoRef = flamingo;
  // here E talks to Paolino; the editor keeps E everywhere else
  editor.canToggle = () => !race.dialogOpen && !race.nearPaolino && !flyMission.dialogOpen && !mission2.active && !flamingo.ownsE && !flamingo.dialogOpen && !zombieRef?.dialogOpen && !zombieRef?.ownsE;   // editor off for the whole mission: E is the mission's
  // setPeaceful is defined with the pause menu below; the horde needs it from its first click
  let applyPeaceful: (on: boolean, save: boolean) => void = () => {};
  // the zombie horde: Agente Sanna by Piazza Carlo Emanuele starts it (zombies/mode.ts)
  const zombies = new ZombieMode({
    scene,
    heightAt: (x, z) => terrain.heightAt(x, z),
    wall: (x, z) => !!terrain.colliders.push(x, z, terrain.heightAt(x, z), 0.75),
    player,
    gun: {
      get dead() { return gunplay.dead; }, get hp() { return gunplay.hp; }, bite: (dmg) => { gunplay.npcHit(dmg, 'uno zombie'); },
      lockSmg: (on) => gunplay.lockSmg(on), give: (w) => gunplay.give(w),
      setGatling: (on) => gunplay.setGatling(on), mount: (on) => gunplay.mount(on),
      get spreadScale() { return gunplay.spreadScale; }, set spreadScale(v) { gunplay.spreadScale = v; },
    },
    // the shop's motorbike: a vehicle of the game's fleet put down in front of the player (a wrecked one can be bought again)
    moto: {
      spawn: (x, z, yaw) => {
        const id = `horde-moto-${++hordeMotos}`;
        if (!fleet.spawn({ id, kind: 'moto', colour: '#8a1c14', x, y: terrain.heightAt(x, z), z, yaw })) { hordeMotos--; return false; }
        hordeMotoId = id;
        return true;
      },
      alive: () => { const at = hordeMotoId ? fleet.where(hordeMotoId) : undefined; return !!at && !at.broken; },
    },
    // the co-op (zombies/coop.ts): the other players of the room and the line to the server
    coop: sync ? {
      id: () => sync.id,
      players: () => [...sync.players.values()].filter((q) => q.id !== sync.id && q.x !== undefined && q.z !== undefined).map((q) => ({ id: q.id, name: q.name, x: q.x!, z: q.z!, dead: !!q.dead })),
      host: () => sync.hordeHost,
      send: (m) => sync.horde(m),
      listen: (f) => { const prev = sync.onHorde; sync.onHorde = (m) => { prev?.(m); f(m); }; },
    } : undefined,
    camera,
    toggleView: () => character.toggleView(),
    solid: (key, x, z, r, top) => terrain.colliders.set(key, r > 0 ? [{ x, z, r, top }] : []),
    // the allied policeman's shots (zombies/allies.ts)
    shot: (from, to) => {
      shotFx.shot(from, to, 'world');
      const rel = from.clone().sub(camera.position), right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      gunAudio.bang(rel.length(), rel.clone().normalize().dot(right), false,
        noiseBehind(player.yaw, rel.x, rel.z));
    },
    touch,
    lite: touch,
    canTalk: () => entered && pause.hidden && menu.hidden && !chat?.open && !editor.inventoryOpen,
    // the house rules: the town empties of NPCs, free-fly lands, peaceful is forced off
    // (the saved preference is untouched and comes back at the end, rules.ts)
    onActiveChange: (active) => {
      if (active) {
        const enteredRules = zombieRules.enter(peaceful);
        if (!enteredRules) return;
        raceRef?.cancel(); flyRef?.cancel();   // no Paolino race, no companion flight mission inside the horde
        if (player.fly) {
          player.fly = false; player.vy = 0; player.mode = Mode.Ground;
          const top = terrain.topAt(player.pos.x, player.pos.z);
          if (player.pos.y > top + 1.7) player.pos.y = top + 1.7;   // put down on the ground, not dropped
        }
        applyPeaceful(enteredRules.peaceful, false);
        for (const c of companions) c.root.visible = false;
        npcs.group.visible = false;
        for (const s of npcs.spots()) terrain.colliders.set(`npc:${s.x},${s.z}`, []);
        terrain.colliders.set('npc:garibaldi27', []);
      } else {
        const left = zombieRules.exit();
        if (!left) return;
        applyPeaceful(left.peaceful, false);
        for (const c of companions) c.root.visible = true;
        npcs.group.visible = true;
        for (const s of npcs.spots()) terrain.colliders.set(`npc:${s.x},${s.z}`, [{ x: s.x, z: s.z, r: 0.35, top: s.y + 1.8 }]);
        terrain.colliders.set('npc:garibaldi27', [{ ...GARIBALDI_27_SPOT }]);
      }
      renderPause();
    },
    onPanelChange: (open, backToGame = true) => {
      if (open) { pause.hidden = true; if (editor.active) editor.toggle(false); return; }
      if (backToGame && entered && !touch)
        void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden && !raceRef?.dialogOpen) pause.hidden = false; });
    },
  });
  zombieRef = zombies;
  // the object inventory (N in edit mode) frees the pointer to click a tile: no pause over
  // it, and closing it back into the game locks the pointer again (pause card if refused)
  editor.onInventoryChange = (open) => {
    if (open) { pause.hidden = true; return; }
    if (entered && !touch)
      void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden && !race.dialogOpen && !editor.inventoryOpen) pause.hidden = false; });
  };
  gunplay.peaceful = peaceful;
  // the navigator (navigator.ts): destination from the map/places, route line on the ground, autopilot
  nav = new Navigator({
    scene,
    heightAt: (x, z) => terrain.heightAt(x, z),
    context: () => {
      const car = driving.car;
      const seat = bigmap.isOpen || !pause.hidden ? 'none' as const
        : driving.driving ? 'driver' as const
        : driving.ride ? 'passenger' as const
        : !driving.busy && !sup?.busy && !player.fly && player.mode === 0 && !gunplay.dead ? 'foot' as const : 'none' as const;
      const centre = seat === 'driver' && car ? car.centre() : [player.pos.x, player.pos.z] as [number, number];
      return {
        x: centre[0], z: centre[1],
        yaw: seat === 'driver' && car ? car.yaw : player.yaw,
        seat,
        speed: car?.speed ?? 0,
        manual: player.manualMove,
        impact: car && car.impactT < 0.05 ? car.impact : 0,
      };
    },
    obstacles: () => {
      const out: { x: number; z: number; kind: 'person' | 'parked' | 'moving'; yaw?: number }[] = [];
      for (const o of sync ? [...sync.players.values()] : []) {
        if (o.car && o.car.id !== driving.parked?.id) out.push({ x: o.car.x, z: o.car.z, kind: 'moving', yaw: o.car.yaw });
        else if (!o.car && !o.ride && o.x !== undefined && o.z !== undefined && !o.dead) out.push({ x: o.x, z: o.z, kind: 'person' });
      }
      for (const c of fleet.cars) {
        if (c.id === driving.parked?.id) continue;
        if (Math.abs(c.x - player.pos.x) > 45 || Math.abs(c.z - player.pos.z) > 45) continue;
        const at = fleet.where(c.id);
        if (at) out.push({ x: at.x, z: at.z, kind: 'parked', yaw: at.yaw });
      }
      return out;
    },
    walk: (yaw) => { player.navYaw = yaw; },
    say: (msg) => chat?.add(msg),
    // only in mission 2, only at the wheel: the card covers half the screen (Andrea)
    panelHidden: () => mission2HidesNavPanel(mission2.active, driving.driving),
  });
  gunplay.onBorn = (where) => { terrain.update(player.pos.x, player.pos.z); walls.update(player.pos.x, player.pos.z); chat?.add(`Sei rinato: ${where}`); };
  chat = sync ? new Chat(touch) : undefined;
  // a speech bubble over every speaker: NPC lines bubble over that NPC (mission lines
  // bubble in mission2.ts over its local copies, seen only by the mission player),
  // our own written messages bubble over our own head too
  let ownBubble: { sprite: THREE.Sprite; until: number } | undefined;
  const ownSay = (text: string) => {
    if (ownBubble) { scene.remove(ownBubble.sprite); ownBubble.sprite.material.map?.dispose(); ownBubble.sprite.material.dispose(); }
    const sprite = bubbleSprite(text);
    scene.add(sprite);
    ownBubble = { sprite, until: performance.now() + bubbleSeconds(text) * 1000 };
  };
  if (chat) chat.onLine = (text, who) => {
    if (!who) return;
    const npc = companions.find((c) => c.persona.name === who);
    if (npc && !mission2Ref?.active) npc.say(text);
  };
  if (sync && chat) {
    let greeted = false;
    sync.onPlayers = (list) => {
      others.set(list);
      if (!greeted && sync.connected) { greeted = true;
        chat.add(roomChoice ? `Server privato ${showRoomCode(roomChoice)} · codice per gli amici` : 'Server globale');
        chat.add(list.length ? `Online: ${list.map((p) => p.name).join(', ')}` : 'Sei l’unico online per ora'); }
    };
    sync.onJoin = (p) => { others.add(p); chat.add(`${p.name} è entrato`);
      const greeter = companions[Math.abs([...p.name].reduce((a, c) => a + c.charCodeAt(0), 0)) % companions.length];
      if (greeter.brain.meet(p.name) > 1) chat.add(`Ciao di nuovo ${p.name}!`, greeter.persona.name);
      else chat.add(`Ciao ${p.name}, benvenuto a Carloforte! Io sono ${greeter.persona.name}.`, greeter.persona.name); };
    sync.onLeave = (p) => { others.remove(p.id); editor.remoteCarry(p.id, null); chat.add(`${p.name} è uscito`); };
    sync.onPose = (id, p) => { others.pose(id, p); editor.remoteCarry(id, p.carry); };
    sync.onChat = (name, text, id) => {
      chat.add(text, name);
      if (id !== sync.id) others.say(id, text);   // the bubble over their head
      else ownSay(text);   // and over our own
      const addressed = addressedToNpc(text);
      if (!addressed) return;
      const mine = id === sync.id;
      const p = mine ? { x: player.pos.x, z: player.pos.z } : sync.players.get(id);
      const npc = npcById(addressed.id);
      museDo(parseMuseCommand(addressed.rest), { x: p?.x ?? npc.brain.x, z: p?.z ?? npc.brain.z }, name, mine, addressed.id, id);
    };
    sync.onMuse = (m) => {   // Andrea's Muse answered from the inbox (server /admin/muse-reply or MCP command)
      const npc = npcById(typeof m.npc === 'string' ? m.npc.toLowerCase() : 'lisanna');
      const deliver = () => {
        if (typeof m.text === 'string' && m.text) chat.add(m.text, npc.persona.name);
        const cmd = typeof m.cmd === 'string' ? parseMuseCommand(m.cmd) : null;
        if (!npcAuthority()) return;   // the host executes her commands for everybody (#338)
        if (cmd && cmd.k !== 'unknown') npc.command(cmd, { x: player.pos.x, z: player.pos.z });
        else if (typeof m.place === 'string') {
          const place = MUSE_PLACES.find((pl) => pl.id === m.place);
          if (place) npc.command({ k: 'teleport', place }, { x: player.pos.x, z: player.pos.z });
        }
      };
      // an answer to an off-script question lands after her thinking line, never before;
      // a spontaneous command (nothing pending) goes through at once
      const gate = thinking.get(npc.persona.id);
      if (gate) gate.answer(deliver); else deliver();
    };
    // the others' shots: recoil, flash and tracer from their gun, the bang (later and duller far away)
    sync.onShot = (id, o, e, hit, weapon, npcHitId, npcDmg) => {
      flamingoRef?.onShot(o, e, false);
      const from = others.fired(id) ?? new THREE.Vector3(...o), to = new THREE.Vector3(...e);
      // their shot through a car window breaks it here too, as on their screen
      const dir = to.clone().sub(new THREE.Vector3(...o)), len = dir.length();
      if (len > 0.1) {
        dir.normalize();
        const car = [fleet.shoot(o, [dir.x, dir.y, dir.z], len), others.shootCar(o, [dir.x, dir.y, dir.z], len),
          driving.shootCar(o, [dir.x, dir.y, dir.z], len),
          ...allNpcs.map((c) => c.shootCar(o, [dir.x, dir.y, dir.z], len))].filter(Boolean).sort((a, b) => a!.t - b!.t)[0];
        if (car) {
          car.breakIt(true, weapon);   // remote: glass or body; the shooter already told the server
          if (car.pane) {
            const at = new THREE.Vector3(...o).addScaledVector(dir, car.t);
            shotFx.puff(at, 0xcfe8ff, 0.55);
            driving.glassFx(at, dir);
          }
        }
      }
      // a companion shot at retaliates on the shooter, on this client too (aggro.ts);
      // her health is kept here as on the shooter's client, from the same segment, so
      // she falls (and stops) for everybody, not only for who shot her. A shot whose
      // muzzle is nowhere near the shooter is a companion's own (a commanded hunt is
      // relayed under the commander's id) and never turns her on the commander.
      const shooter = sync.players.get(id);
      if (shooter && shooter.x !== undefined && shooter.y !== undefined && shooter.z !== undefined
        && Math.hypot(o[0] - shooter.x, o[1] - (shooter.y + 1.4), o[2] - shooter.z) < 4) {
        const dl = Math.hypot(e[0] - o[0], e[1] - o[1], e[2] - o[2]);
        for (const c of allNpcs) {
          if (c.brain.dead) continue;
          const tp = c.targetPos();
          const h = dl > 0.1 ? hitPlayer(o, [(e[0] - o[0]) / dl, (e[1] - o[1]) / dl, (e[2] - o[2]) / dl], dl, tp) : null;
          if (npcAuthority() && h && c.brain.hurt(damageFor(h.part, h.t, weapon)) && c !== patrolNpc) npcChat('A terra… rinasco tra poco.', c);
          else if (npcAuthority() && !h && npcHitId === c.persona.id && npcDmg && c.brain.hurt(npcDmg) && c !== patrolNpc) npcChat('A terra… rinasco tra poco.', c);
          if (!c.brain.dead && shotThreatensNpc(o, e, tp))
            triggerAggro(c, id, { x: shooter.x, z: shooter.z }, shooter.name);
        }
      }
      shotFx.shot(from, to, hit ? 'player' : 'world');
      const rel = from.clone().sub(camera.position), right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      gunAudio.bang(rel.length(), rel.clone().normalize().dot(right), weapon === 'smg',
        noiseBehind(player.yaw, rel.x, rel.z));
    };
    sync.onHp = (id, hp, by) => { others.setHp(id, hp); gunplay.onHp(id, hp, by); };
    sync.onKill = (id, by, part) => { others.setDead(id, true); gunplay.onKill(id, by, part); };
    sync.onSpawn = (id, i) => { others.setDead(id, false); gunplay.onSpawn(id, i); };
    sync.onReload = (id, weapon) => {
      others.reloading(id, weapon);
      // their magazine clicks, positional within 50 m (issue #314)
      const head = others.head(id);
      if (head) {
        const dx = head.x - camera.position.x, dz = head.z - camera.position.z;
        gunAudio.reloadAt(Math.hypot(dx, head.y - camera.position.y, dz), noisePan(player.yaw, dx, dz),
          noiseBehind(player.yaw, dx, dz));
      }
    };
    sync.onBoom = (id, at) => { fleet.burstVisual(id); carExploded(id, at, false, false); };
    sync.onRunOver = (id, by, vx, vz) => {
      if (id === sync.id) knockMe(vx, vz, others.name(by) ?? 'qualcuno');
      else if (id.startsWith('npc:')) {
        const c = npcById(id.slice(4));
        if (npcAuthority() && c.brain.runOver(vx, vz)) npcChat('Mi hanno investita… rinasco tra poco.', c);
      } else others.knock(id, vx, vz);
    };
    // cars the players left about the island (all of them on connecting): there, with their window broken
    fleet.onShotGlass = (c) => sync.leftCar(c);   // our shot panes stay broken for everybody (s: 1)
    sync.onCars = (list, full) => { const l = list.filter((c) => c.id !== driving.parked?.id); if (full) fleet.resetLeft(l); else fleet.placeLeft(l); };
    // the boats the players left somewhere (all of them on connecting, maybe while the island was loading)
    sync.onBoats = (list, full) => boatDrive?.place(list, full);
    sync.onHeli = (h) => heli?.setRemote(h); if (sync.heliState) heli?.setRemote(sync.heliState);
    boatDrive.place([...sync.boats.values()], true);
    // the server's answer to a request for a passenger seat
    sync.onSeat = (ok, car, seat, why) => driving.seatAck(ok, car, seat, why);
    sync.onBoards = (b) => race.boards(b);
    sync.onRecord = (r, name, time) => race.record(r, name, time);
    sync.onRally = (m) => race.onRally(m);
    if (sync.rallies) race.onRally(sync.rallies);
    chat.onSend = (t) => sync.chat(t);
    chat.canOpen = () => entered && pause.hidden && !!menu.hidden && !race.dialogOpen && !flyRef?.dialogOpen && !editor.inventoryOpen;
    chat.onOpenChange = (open) => {
      if (open) { pause.hidden = true; return; }
      // back into the game; if the browser refuses the lock (too soon after Esc), the
      // pause card waits for a click instead of leaving the player without either
      if (entered && !touch) void lock().then((ok) => { if (!ok && !chat?.open && menu.hidden) pause.hidden = false; });
    };
    if (sync.connected) sync.onPlayers([...sync.players.values()]);   // already connected while loading
  }
  // global voice: listening always on, T (🎤 on phones) toggles our microphone
  const voice = sync ? new Voice(sync) : undefined;
  if (voice) {
    voice.onMessage = (m) => chat?.add(m);
    voice.onPose = (id, raw) => { const p = peerPose(raw, sync?.players.get(id)); if (p) others.pose(id, p); };
    addEventListener('keydown', (e) => { if (e.code === 'KeyT' && !devMode && !(e.target instanceof HTMLInputElement)) voice.toggle().then(() => micBtn?.classList.toggle('active', voice.enabled)); });
  }
  let micBtn: HTMLButtonElement | undefined;
  // the 🎤 level bar while the microphone is on: if it does not move while you speak, the
  // microphone is not hearing you (wrong device, hardware mute) -- voice.ts also warns in chat
  let micLevelEl: HTMLDivElement | undefined, micFill: HTMLElement | undefined;
  if (voice) {
    micLevelEl = document.createElement('div');
    micLevelEl.id = 'mic-level';
    micLevelEl.hidden = true;
    micLevelEl.innerHTML = '🎤<span class="mic-track"><span class="mic-fill"></span></span>';
    document.body.append(micLevelEl);
    micFill = micLevelEl.querySelector('.mic-fill') as HTMLElement;
  }
  (window as unknown as { sanpietro: unknown }).sanpietro = { voice, sync, daynight, editor };   // for the browser console and tests
  if (voice && touch) {
    micBtn = document.createElement('button'); micBtn.id = 't-mic';
    micBtn.addEventListener('touchend', (e) => { e.preventDefault(); voice.toggle().then(() => {
      micBtn!.classList.toggle('active', voice.enabled);
      micBtn!.textContent = voice.enabled ? '🎤 Microfono: sì' : '🎤 Microfono: no';
    }); });
    toSettings(micBtn, '🎤 Microfono: no');
  }
  // emotes (B or 😀, keys 1-4): wave, point, sit (on a bench or chair nearby, else on the ground), dance;
  // the others see them through the pose (e/q). Moving, aiming, driving, editing or dying cancels.
  type EmoteKind = 'wave' | 'point' | 'sit' | 'dance';
  let emote: { id: EmoteId; seq: number; until: number; seat?: { exitX: number; exitZ: number; heading: number } } | null = null;
  let emoteSeq = 0;
  const ringSeat = () => {
    // the ring benches round the trees of Piazza della Repubblica (hero.ts): sit facing out, anywhere round
    const occupied = [...(sync?.players.values() ?? [])].filter((p) => p.e === EMOTES.sit && p.x !== undefined)
      .map((p) => ({ x: p.x!, z: p.z! }));
    let best: { x: number; y: number; z: number; heading: number; exitX: number; exitZ: number } | undefined, bd = 1.8;
    for (const h of heroes.heroes) {
      if (!h.benches) continue;
      for (const t of h.trees) {
        if (!t.bench || !editor.objectIntactAt(t.x, t.z, 'panchina_anello')) continue;
        const a = Math.atan2(player.pos.z - t.z, player.pos.x - t.x);
        const sx = t.x + Math.cos(a) * t.bench, sz = t.z + Math.sin(a) * t.bench;
        const d = Math.hypot(sx - player.pos.x, sz - player.pos.z);
        if (d >= bd || occupied.some((o) => Math.hypot(o.x - sx, o.z - sz) < 0.5)) continue;
        bd = d;
        best = { x: sx, y: t.y, z: sz, heading: Math.atan2(-Math.cos(a), -Math.sin(a)),
          exitX: t.x + Math.cos(a) * (t.bench + 0.9), exitZ: t.z + Math.sin(a) * (t.bench + 0.9) };
      }
    }
    return best;
  };
  const startEmote = (kind: EmoteKind) => {
    if (!entered || gunplay.dead || driving.busy || editor.active || editor.carryInfo() || player.fly
      || player.mode !== Mode.Ground || character.moveSpeed > 0.6) return;
    if (emote && ((kind === 'sit' && (emote.id === EMOTES.sit || emote.id === EMOTES.sitGround))
      || (kind === 'dance' && emote.id === EMOTES.dance))) { cancelEmote(true); return; }
    cancelEmote(true);
    let id: EmoteId = EMOTES[kind];
    let seat: { exitX: number; exitZ: number; heading: number } | undefined;
    if (kind === 'sit') {
      const occupied = [...(sync?.players.values() ?? [])].filter((p) => p.e === EMOTES.sit && p.x !== undefined)
        .map((p) => ({ x: p.x!, z: p.z! }));
      // nor on a companion's bar chair (#356)
      for (const c of companions) if (c.brain.sitting) occupied.push({ x: c.brain.x, z: c.brain.z });
      const anchor = editor.nearestSeat(player.pos.x, player.pos.z, occupied) ?? ringSeat();
      if (anchor) {
        id = EMOTES.sit;
        seat = anchor;
        player.pos.set(anchor.x, anchor.y + 1.7, anchor.z);
        player.seated = true;
        character.heading = anchor.heading;
      } else id = EMOTES.sitGround;
    }
    if (!seat) character.heading = player.yaw;
    emoteSeq = (emoteSeq + 1) % 1_000_000;
    const dur = EMOTE_DURATIONS[id];
    emote = { id, seq: emoteSeq, until: dur ? performance.now() / 1000 + dur : Infinity, seat };
    character.animator?.setEmote(id, emoteSeq, 0);
    gunplay.emoteActive = true;
  };
  cancelEmote = (standUp = true) => {
    if (!emote) return;
    const seat = emote.seat;
    emote = null;
    gunplay.emoteActive = false;
    character.animator?.setEmote(null);
    if (player.seated) {
      player.seated = false;
      if (standUp && seat) player.place(seat.exitX, seat.exitZ, seat.heading);
    }
  };
  const updateEmote = () => {
    if (!emote) return;
    if (performance.now() / 1000 >= emote.until || gunplay.dead || driving.busy || editor.active || editor.carryInfo()
      || player.fly || player.mode !== Mode.Ground || (character.moveSpeed > 0.8 && !player.seated)
      || Math.hypot(player.stick.x, player.stick.y) > 0.35 || Math.hypot(player.padStick.x, player.padStick.y) > 0.35) {
      cancelEmote(true);
      return;
    }
    character.animator?.setEmote(emote.id, emote.seq);
    if (character.animator && 'emotePitch' in character.animator) character.animator.emotePitch = player.pitch;
  };
  const takePhoto = () => {
    renderer.render(scene, camera);   // the HUD is DOM, so the canvas is the clean picture
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `sanpietro-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      chat?.add('Foto salvata 📷');
    }, 'image/png');
  };
  const bugs = bugPanel(syncUrl && syncUrl !== 'off' ? httpBase(syncUrl) : undefined, () => {
    renderer.render(scene, camera);
    const c = document.createElement('canvas');
    const scale = Math.min(1, 960 / canvas.width);
    c.width = Math.round(canvas.width * scale); c.height = Math.round(canvas.height * scale);
    c.getContext('2d')!.drawImage(canvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  }, () => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, hours: daynight.clock.hours, name: startScreen.profile?.name ?? '' }),
  (m) => chat?.add(m));
  applyPeaceful = (on, save) => {
    peaceful = on;
    gunplay.peaceful = on;
    sync?.setPeaceful(on);
    if (save) try { localStorage.setItem('sanpietro-peaceful', on ? '1' : '0'); } catch { /* private mode */ }
    renderPause();
  };
  const setPeaceful = (on: boolean) => {
    if (!zombieRules.canPeaceful(on)) { ruleSay(PEACE_REFUSED); renderPause(); return; }
    applyPeaceful(on, true);
    chat?.add(on ? '🕊 Modalità pacifica: non spari e nessuno può spararti' : 'Modalità pacifica spenta');
  };
  const emoteMenu = document.createElement('div');
  emoteMenu.id = 'emote-menu';
  emoteMenu.hidden = true;
  emoteMenu.innerHTML = [['wave', '👋 Saluta'], ['point', '👉 Indica'], ['sit', '🪑 Siediti'], ['dance', '💃 Balla'],
    ['photo', '📷 Foto'], ['peace', '🕊 Pacifico'], ['bug', '🐞 Segnala']]
    .map(([k, label]) => `<button type="button" data-emote="${k}">${label}</button>`).join('');
  document.body.appendChild(emoteMenu);
  const toggleEmoteMenu = (show?: boolean) => {
    emoteMenu.hidden = show === undefined ? !emoteMenu.hidden : !show;
    const b = emoteMenu.querySelector<HTMLButtonElement>('[data-emote="peace"]');
    if (b) { b.disabled = zombieRules.active; b.textContent = zombieRules.active ? '🕊 Pacifico (zombie: no)' : '🕊 Pacifico'; }
  };
  emoteMenu.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    toggleEmoteMenu(false);
    if (b.dataset.emote === 'bug') { if (document.pointerLockElement) document.exitPointerLock(); bugs.open(); return; }
    if (b.dataset.emote === 'photo') takePhoto();
    else if (b.dataset.emote === 'peace') setPeaceful(!peaceful);
    else startEmote(b.dataset.emote as EmoteKind);
    if (!touch) lock();
  });
  if (touch) {
    const b = document.createElement('button');
    b.id = 't-emote';
    b.addEventListener('touchend', (e) => { e.preventDefault(); pause.hidden = true; toggleEmoteMenu(true); });
    toSettings(b, '😀 Emote e foto');
  }
  addEventListener('keydown', (e) => {
    if (!entered || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.repeat) return;
    if (e.code === 'KeyB') toggleEmoteMenu();
    else if (e.code === 'Digit1') startEmote('wave');
    else if (e.code === 'Digit2') startEmote('point');
    else if (e.code === 'Digit3') startEmote('sit');
    else if (e.code === 'Digit4') startEmote('dance');
    // E during mission 2 is the mission's interact (sit at the bar): the same keydown that
    // seats the player must not cancel the sit emote it just started
    else if (emote && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyC', 'KeyF', 'KeyE'].includes(e.code)
      && !(e.code === 'KeyE' && mission2.active)) cancelEmote(true);
  });

  // The pause menu's live controls, one tab each: the game tab's peaceful/photo/time-of-day, the
  // graphics tab's quality tiers, and the server tab (the same choices as the loading bar, plus
  // the private server's time). Rebuilt on every open so the labels always say the current state.
  let setQuality: (c: Choice) => void = () => {};
  const GFX_NOTES: Record<Choice, string> = {
    auto: 'Consigliata: il gioco sceglie in base al dispositivo e si adatta se rallenta.',
    low: 'Più fluida e leggera: per telefoni e computer datati, risparmia batteria.',
    medium: 'L’equilibrio di sempre: dettaglio pieno, senza effetti extra.',
    high: 'Ombre più nitide, bloom e riflessi del cielo su vetri e metalli: per schede grafiche forti.',
  };
  const renderPause = () => {
    // Gara, only while a race is on: the three HUD actions with their names written out
    const info = raceRef?.raceInfo ?? null;
    const flyInfo = flyRef?.active ? flyRef.state : null;
    const canRefly = devMode || !sync || !!sync.admin;   // Andrea/admin: redo the flight mission to check it
    pauseMenu.setVisible('race', !!info || !!flyInfo || canRefly);
    const raceEl = document.getElementById('p-race');
    const flyHtml = !flyInfo ? (!canRefly ? '' :
      `<h2>✈ Prima missione: il volo</h2><p class="gfx-note">Già completata: normalmente non viene riproposta. Da admin puoi rifarla per controllare che sia tutto a posto.</p>` +
      `<div class="p-race-actions"><button type="button" data-fly-action="replay"><b>↻ Rifai la missione di volo</b><small>La compagna più vicina arriva a proportela, come la prima volta. Oppure scrivi in chat: «Lisanna rifai missione volo».</small></button></div>`) :
      `<h2>✈ Prima missione: il volo</h2><p class="gfx-note">Cerchio ${Math.min(flyInfo.next + 1, flyInfo.rings)}/${flyInfo.rings}, tempo rimanente ${Math.floor(flyInfo.timeLeft / 60)}:${String(flyInfo.timeLeft % 60).padStart(2, '0')}.</p>` +
      `<div class="p-race-actions"><button type="button" data-fly-action="cancel"><b>✕ Annulla la missione di volo</b><small>Nessun malus: ${flyInfo.npc ?? 'Lisanna'} te la ripropone più tardi.</small></button></div>`;
    if (raceEl) raceEl.innerHTML = flyHtml + (!info ? '' :
      `<h2>🏁 ${esc(info.name)}</h2><p class="gfx-note">${info.grouped ? 'Gara di gruppo in corso.' : 'Gara in corso.'}</p>` +
      `<div class="p-race-actions">` +
      `<button type="button" data-race-action="checkpoint" ${info.phase === 'racing' ? '' : 'disabled'}><b>⟲ Torna all'ultimo checkpoint (R)</b><small>La macchina torna sull'ultimo checkpoint passato, il tempo continua a scorrere.</small></button>` +
      `<button type="button" data-race-action="restart"><b>↻ ${info.grouped ? 'Torna in pista' : 'Rifai la gara'}</b><small>${info.grouped ? 'Una gara di gruppo non riparte: torni sull\'ultimo checkpoint.' : 'Di nuovo alla statua, conto alla rovescia e via.'}</small></button>` +
      `<button type="button" data-race-action="cancel"><b>✕ ${info.grouped ? 'Esci dalla gara di gruppo' : 'Annulla la gara'}</b><small>${info.grouped ? 'Lasci il gruppo, la macchina resta dov\'è.' : 'La gara finisce qui, la macchina resta dov\'è.'}</small></button></div>`);
    const srv = document.getElementById('p-server');
    const soc = document.getElementById('p-social');
    const gfx = document.getElementById('p-graphics');
    if (!srv || !soc || !gfx) return;
    const timeBtns = canSetTime()
      ? `<div class="prow2"><span>Ora${inPrivate() ? ' per tutti' : ''}:</span>${[['Ciclo', ''], ['Giorno', '11'], ['Tramonto', '18'], ['Notte', '22']]
          .map(([label, h]) => `<button type="button" data-time="${h}">${label}</button>`).join('')}</div>` : '';
    srv.innerHTML = `<h2>${roomChoice ? `🔒 Server privato ${showRoomCode(roomChoice)}` : '🌍 Server globale'}</h2>
      <p class="gfx-note">${roomChoice
        ? 'Sei in un server privato: condividi il codice o il link di invito con chi vuoi far entrare.'
        : 'Sei sul server globale, con tutti gli altri giocatori. Crea un server privato per giocare solo con i tuoi amici.'}</p>
      <div class="prow2"><button type="button" data-srv="new">Nuovo server</button>
      <input id="p-code" placeholder="Codice amico" autocomplete="off" maxlength="40">
      <button type="button" data-srv="join">Join</button>
      ${roomChoice ? '<button type="button" data-srv="copy">Copia invito</button><button type="button" data-srv="global">Globale</button>' : ''}</div>${timeBtns}`;
    const peaceBtn = document.getElementById('p-peace');
    if (peaceBtn) {
      peaceBtn.textContent = zombieRules.active ? '🕊 Modalità pacifica: no (zombie)' : peaceful ? '🕊 Modalità pacifica: sì' : '🕊 Modalità pacifica: no';
      peaceBtn.classList.toggle('active', peaceful);
      (peaceBtn as HTMLButtonElement).disabled = zombieRules.active;
    }
    soc.innerHTML = `<div class="prow2"><button type="button" data-soc="peace" ${zombieRules.active ? 'disabled' : ''} class="${peaceful ? 'active' : ''}">${zombieRules.active ? '🕊 Pacifico: no (zombie)' : peaceful ? '🕊 Pacifico: sì' : '🕊 Pacifico: no'}</button>
      <button type="button" data-soc="photo">📷 Foto</button>
      <button type="button" data-soc="time">${inPrivate() ? `${clockIconEl.textContent} Ora per tutti` : `${TIME_MODES[timePref].icon} Ora per te: ${TIME_MODES[timePref].label}`}</button>
      <span class="hint2">B: emote (1 saluta, 2 indica, 3 siediti, 4 balla) · M: amici sulla mappa</span></div>`;
    gfx.innerHTML = `<h2>Qualità grafica</h2>
      <div class="gfx-grid">${(['auto', ...TIERS] as Choice[]).map((c) => `<button type="button" class="gfx-opt${c === quality ? ' active' : ''}" data-gfx="${c}" aria-pressed="${c === quality}">
        <b>${c === 'auto' ? `Automatica (${TIER_NAMES[tier].toLowerCase()})` : TIER_NAMES[c]}</b><small>${GFX_NOTES[c]}</small></button>`).join('')}</div>
      <div class="prow2"><button type="button" data-fps class="${fpsCounter.enabled ? 'active' : ''}" aria-pressed="${fpsCounter.enabled}">Contatore FPS: ${fpsCounter.enabled ? 'sì' : 'no'}</button>
      <span class="hint2">Tasto P per mostrarlo o nasconderlo in gioco.</span></div>
      <p class="gfx-note">La scelta si applica subito e resta salvata su questo dispositivo.</p>`;
  };
  pause.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const b = el.closest('button');
    if (!b || (!b.dataset.srv && !b.dataset.soc && !b.dataset.gfx && b.dataset.fps === undefined && b.dataset.time === undefined && !b.dataset.raceAction && !b.dataset.flyAction)) return;
    e.stopPropagation();
    if (b.dataset.flyAction) {
      if (b.dataset.flyAction === 'replay') flyRef?.replay();
      else flyRef?.cancel();
      renderPause();
      pause.hidden = true;
      if (!touch) void lock().then((ok) => { if (!ok && entered) { pause.hidden = false; renderPause(); } });
    }
    if (b.dataset.raceAction) {
      if (!raceRef?.active) { renderPause(); return; }   // stale tab after the race ended
      if (b.dataset.raceAction === 'checkpoint') raceRef.respawn();
      else if (b.dataset.raceAction === 'restart') raceRef.restart();
      else raceRef.cancel();
      renderPause();   // a cancelled race takes its tab away with it
      pause.hidden = true;
      if (!touch) void lock().then((ok) => { if (!ok && entered) { pause.hidden = false; renderPause(); } });
    }
    if (b.dataset.gfx) setQuality(b.dataset.gfx as Choice);
    else if (b.dataset.fps !== undefined) { toggleFps(); renderPause(); }
    else if (b.dataset.time !== undefined) {
      const h = b.dataset.time === '' ? null : Number(b.dataset.time);
      if (sync && !devMode) sync.setTime(h === null ? 'real' : 'fixed', h ?? undefined);
      else setSharedTime(h);
      chat?.add(`Ora per tutti: ${h === null ? 'ciclo' : `${h}:00`}`);
    } else if (b.dataset.srv === 'new') chooseRoom(newRoomCode());
    else if (b.dataset.srv === 'global') chooseRoom(null);
    else if (b.dataset.srv === 'join') {
      const code = cleanRoomCode((document.getElementById('p-code') as HTMLInputElement | null)?.value);
      if (code) chooseRoom(code); else chat?.add('Codice non valido: sono 8 lettere, es. ABCD-EFGH');
    } else if (b.dataset.srv === 'copy' && roomChoice) {
      const link = inviteUrl(location.href, roomChoice);
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(() => chat?.add('Invito copiato'), () => prompt('Link di invito', link));
      else prompt('Link di invito', link);
    } else if (b.dataset.soc === 'peace') setPeaceful(!peaceful);
    else if (b.dataset.soc === 'photo') takePhoto();
    else if (b.dataset.soc === 'time') { toggleTimePref(); showDayNightBtn(); renderPause(); }
  });
  renderPause();

  // controller and racing wheel (gamepad.ts): a standard pad on foot and in cars, wheel pedals when seated.
  // X by a car steals/gets in (or gets out), as F does; away from a car X is the editor's pick-up/put-down.
  const padToast = document.createElement('div');
  padToast.id = 'pad-toast'; padToast.hidden = true;
  document.body.appendChild(padToast);
  let padToastT = 0;
  const padSay = (msg: string) => {
    padToast.textContent = msg; padToast.hidden = false;
    clearTimeout(padToastT); padToastT = window.setTimeout(() => { padToast.hidden = true; }, 3800);
  };
  const padAction = (a: PadAction) => {
    gunAudio.resume(); driving.audio.resume(); others.engines.resume();
    if (a === 'interact') {
      if (mission2Ref?.interact()) return;
      if (flamingoRef?.interact()) return;
      if (heli?.interact()) return;
      if (sup?.interact()) return;
      void interior.interact().then((took) => {
        if (!took && !driving.interact() && editor.active) dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' }));
      });
    } else if (a === 'choice') interior.cycleChoice();
    else if (a === 'reload') gunplay.reload();
    else if (a === 'view') character.toggleView();
    else if (a === 'map') toggleMenu();
    else if (a === 'pause') {
      if (!touch && document.pointerLockElement) document.exitPointerLock();   // the pause card appears
      else { pause.hidden = false; if (raceRef?.active || flyRef?.active) pauseMenu.show('race'); renderPause(); }
    } else if (a === 'back') {
      if (bigmap.isOpen) closeMap();
      else { pause.hidden = true; lock(); }
    } else if (a === 'voice') voice?.toggle().then(() => micBtn?.classList.toggle('active', voice.enabled));
    else if (a === 'fly') player.toggleFly();
    else if (a === 'fire') gunplay.trigger();
    else if (a === 'autopilot') nav?.toggleAutopilot();
    else if (a === 'enter') startScreen.tryEnter();
  };
  gamepads = new Gamepads({
    onAction: padAction,
    say: padSay,
    seated: () => driving.busy,
    context: () => {
      const el = document.activeElement;
      const typing = el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLInputElement && ['text', 'search', ''].includes(el.type));
      if (document.hidden || typing) return 'blocked';
      if (!entered || startScreen.visible) return 'start';
      if (bigmap.isOpen || !pause.hidden) return 'menu';
      return 'game';
    },
  });
  mountPadSettings($('pad-settings'), gamepads);
  mountAudioSettings($('p-audio'));
  let poseT = 0, lastPose = '', npcLogT = 0;
  const minimap = params.has('top') || params.has('nomap') ? undefined : new Minimap(orthoTiles, touch, openMap);
  if (minimap && zombieRef) minimap.enemies = zombieRef.eachZombie;   // the horde's red dots
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') hud.hidden = !hud.hidden;
    if (e.code === 'KeyP' && !e.repeat && !(e.target instanceof HTMLInputElement)) toggleFps();
    if (devMode && (e.code === 'BracketRight' || e.code === 'BracketLeft' || e.code === 'KeyT')) {
      timePref = 'auto'; timeBlend = false; showTimePref();   // dev keys drive the shared time directly
      if (e.code === 'KeyT') { sharedHours = daynight.clock.hours; sharedSpeed = sharedSpeed === 1 ? 240 : 1; }
      else { sharedHours = daynight.clock.hours + (e.code === 'BracketRight' ? 1 : -1); }
      applyShared();
    }
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'KeyM') toggleMenu();
    if (e.code === 'KeyJ' && !e.repeat) nav?.toggleAutopilot();
    if (e.code === 'KeyK' && !e.repeat) { nav?.cancel(); refreshNavCancel(); }
  });
  const goto = params.get('place');
  if (goto) { const p = places.find((pl) => pl.name.toLowerCase().includes(goto.toLowerCase())); if (p) teleport(p); }

  // fit the drawing buffer to the canvas' real size, checked every frame: after a rotation iPhone (above all
  // as a Home screen app) reports the new size late, and an old portrait width left half the screen empty
  let fitW = 0, fitH = 0;
  const fit = (force = false) => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w > 0 && h > 0 && (force || w !== fitW || h !== fitH)) {
      fitW = w; fitH = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      post?.resize();
    }
  };
  addEventListener('resize', () => fit());
  addEventListener('orientationchange', () => setTimeout(fit, 300));

  const timer = new THREE.Timer();
  let streamT = 0;
  // dynamic resolution: the render scale follows the frame time (the way console games hold
  // their frame rate), down fast when frames run long, back up slowly with headroom. The HUD
  // and menus are DOM, so they stay sharp; only the 3D view softens, briefly.
  const drs = new DynamicResolution();
  const drsOn = !params.has('nodrs') && !params.has('near') && !params.has('top');
  // the GPU time of each frame, so the scale only follows the card (gputime.ts); ?nogputime for the old way
  const gpuTimer: GpuTimer | undefined = params.has('nogputime') ? undefined
    : isNodeBackend() ? webgpuHooks()?.createGpuTimer?.(renderer)
    : WebGLGpuTimer.create((renderer as THREE.WebGLRenderer).getContext() as WebGL2RenderingContext);
  // a quality tier at work: pixel ratio, shadow map, post-processing, all changed in place
  const applyTier = (t: Tier) => {
    tier = t;
    const spec = tierSpec(t, coarse);
    basePixelRatio = Math.min(devicePixelRatio, spec.pixelCap);
    renderer.setPixelRatio(basePixelRatio * drs.scale);
    if (sun.shadow.mapSize.x !== spec.shadowMap) {
      sun.shadow.map?.dispose(); sun.shadow.map = null;
      sun.shadow.mapSize.setScalar(spec.shadowMap);
      if (!isNodeBackend()) (renderer as THREE.WebGLRenderer).shadowMap.needsUpdate = true; else sun.shadow.needsUpdate = true;
    }
    if (spec.post && !post) post = makePost();
    else if (!spec.post && post) { post.dispose(); post = undefined; }
    useSkyLight(spec.ibl);
    useCascades(spec.cascades);
    relief.value = spec.relief ? 1 : 0;
    propCull.value = spec.detail;
    fit(true);
    renderPause();
  };
  setQuality = (c: Choice) => {
    quality = c;
    storeChoice(c);
    applyTier(c === 'auto' ? detected.tier : c);
    chat?.add(`Grafica: ${TIER_NAMES[c].toLowerCase()}${c === 'auto' ? ` (${TIER_NAMES[tier].toLowerCase()})` : ''}`);
  };
  // automatic quality: still too slow at the lowest render scale for a while, one tier down
  const tierGuard = new TierGuard();
  let frameNo = 0, mapT = 1, placeT = 1, playersT = 1;
  let placeShown = 0;   // the timer that hides the place name again on a phone
  const texel = (2 * S) / sun.shadow.mapSize.x;
  // ?top=x0,z0,x1,z1: orthographic view straight down on that box, north up, nothing but the scene
  // (scripts/compare_ortho.py puts it side by side with the orthophoto of the same box)
  const topBox = params.get('top')?.split(',').map(Number);
  let topCam: THREE.OrthographicCamera | undefined;
  if (topBox && topBox.length === 4 && topBox.every(Number.isFinite)) {
    const [x0, z0, x1, z1] = topBox;
    const w = Math.abs(x1 - x0), h = Math.abs(z1 - z0);
    topCam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 3000);
    topCam.position.set((x0 + x1) / 2, 1000, (z0 + z1) / 2);
    topCam.up.set(0, 0, -1);
    topCam.lookAt((x0 + x1) / 2, 0, (z0 + z1) / 2);
    topCam.updateProjectionMatrix();
    // ?lean=kx,kz: shear x += kx*y, z += kz*y, the relief displacement of the aerial photo (it is not a
    // true orthophoto: a roof h metres up appears h*(kx, kz) away from its foot), so roofs line up with it
    const lean = (params.get('lean') ?? '0,0').split(',').map(Number);
    if (lean.length === 2 && (lean[0] || lean[1])) {
      topCam.updateMatrixWorld();
      const shear = new THREE.Matrix4().set(1, lean[0], 0, 0, 0, 1, 0, 0, 0, lean[1], 1, 0, 0, 0, 0, 1);
      const view = topCam.matrixWorldInverse.clone().multiply(shear);
      topCam.matrixAutoUpdate = false;
      topCam.matrixWorld.copy(view).invert();
      topCam.matrixWorldInverse.copy(view);
      topCam.matrixWorldAutoUpdate = false;
    }
    for (const el of Array.from(document.body.children)) if (el !== canvas) (el as HTMLElement).style.display = 'none';
  }

  // ?stats: triangles drawn per scene group and per hero child, printed on the console (scripts/scene_stats.mjs)
  if (params.has('stats')) {
    const tris = (o: THREE.Object3D) => {
      let t = 0;
      o.traverseVisible((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        const g = m.geometry;
        const n = (g.index ? g.index.count : g.attributes.position.count) / 3;
        t += n * ((c as THREE.InstancedMesh).isInstancedMesh ? (c as THREE.InstancedMesh).count : 1);
      });
      return t;
    };
    setTimeout(() => {
      const named: [string, THREE.Object3D][] = [['terrain', terrain.group], ['buildings', buildings], ['walls', walls.group],
        ['trees', trees.group], ['boats', boats.group], ['heroes', heroes.group], ['models', community.group]];
      const out: Record<string, number> = {};
      for (const [k, o] of named) out[k] = Math.round(tris(o) / 1000);
      const kids: Record<string, number> = {};
      heroes.group.children.forEach((c) => { const k = c.name || c.type + ':' + (c.children[0]?.name ?? ''); kids[k] = (kids[k] ?? 0) + tris(c); });
      const top = Object.entries(kids).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}=${Math.round(v / 1000)}k`);
      console.log('STATS ktris ' + JSON.stringify(out) + ' heroTop ' + top.join(' '));
    }, 20000);
  }

  // the GPU made ready for what has not been drawn yet, a few ms a frame (warmup.ts): shaders, textures and geometry
  // of everything that arrives in the scene, before a turn of the camera brings it into view. ?nowarm: off, to compare
  const warmup = new Warmup(renderer, coarse ? PHONE_BUDGET : DESKTOP_BUDGET);
  warmup.enabled = !params.has('nowarm');
  warmup.watch(scene, () => topCam ?? camera, { offscreen: () => !!post, see, alternates: () => lampLights.all });
  warmup.watch(gunplay.vmScene, () => gunplay.vmCam);

  // positional sound sources reused every frame (issue #314): one per companion, one helicopter
  const npcEngines: EngineSource[] = [];
  const npcEnginePool: EngineSource[] = allNpcs.map((c) => ({ id: `npc:${c.persona.id}`, x: 0, z: 0, rpm: 0, v: 0 }));
  const heliEngine: EngineSource = { id: 'helicopter', x: 0, z: 0, rpm: 0, v: 0, kind: 'helicopter' };
  let lastPending = -1;
  const underwater = document.createElement('div');
  underwater.id = 'underwater'; underwater.hidden = true;
  document.body.appendChild(underwater);
  function frame() {
    gpuTimer?.begin();
    fit();
    timer.update();
    const rawDt = timer.getDelta();
    const dt = Math.min(rawDt, 0.1);
    const t = timer.getElapsed();
    propInstances.update(dt, camera.position);
    pumpUploads(renderer, 4);                 // terrain textures to the GPU, ~4 ms a frame (texload.ts)
    warmup.pump(dt);                          // shaders, textures, geometry of what is not drawn yet (warmup.ts)
    patches.pump(0.6);                        // the detailed areas' paving, for the cars' grip (car/surface.ts)
    const pad = gamepads?.update();
    if (pad) {
      player.padStick = pad.move;
      player.padJump = pad.jump;
      player.padDive = pad.dive;
      player.padSprint = pad.sprint;
      // right stick (or the wheel's paddles): on foot it looks, in a car car/drive.ts reads the
      // yaw/pitch it moved as a look around the car
      if (pad.look.x || pad.look.y) {
        player.yaw -= pad.look.x * dt * 2.6;
        player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - pad.look.y * dt * 1.9));
      }
      gunplay.aimPad = pad.aim;
      gunplay.padHeld = pad.fire;
      driving.padInput = pad.drive;
      driving.padPrompt = pad.kind ?? '';
      if (driving.driving && pad.drive.handbrake && driving.car && Math.abs(driving.car.speed) > 3) gamepads?.rumble(0.25, 90);
    }
    updateEmote();
    gunplay.actionMode = interior.actionActive;
    gunplay.update(dt);
    // the ferry loop (#363): pose from the wall clock (the same for everybody), decks and walls follow,
    // and whoever is aboard (on foot, driving, or a car left on the car deck) travels with her
    {
      const epoch = ferryClock(t);
      const pose = ferryPoseAt(epoch);
      ferryWake.update(epoch, player.pos.x, player.pos.z, daynight.night.value);
      const prev = ferryPose;
      const moved = Math.hypot(pose.x - prev.x, pose.z - prev.z) + Math.abs(pose.yaw - prev.yaw) * 40
        + Math.abs(pose.rampUp - prev.rampUp);
      if (moved > 0.001) {
        const carry = (x: number, z: number): [number, number] => {
          const dx = x - prev.x, dz = z - prev.z, c0 = Math.cos(prev.yaw), s0 = Math.sin(prev.yaw);
          const lx = dx * c0 - dz * s0, lz = dx * s0 + dz * c0;
          const c1 = Math.cos(pose.yaw), s1 = Math.sin(pose.yaw);
          return [pose.x + lx * c1 + lz * s1, pose.z - lx * s1 + lz * c1];
        };
        const aboard = (x: number, z: number, y: number) => {
          const dx = x - prev.x, dz = z - prev.z, c0 = Math.cos(prev.yaw), s0 = Math.sin(prev.yaw);
          const lx = dx * c0 - dz * s0, lz = dx * s0 + dz * c0;
          return Math.abs(lx) <= 9.2 && lz >= -40 && lz <= 45 && y > -0.6 && y < 18;
        };
        const dyaw = pose.yaw - prev.yaw;
        if (!player.fly && aboard(player.pos.x, player.pos.z, player.pos.y - 1.7) && !driving.driving) {
          [player.pos.x, player.pos.z] = carry(player.pos.x, player.pos.z);
          player.yaw += dyaw;
        }
        if (driving.driving && driving.car) {
          const [cx, cz] = driving.car.centre();
          if (aboard(cx, cz, driving.car.y)) {
            [driving.car.x, driving.car.z] = carry(driving.car.x, driving.car.z);
            driving.car.yaw += dyaw;
          }
        }
        for (const c of fleet.cars) {
          if (driving.driving && driving.parked?.id === c.id) continue;
          const at = fleet.where(c.id);
          if (!at || !aboard(at.x, at.z, at.y)) continue;
          const [nx, nz] = carry(at.x, at.z);
          fleet.leave(c.id, { ...at, x: nx, z: nz, yaw: at.yaw + dyaw });
          if (pose.phase === 'docked' && prev.phase !== 'docked')
            sync?.leftCar({ id: c.id, x: nx, y: at.y, z: nz, yaw: at.yaw + dyaw, g: at.glass, dm: at.dm });
        }
        ferry.setPose(pose.x, pose.z, pose.yaw, pose.rampUp);
      }
      // floors and walls are only needed near her: rebuilding their grids every frame while she
      // crosses the bay would cost phones for nothing (they refresh again as you approach)
      const deckKey = `${pose.x.toFixed(1)},${pose.z.toFixed(1)},${pose.yaw.toFixed(3)},${pose.rampUp.toFixed(3)}`;
      if (deckKey !== ferryDeckKey && Math.hypot(player.pos.x - pose.x, player.pos.z - pose.z) < 320) {
        ferryDeckKey = deckKey;
        ferry.setPose(pose.x, pose.z, pose.yaw, pose.rampUp);
        terrain.decks.set('ferry', ferry.floors);
        terrain.colliders.set('ferry', [...ferry.walls, ...ferry.circles]);
      }
      if (pose.phase !== prev.phase && Math.hypot(player.pos.x - pose.x, player.pos.z - pose.z) < 400) {
        const berthName = pose.berth === 0 ? 'sud' : 'nord';
        if (pose.phase === 'warning') chat?.add(`⛴️ Il traghetto parte tra un minuto dalla banchina ${berthName}: il portellone si sta per chiudere`);
        if (pose.phase === 'departing') chat?.add('⛴️ Il traghetto è partito verso Calasetta/Portoscuso: si allontanerà fino a sparire, tra una ventina di minuti un traghetto attracca all\'altra banchina');
        if (pose.phase === 'docked') chat?.add(`⛴️ Il traghetto è attraccato alla banchina ${berthName}: portellone in apertura`);
        if (pose.phase === 'warning' || pose.phase === 'departing' || pose.phase === 'docked') {
          // the ship's horn, two low notes, quieter with distance (effects volume, #361)
          try {
            const ctx = new AudioContext();
            const dist = Math.hypot(player.pos.x - pose.x, player.pos.z - pose.z);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(Math.min(0.16, 14 / Math.max(30, dist)), ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.6);
            gain.connect(audioOut(ctx, 'effects'));
            for (const f of [98, 147]) {
              const osc = ctx.createOscillator();
              osc.type = 'sawtooth'; osc.frequency.value = f;
              const filter = ctx.createBiquadFilter();
              filter.type = 'lowpass'; filter.frequency.value = 420;
              osc.connect(filter).connect(gain);
              osc.start(); osc.stop(ctx.currentTime + 1.6);
            }
          } catch { /* no audio yet: the chat message already said it */ }
        }
      }
      ferryPose = pose;
    }
    player.update(dt);
    interior.update();
    heli?.update(dt);
    sup?.update(dt);
    if (heli) companions.forEach((c, i) => {
      if (c.brain.mode === 'passenger' && heli.busy) {
        // glued to her seat, turning with the helicopter (musenpc.ts heliSeat, npc.ts place)
        const seat = heli.seatWorld(i + 1);
        c.brain.heliSeat = { x: seat.x, z: seat.z, heading: heli.state.yaw,
          pitch: heli.state.pitch, roll: heli.state.roll,
          alt: Math.max(0, seat.y - terrain.heightAt(seat.x, seat.z)) };
      } else if (c.brain.heliSeat) c.brain.heliSeat = null;
    });
    // breakable signs / lamp posts / small trees (#342): checked just before
    // the vehicle moves, with the speed it is about to hit with; a fall slows
    // and slews it and dents the zone that hit, a tap only bends the post
    if (driving.driving && driving.car && !driving.car.spec.bike) {
      const car = driving.car, [cx, cz] = car.centre();
      const f = car.fwd(), l = car.left();
      const hit = breakables.checkVehicle({ id: 'player', x: cx, z: cz, yaw: car.yaw,
        vx: car.vx * f[0] + car.vy * l[0], vz: car.vx * f[1] + car.vy * l[1],
        halfL: car.spec.L / 2, halfW: car.spec.W / 2, dt });
      if (hit) breakables.resumeAudio();
      if (hit && hit.outcome.falls) {
        car.vx *= hit.outcome.keep; car.vy *= hit.outcome.keep;
        car.r += hit.outcome.yawKick;
        car.impact = Math.max(car.impact, hit.outcome.damageSpeed);
        car.impactT = 0; car.impactAt = [hit.x, hit.z];
      }
    }
    for (const c of allNpcs) {
      const b = c.brain;
      if (b.dead || b.vehicle !== 'car' || b.tripPhase !== 'ride') continue;
      const fx = -Math.sin(b.vehicleHeading), fz = -Math.cos(b.vehicleHeading);
      const hit = breakables.checkVehicle({ id: `npc:${c.persona.id}`, x: b.vehicleX, z: b.vehicleZ,
        yaw: b.vehicleHeading, vx: fx * b.vehicleSpeed, vz: fz * b.vehicleSpeed,
        halfL: 2.0, halfW: 0.9, dt });
      if (hit && hit.outcome.falls)
        b.knockBreakable(hit.outcome.keep, hit.outcome.yawKick, hit.outcome.damageSpeed, hit.x, hit.z);
    }
    driving.update(dt);
    breakables.update(dt, [
      { x: player.pos.x, z: player.pos.z },
      ...(sync ? [...sync.players.values()].filter((p) => p.x !== undefined && p.z !== undefined)
        .map((p) => ({ x: p.x!, z: p.z! })) : []),
    ]);
    checkRunOvers(dt);
    stepMyKnock(dt);
    nav?.update(dt, t);
    character.update(dt);
    // everybody leaves footprints on the beach: the player and the companions
    sandFx.update(dt, [
      ...(player.fly || player.seated || player.riding || sup?.busy ? [] :
        [{ id: 'player', x: player.pos.x, z: player.pos.z, heading: character.heading,
           speed: character.moveSpeed, grounded: player.mode === Mode.Ground }]),
      ...allNpcs.filter((c) => !c.brain.dead && !c.brain.vehicle && !c.brain.seated && c.brain.alt < 0.5)
        .map((c) => ({ id: c.persona.id, x: c.brain.x, z: c.brain.z, heading: c.brain.heading,
          speed: c.brain.speed, grounded: c.brain.alt < 0.1 })),
    ]);
    boatDrive?.update(dt);
    fleet.update(dt, camera.position.x, camera.position.z, camera.position.y);
    editor.update();
    paint.update(player.pos.x, player.pos.z);
    lampLights.update(dt, editor, player.pos.x, player.pos.z, community.lights);
    { const v = (topCam ?? camera).position; islandLamps.update(v.x, v.y, v.z); }   // by distance (daynight.ts pickLamps)
    if (heli) others.heliPose = heli.state;
    // companion NPCs on a trip: their vehicle too, positional within 50 m like other players
    // (issue #314) — car, scooter, boat and helicopter alike; and the shared helicopter's rotor,
    // whoever is flying it (its height counts: 60 m overhead is beyond the range)
    npcEngines.length = 0;
    for (let i = 0; i < allNpcs.length; i++) {
      const b = allNpcs[i].brain;
      if (b.dead || !b.vehicle || b.tripPhase !== 'ride') continue;
      const src = npcEnginePool[i], speed = Math.abs(b.speed);
      src.x = b.vehicleX; src.z = b.vehicleZ; src.v = b.speed; src.kind = b.vehicle;
      src.alarm = false; src.cranking = false;
      src.y = b.vehicle === 'helicopter' ? terrain.heightAt(b.vehicleX, b.vehicleZ) + b.vehicleAlt
        : b.vehicle === 'boat' ? 1 : undefined;
      src.rpm = b.vehicle === 'helicopter' ? 600 + b.rotor * 3600
        : b.vehicle === 'boat' ? 1500 + speed * 260
        : b.vehicle === 'scooter' ? 1100 + Math.min(5200, speed * 420)
        : 900 + Math.min(4200, speed * 320);
      npcEngines.push(src);
    }
    if (heli && heli.state.rotor > 0.03) {
      const h = heli.state;
      heliEngine.x = h.x; heliEngine.y = h.y; heliEngine.z = h.z;
      heliEngine.rpm = 600 + h.rotor * 3600;
      heliEngine.v = Math.hypot(h.vx, h.vz);
      npcEngines.push(heliEngine);
    }
    others.update(dt, player.pos.x, player.pos.z, player.yaw, npcEngines, player.pos.y);
    // during the zombie horde the town is empty: Lisanna, Sara and the others, and the people standing about, are
    // gone (hidden and still, their colliders and map markers too) until the game is over
    const hordeOn = !!zombieRef?.active;
    npcs.group.visible = !hordeOn;
    for (const c of allNpcs) c.root.visible = !hordeOn;   // Lisanna & co. are gone too, not standing frozen
    if (!hordeOn) {
      npcs.update(dt, player.pos.x, player.pos.z);
      balconyGuy.update(dt, player.pos.x, player.pos.y, player.pos.z);
      // everybody who can walk past the Via Garibaldi 27 door and set off his
      // line: the local player, the other players online and the NPC
      // companions (with the patrol). Only gathered while the local player is
      // near enough to see the bubble, so the list costs nothing elsewhere.
      const garibaldiPassers = Math.hypot(player.pos.x - GARIBALDI_27.doorX,
        player.pos.z - GARIBALDI_27.facadeZ) < 80 ? [
        { id: 'local-player', x: player.pos.x, z: player.pos.z },
        ...(sync ? [...sync.players.values()].flatMap((p) => p.id !== sync.id && !p.dead
          && p.x !== undefined && p.z !== undefined && !p.fly
          ? [{ id: p.id, x: p.x, z: p.z }] : []) : []),
        ...allNpcs.filter((c) => !c.brain.dead).map((c) => ({
          id: c.persona.id,
          x: c.brain.vehicle ? c.brain.vehicleX : c.brain.x,
          z: c.brain.vehicle ? c.brain.vehicleZ : c.brain.z,
        })),
      ] : [];
      garibaldiGuy.update(dt, player.pos.x, player.pos.y, player.pos.z, garibaldiPassers);
    }
    else { balconyGuy.group.visible = false; garibaldiGuy.group.visible = false; }
    zombieRef?.update(dt);
    updateBarOutings(companions, dt, entered && !hordeOn && npcAuthority());
    // traffic for a companion at the wheel (#324): every other solid thing on
    // the road as a box with its velocity — the other companions' rides, the
    // local player's car, the remote players' cars from their poses, and
    // everybody on foot. Parked cars, walls and furniture come through the
    // collider probe instead (their boxes are already in terrain.colliders);
    // the companions' own vehicle circles and the remote cars' boxes are
    // excluded there, because they arrive here at their real size. Built from
    // the same poses every client sees, so she brakes for the same car
    // everywhere instead of overlapping it on one screen only.
    const trafficBodies: NpcTrafficBody[] = [];
    for (const x of allNpcs) {
      const b = x.brain;
      if (b.dead) continue;
      if ((b.vehicle === 'car' || b.vehicle === 'scooter') && (b.tripPhase || b.keepParked)) {
        const fx = -Math.sin(b.vehicleHeading), fz = -Math.cos(b.vehicleHeading);
        trafficBodies.push(npcVehicleBody(b.vehicle, b.vehicleX, b.vehicleZ, b.vehicleHeading,
          fx * b.vehicleSpeed, fz * b.vehicleSpeed, x.persona.id));
        // the officer on foot beside his parked car is a person too (#349)
        if (!b.seated && b.alt < 2)
          trafficBodies.push({ id: `${x.persona.id}:foot`, x: b.x, z: b.z, heading: b.heading, halfL: 0.35, halfW: 0.35, kind: 'person' });
      } else if (!b.seated && !b.rideSeat && !b.heliSeat && b.alt < 2)
        trafficBodies.push({ id: x.persona.id, x: b.x, z: b.z, heading: b.heading, halfL: 0.35, halfW: 0.35, kind: 'person' });
    }
    if (driving.driving && driving.car) {
      const [cx, cz] = driving.car.centre(), spec = driving.car.spec;
      const fx = -Math.sin(driving.car.yaw), fz = -Math.cos(driving.car.yaw);
      trafficBodies.push({ id: 'local-player-car', x: cx, z: cz, heading: driving.car.yaw,
        halfL: spec.L / 2, halfW: spec.W / 2, vx: fx * driving.car.speed, vz: fz * driving.car.speed,
        kind: spec.bike ? 'scooter' : 'car' });
    } else if (!player.fly && !driving.ride)
      trafficBodies.push({ id: 'local-player', x: player.pos.x, z: player.pos.z, heading: player.yaw, halfL: 0.35, halfW: 0.35, kind: 'person' });
    if (sync) for (const p of sync.players.values()) {
      if (p.dead) continue;
      if (p.car) {
        const spec = fleet.classOf(p.car.k)?.spec;
        const fx = -Math.sin(p.car.yaw), fz = -Math.cos(p.car.yaw);
        trafficBodies.push({ id: `remote:${p.id}`, x: p.car.x, z: p.car.z, heading: p.car.yaw,
          halfL: (spec?.L ?? 4.02) / 2, halfW: (spec?.W ?? 1.72) / 2,
          vx: fx * p.car.v, vz: fz * p.car.v, kind: spec?.bike ? 'scooter' : 'car' });
      } else if (!p.fly && !p.ride && p.x !== undefined && p.z !== undefined)
        trafficBodies.push({ id: `remote:${p.id}`, x: p.x, z: p.z, heading: p.h ?? 0, halfL: 0.35, halfW: 0.35, kind: 'person' });
    }
    const trafficPush = (x: number, z: number, r: number) =>
      terrain.colliders.push(x, z, terrain.heightAt(x, z), r,
        (k) => k.startsWith('npc:') || k.startsWith('rcar:') || (!!recoveryJob && k === `car:${recoveryJob.carId}`));
    const npcSim = npcAuthority();
    // the Carabinieri patrol (#349): host decides, guests see the snapshot. Armed
    // means weapon in hand (not peaceful, not in a vehicle seat); sight needs a
    // clear line, so he never spots anybody through a wall
    if (npcSim && entered && !hordeOn) {
      const patrolPlayers: PatrolPlayer[] = [{
        id: sync?.id ?? 'local', name: startScreen.profile?.name ?? '', x: player.pos.x, y: player.pos.y, z: player.pos.z,
        armed: gunplay.armed || (!peaceful && driving.driving),
        peace: peaceful, dead: gunplay.dead, inVehicle: driving.busy,
        vehicleSpeed: driving.driving && driving.car ? driving.car.speed : 0,
        speed: driving.driving && driving.car ? Math.abs(driving.car.speed) : character.moveSpeed,
      }, ...(sync ? [...sync.players.values()].filter((pl) => pl.x !== undefined && pl.z !== undefined).map((pl) => ({
        id: pl.id, name: pl.name, x: pl.x!, y: pl.y ?? 0, z: pl.z!, armed: !pl.peace && !pl.fly, peace: !!pl.peace, dead: !!pl.dead,
        inVehicle: !!pl.car || !!pl.ride, vehicleSpeed: pl.car ? pl.car.v : 0,
        speed: pl.car ? Math.abs(pl.car.v) : (pl.s ?? 0),
      })) : [])];
      const watched = patrolPlayers.some((pl) => Math.hypot(pl.x - patrolNpc.brain.x, pl.z - patrolNpc.brain.z) < 90
        || Math.hypot(pl.x - patrolNpc.brain.vehicleX, pl.z - patrolNpc.brain.vehicleZ) < 90);
      patrol.update(dt, patrolPlayers, (x, z) => {
        const eye = new THREE.Vector3(patrolNpc.brain.x, patrolNpc.spot.y + 1.5, patrolNpc.brain.z);
        const to = new THREE.Vector3(x, terrain.heightAt(x, z) + 1.2, z).sub(eye), d = to.length();
        return d < 0.5 || worldHit(terrain, eye, to.normalize(), d).t >= d - 0.6;
      }, watched);
    }
    for (const c of hordeOn ? [] : allNpcs) {
      // reserved by a mission (#313): the host walks her to the owner, wherever they are
      if (npcSim && c.brain.missionOwner && c.brain.mode === 'mission') {
        const mine = c.brain.missionOwner === missionOwnerId();
        const at = mine ? { x: player.pos.x, z: player.pos.z, yaw: player.yaw }
          : (() => { const o = sync?.players.get(c.brain.missionOwner);
              return o?.x !== undefined && o.z !== undefined ? { x: o.x, z: o.z, yaw: o.h ?? 0 } : null; })();
        const spot = at ? missionSpotFor(c.persona.id, at) : null;
        if (spot) c.brain.missionTo(spot.x, spot.z);
      } else if (!c.brain.missionOwner) missionSpots.delete(c.persona.id);
      const prey = c.brain.mode === 'hunt' ? preyOf(c) : null;
      // personal space: the other companions on foot, the local player and the other
      // players online, so nobody walks through / on top of anybody (musenpc.ts)
      const peers = [
        ...allNpcs.filter((x) => x !== c && !x.brain.dead && !x.brain.seated && x.brain.alt < 2)
          .map((x) => ({ id: x.persona.id, x: x.brain.x, z: x.brain.z, heading: x.brain.heading, speed: x.brain.speed })),
        { id: 'local-player', player: true, x: player.pos.x, z: player.pos.z, heading: player.yaw, speed: character.moveSpeed },
        ...(sync ? [...sync.players.values()].flatMap((p) => !p.dead && p.x !== undefined && p.z !== undefined && !p.fly
          ? [{ id: p.id, player: true, x: p.x, z: p.z, heading: p.h, speed: p.s }] : []) : []),
      ];
      // follow/passenger: she follows whoever told her to, not the host (#338)
      const followId = c.brain.prey.startsWith('follow:') ? c.brain.prey.slice(7) : '';
      const followAt = followId && followId !== sync?.id ? sync?.players.get(followId) : undefined;
      const anchor = followAt?.x !== undefined && followAt.z !== undefined ? { x: followAt.x, z: followAt.z } : player.pos;
      if (!npcSim) npcReplicas[allNpcs.indexOf(c)].frame(dt);
      c.update(dt, anchor.x, anchor.z, entered && !hordeOn, prey && prey.x !== undefined && prey.z !== undefined ? { x: prey.x, z: prey.z } : null, peers,
        { bodies: trafficBodies.filter((b) => b.id !== c.persona.id), push: trafficPush }, npcSim);
      shotT.set(c.persona.id, (shotT.get(c.persona.id) ?? 0) - dt);
      if (npcSim && c.brain.mode === 'hunt' && (!prey || prey.dead || prey.peace)) {
        // the shooter dead, peaceful or gone: she stops and never spawn-camps; a
        // retaliation ends back on her stroll, a commanded hunt where she stands
        if (c.brain.mitra) { c.brain.calm(); aggro.delete(c.persona.id); }
        else c.command({ k: 'stop' }, { x: player.pos.x, z: player.pos.z });
        huntMine.set(c.persona.id, false);
        if (prey && c !== patrolNpc) chat?.add(prey.peace ? `${prey.name} è pacifico: mi fermo.` : `${prey.name} è a terra. Fatto.`, c.persona.name);
      } else if (c.brain.mitra && prey && prey.x !== undefined && prey.y !== undefined && prey.z !== undefined) {
        // retaliation fire (aggro.ts): bursts everybody sees and hears, aimed at the
        // shooter; cover and car bodywork stop the rounds, a window breaks and the
        // rounds go through to the occupant, as a player's shot does (car/glass.ts).
        // The damage tick is applied only on the shooter's own client, so a burst
        // never hurts anybody twice however many clients are simulating her.
        const st = aggro.get(c.persona.id) ?? { fire: new MitraFire(), aggroT: 0, farT: 0, noLosT: 0 };
        aggro.set(c.persona.id, st);
        st.aggroT += dt;
        const eye = new THREE.Vector3(c.brain.x, c.spot.y + 1.45, c.brain.z);
        const chest = new THREE.Vector3(prey.x, prey.y + 1.15, prey.z);
        const to = chest.clone().sub(eye), dist = to.length(), dir = to.clone().normalize();
        const los = dist <= MITRA_RANGE && worldHit(terrain, eye, dir, dist).t >= dist - 0.5;
        const car = los ? [fleet.shoot([eye.x, eye.y, eye.z], [dir.x, dir.y, dir.z], dist),
          others.shootCar([eye.x, eye.y, eye.z], [dir.x, dir.y, dir.z], dist),
          driving.shootCar([eye.x, eye.y, eye.z], [dir.x, dir.y, dir.z], dist),
          ...allNpcs.map((x) => x.shootCar([eye.x, eye.y, eye.z], [dir.x, dir.y, dir.z], dist))]
          .filter(Boolean).sort((a, b) => a!.t - b!.t)[0] ?? null : null;
        const bodyBlocked = !!car && !car.pane && car.t < dist - 0.4;
        const throughGlass = !!car?.pane && car.t < dist;
        const far = Math.hypot(prey.x - c.brain.x, prey.z - c.brain.z);
        st.farT = far > AGGRO_ESCAPE_M ? st.farT + dt : 0;
        st.noLosT = los && !bodyBlocked ? 0 : st.noLosT + dt;
        if (npcSim) c.brain.closeIn = !los || bodyBlocked;   // cover: she comes round it, not strafes behind it
        if (npcSim && aggroExpired({ dist: far, farT: st.farT, noLosT: st.noLosT, aggroT: st.aggroT })) {
          c.brain.calm(); aggro.delete(c.persona.id);
          if (c !== patrolNpc) npcChat('Ti è andata bene per stavolta. Ma non spararmi più.', c);
        } else {
          const { rounds, tick } = st.fire.update(dt, los);
          let muzzleAt = eye;
          for (let i = 0; i < rounds; i++) {
            const o = c.muzzle();   // flash and tracer from her mitra, recoil in the arms
            muzzleAt = o;
            const spread = dist * 0.022;
            const end = bodyBlocked
              ? eye.clone().addScaledVector(dir, car!.t)
              : chest.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread));
            if (throughGlass && car) {
              car.breakIt();
              const at = eye.clone().addScaledVector(dir, car.t);
              shotFx.puff(at, 0xcfe8ff, 0.55);
              driving.glassFx(at, dir);
            }
            shotFx.shot(o, end, bodyBlocked ? 'world' : 'player', true);
            const rel = o.clone().sub(camera.position);
            const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
            gunAudio.bang(rel.length(), rel.clone().normalize().dot(right), true,
              noiseBehind(player.yaw, rel.x, rel.z));   // automatic fire
          }
          const mine = !sync || prey.id === sync.id || prey.id === 'local';
          if (tick && los && !bodyBlocked && mine && !peaceful && !gunplay.dead) {
            const speed = driving.driving && driving.car ? Math.abs(driving.car.speed) : character.moveSpeed;
            if (Math.random() < mitraHitChance(dist, speed, throughGlass)) {
              const r3 = (v: THREE.Vector3): [number, number, number] => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
              if (sync?.connected) sync.npcShot(r3(muzzleAt), r3(chest), c.persona.id, 'smg');
              gunplay.npcHit(MITRA_DAMAGE, c.persona.name);   // at once on this client, deploy or not
            }
          }
        }
      } else if (huntMine.get(c.persona.id) && prey && prey.x !== undefined && prey.y !== undefined && prey.z !== undefined && !peaceful && (shotT.get(c.persona.id) ?? 0) <= 0) {
        const o = c.muzzle();   // the flash and tracer start at her pistol, which she aims at the prey
        const e = new THREE.Vector3(prey.x, prey.y + 1.15, prey.z);
        const d = e.clone().sub(o), dist = d.length();
        if (dist < 24 && worldHit(terrain, o, d.clone().normalize(), dist).t >= dist - 0.5) {
          shotT.set(c.persona.id, 0.55);
          shotFx.shot(o, e, 'player', true);
          gunAudio.bang(o.distanceTo(camera.position), noisePan(player.yaw, o.x - camera.position.x, o.z - camera.position.z), false,
            noiseBehind(player.yaw, o.x - camera.position.x, o.z - camera.position.z));
          const r3 = (v: THREE.Vector3): [number, number, number] => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
          if (!sync || prey.id === sync.id || prey.id === 'local') {
            if (sync?.connected) sync.npcShot(r3(o), r3(e), c.persona.id);
            gunplay.npcHit(25, c.persona.name);   // at once on this client, deploy or not (gunplay.ts)
          } else sync?.shot(r3(o), r3(e), { id: prey.id, part: 'body' }, 'pistol');
        }
      }
    }
    if (!hordeOn) updateRecovery(dt);
    // a companion seated in the player's vehicle (mission 2, helicopter) gets no circle:
    // inside the driven body it shoved the vehicle along by itself (npcWorldCollider)
    for (const c of allNpcs) { if (zombieRef?.active) { terrain.colliders.set(`npc:${c.persona.id}`, []); continue; } const col = npcWorldCollider(c.brain, c.spot); terrain.colliders.set(`npc:${c.persona.id}`, col ? [col] : []); }
    if (!hordeOn) race.update(dt);   // Paolino is not there during the horde
    if (!hordeOn) flyMission.update(Math.min(rawDt, 0.5));   // real seconds: the 2 minutes are real even on a slow frame
    if (mission2.active && player.fly) { player.fly = false; player.vy = 0; player.mode = Mode.Ground; }
    if (mission2.active && editor.active) editor.toggle(false);
    if (!hordeOn) mission2.update(Math.min(rawDt, 0.5));
    if (!hordeOn) flamingo.update(Math.min(rawDt, 0.5));
    if (ownBubble) {
      const left = ownBubble.until - performance.now();
      if (left <= 0) { scene.remove(ownBubble.sprite); ownBubble.sprite.material.map?.dispose(); ownBubble.sprite.material.dispose(); ownBubble = undefined; }
      else {
        ownBubble.sprite.position.set(player.pos.x, player.pos.y + 0.75 + fitBubble(ownBubble.sprite, 4.5) / 2, player.pos.z);
        ownBubble.sprite.material.opacity = Math.min(1, left / 600);
      }
    }
    voice?.update(dt);
    if (micLevelEl && voice) {
      micLevelEl.hidden = !voice.enabled;
      if (voice.enabled && micFill) micFill.style.width = `${Math.min(100, voice.micLevel() * 400)}%`;
    }
    poseT += dt;
    if (sync && poseT > 0.05) {               // 20 times a second, only when something changed (server allows ~22)
      poseT = 0;
      const third = character.enabled && character.thirdPerson && !player.fly;
      const p = { x: +player.pos.x.toFixed(2), y: +(player.pos.y - 1.7).toFixed(2), z: +player.pos.z.toFixed(2),
        h: +(third || emote ? character.heading : player.yaw).toFixed(3), s: +character.moveSpeed.toFixed(2), fly: player.fly, carry: editor.carryInfo(),
        v: !!voice?.enabled, c: wornId, m: player.fly ? undefined : player.mode,
        a: gunplay.stance ? 1 : undefined, p: gunplay.stance || emote?.id === EMOTES.point ? +player.pitch.toFixed(2) : undefined,
        car: driving.pose(), heli: !!heli?.flying, sup: sup?.poseInfo(), e: emote?.id, q: emote?.seq, peace: peaceful || undefined,
        w: gunplay.weapon === 'smg' ? 'smg' as const : undefined };
      const k = JSON.stringify(p);
      if (k !== lastPose) { lastPose = k; const wire = { ...p, ts: Math.round(performance.now()) }; sync.pose(wire); voice?.sendPose(wire); }
    }
    mapT += dt;
    // only real players on the maps (#312): NPC companions stay in the 3D world, off every player surface
    const onMap = onlinePlayers(sync ? [...sync.players.values()] : []);
    if (mapT > 0.05) { mapT = 0; minimap?.draw(player.pos.x, player.pos.z, player.yaw, heading(), player.pos.y - terrain.heightAt(player.pos.x, player.pos.z), onMap, nav?.routePoints); }
    bigmap.setRoute(nav?.routePoints ?? null, nav?.destination ?? null);
    bigmap.update(player.pos.x, player.pos.z, heading(), onMap);
    playersT += dt;
    if (bigmap.isOpen && playersT > 1) { playersT = 0; renderPlayers(); }
    // NPC route/activity telemetry (npclog.ts): a sample of the eleven companions
    // every 2 s while playing, so their paths can be analysed from real sessions;
    // the server keeps one reporter's stream and drops the rest
    // shared NPCs (#338): the host broadcasts the companions' state at an adaptive
    // rate (npcnet.ts); a discrete change (sit, board, die, hunt) goes at once
    if (sync?.connected && entered && !hordeOn && sync.npcHost === sync.id) {
      npcSnapT -= dt;
      const states = [...companions.map((c) => encodeNpc(c.brain)),
        encodePatrol(patrolNpc.brain, { state: patrol.state, target: patrol.target,
          arrestSeq: patrol.arrestSeq, arrestTarget: patrol.arrestTarget,
          saySeq: patrol.saySeq, sayText: patrol.sayText })];
      const key = allNpcs.map((c) => `${c.brain.mode}|${c.brain.vehicle}|${c.brain.tripPhase}|${c.brain.barPhase}|${c.brain.dead}|${c.brain.mitra}`).join(';')
        + `|${patrol.state}|${patrol.arrestSeq}|${patrol.saySeq}`;
      if (npcSnapT <= 0 || key !== npcSnapKey) {
        npcSnapKey = key;
        const nearest = Math.min(...allNpcs.map((c) => Math.hypot(c.brain.x - player.pos.x, c.brain.z - player.pos.z)),
          ...(sync ? [...sync.players.values()].flatMap((pl) => pl.x !== undefined && pl.z !== undefined
            ? allNpcs.map((c) => Math.hypot(c.brain.x - pl.x!, c.brain.z - pl.z!)) : []) : []));
        npcSnapT = npcSnapshotEvery(allNpcs.map((c) => ({ speed: c.brain.speed, dead: c.brain.dead, mode: c.brain.mode, vehicle: c.brain.vehicle, tripPhase: c.brain.tripPhase })), nearest);
        sync.npcs(states);
      }
    }
    npcLogT += dt;
    if (sync?.connected && entered && !hordeOn && npcAuthority() && npcLogT >= 2) {   // no NPC telemetry from an empty town
      npcLogT = 0;
      sync.npcLog(companions.map((c) => npcSample(c.persona.id as NpcLogId, c.spot.y, c.brain.monitorFields())));
    }
    streamT += dt;
    if (streamT > 0.25) {
      streamT = 0;
      terrain.update(player.pos.x, player.pos.z, viewOf());
      walls.update(player.pos.x, player.pos.z);
      trees.update(player.pos);
      buildingStream.update(player.pos.x, player.pos.z, player.pos.y - terrain.heightAt(player.pos.x, player.pos.z), viewOf());
      heroes.update(player.pos.x, player.pos.z, camera, Heroes.LOAD, viewOf());
      community.update(player.pos.x, player.pos.z, Models.LOAD, viewOf());
      const pendAll = streamPending(), totAll = streamTotal();
      if (entered && pendAll > 0 && totAll > 0) {
        streamPill.hidden = false;
        streamPill.textContent = `Carico il resto dell'isola… ${Math.min(99, Math.floor(100 * (totAll - pendAll) / totAll))}%`;
      } else streamPill.hidden = true;
      { // haze fade with the viewer's distance: gone beyond FADE_FAR_M, solid aboard or alongside
        const dist = Math.hypot(player.pos.x - ferry.at.x, player.pos.z - ferry.at.z);
        const k = Math.min(1, Math.max(0, (dist - FADE_NEAR_M) / (FADE_FAR_M - FADE_NEAR_M)));
        const opacity = 1 - k * k * (3 - 2 * k);
        ferryMesh.visible = opacity > 0.01;
        for (const m of ferryMats) {
          m.mat.opacity = m.opacity * opacity;
          m.mat.transparent = m.transparent || opacity < 0.999;
          m.mat.depthWrite = opacity < 0.999 ? false : m.depthWrite;
        }
      }
      // depth of the sea around the player (colour, foam, calm shallows): again when the terrain tiles change
      const pend = terrain.pending;
      water.depthAround(player.pos.x, player.pos.z, pend !== lastPending && pend === 0);
      lastPending = pend;
    }
    trees.time.value = t;
    if (Math.floor(t * 20) !== Math.floor((t - dt) * 20)) boats.update(t, player.pos.x, player.pos.z);

    // shadow box follows the player, snapped to shadow texels to avoid shimmering
    const fx = Math.round(player.pos.x / texel) * texel, fz = Math.round(player.pos.z / texel) * texel;
    const fy = terrain.heightAt(fx, fz);
    sun.target.position.set(fx, fy, fz);
    const ld = daynight.lightDir;
    sun.position.set(fx + ld.x * 600, fy + Math.max(ld.y, 0.05) * 600, fz + ld.z * 600);

    // the player's own day/night choice: ease toward its hour, then hold it; back on auto, ease to the shared time
    if (timeBlend || (timePref !== 'auto' && !inPrivate())) {
      const target = (inPrivate() ? null : preferenceHours(timePref)) ?? sharedTarget();
      daynight.cycle = false; daynight.speed = 0;
      daynight.setHours(blendHours(daynight.clock.hours, target, Math.min(rawDt, 0.5)));
      const delta = Math.abs(((target - daynight.clock.hours + 36) % 24) - 12);
      if ((timePref === 'auto' || inPrivate()) && delta < 0.02) { timeBlend = false; applyShared(); }
    }
    daynight.update(dt, t, camera);
    if (zombieRef && zombieRef.mood > 0) grimTown(zombieRef.mood, { fog, sun, hemi, sky });   // the horde's town
    // high above the island the shadow box around the player shows nothing: no shadows (their strength, see
    // DayNight: the sun always casts them as far as the shaders know, so they never have to be compiled again)
    if (player.pos.y - fy >= 400) sun.shadow.intensity = 0;
    skyEnv?.update(daynight.sunDir);
    water.mesh.position.set(Math.round(player.pos.x / 2) * 2, 0, Math.round(player.pos.z / 2) * 2);   // the grid's step
    water.update(t, daynight.lightDir, daynight.horizon, sun.intensity / 2.4, daynight.night.value);
    // under water: blue-green haze instead of the sky, darker at night and deeper down
    const view = topCam ?? camera;
    const below = water.heightAt(view.position.x, view.position.z) - view.position.y;
    if (below > 0) {
      const lightK = (1 - daynight.night.value * 0.9) * Math.exp(-below / 25);
      fog.color.setRGB(0.05 * lightK, 0.27 * lightK, 0.33 * lightK);
      fog.density = 0.07;
      scene.background = fog.color;
    } else scene.background = null;
    sky.visible = below <= 0;
    // the horde's overcast: no blue sky, the haze all round (zombies/mood.ts)
    if (below <= 0 && zombieRef && zombieRef.mood > 0.5) { sky.visible = false; scene.background = fog.color; }
    underwater.hidden = below <= 0;
    sky.position.copy(camera.position);
    shotFx.update(dt);
    shadowReach.update(dt, (topCam ?? camera).position);
    frameNo++;
    cascades?.update(sun, daynight.lightDir, topCam ?? camera);
    // the shadow maps drawn again: on the high tier one cascade every frame (shadowsched.ts), else the single map every
    // second frame (moving shadows lag 16 ms, which nobody sees; it cannot be split over two frames)
    if (renderer.shadowMap.enabled && sun.shadow.intensity > 0) {
      if (cascades) cascades.refresh(frameNo);
      if (cascades || frameNo % 2 === 0) { if (!isNodeBackend()) (renderer as THREE.WebGLRenderer).shadowMap.needsUpdate = true; else if (!cascades) sun.shadow.needsUpdate = true; }
    }
    if (post) post.draw(topCam ?? camera, daynight.night.value);
    else renderer.render(scene, topCam ?? camera);
    if (drsOn && entered) {
      const gpuMs = gpuTimer?.ms;
      const scale = drs.frame(dt, gpuMs === undefined ? undefined : gpuMs / 1000);
      if (scale !== undefined) { renderer.setPixelRatio(basePixelRatio * scale); fit(true); }
      if (quality === 'auto' && tier !== 'low' && tierGuard.frame(rawDt, drs.atMin || drs.cpuBound)) {
        applyTier(TIERS[TIERS.indexOf(tier) - 1]);
        chat?.add(`Grafica ridotta a ${TIER_NAMES[tier].toLowerCase()} per restare fluida`);
      }
    }
    if (!topCam) gunplay.drawViewModel(renderer, 1 - daynight.night.value);
    gpuTimer?.end();

    fpsCounter.frame(rawDt, !hud.hidden);   // the technical panel shows the same reading
    if (!hud.hidden) {
      const fps = fpsCounter.fps;
      const [e, n] = toUTM(world, player.pos.x, player.pos.z);
      const info = renderer.info;
      hud.textContent = [
        `${fps.toFixed(0)} fps   ${(1000 / Math.max(fps, 1)).toFixed(1)} ms   scala ${(drs.scale * 100).toFixed(0)}%   grafica ${TIER_NAMES[tier].toLowerCase()}${quality === 'auto' ? ` (auto: ${detected.why})` : ''}`,
        `draw ${info.render.calls}   tris ${(info.render.triangles / 1e3).toFixed(0)}k${gpuTimer?.ms !== undefined ? `   gpu ${gpuTimer.ms.toFixed(1)} ms${drs.cpuBound ? ' (limite cpu)' : ''}` : ''}`,
        `tiles ${terrain.loadedCount} (+${terrain.pending})   tex ${info.memory.textures}   alberi ${trees.drawn}`,
        `UTM ${e.toFixed(0)} E ${n.toFixed(0)} N   h ${player.pos.y.toFixed(1)} m`,
        player.fly ? 'volo libero' : driving.busy ? `in auto ${driving.car ? driving.car.kmh.toFixed(0) + ' km/h' : ''}` : 'a piedi',
      ].join('\n');
    }
    // nearest named place within 120 m, a few times a second
    placeT += dt;
    if (placeT > 0.25) {
      placeT = 0;
      let best: Place | undefined, bd = 120 * 120;
      for (const p of places) {
        const dx = p.x - player.pos.x, dz = p.z - player.pos.z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = p; }
      }
      const name = best ? best.name : '';
      if (placeEl.textContent !== name) {
        placeEl.textContent = name;
        // on a phone the name shows for a few seconds when it changes, then leaves the top of the screen to the view
        // (not while navigating: the navigator's card is up there)
        if (touch && name && !nav?.destination) { placeEl.classList.add('shown'); clearTimeout(placeShown); placeShown = window.setTimeout(() => placeEl.classList.remove('shown'), 3500); }
      }
    }
    const lbl = daynight.label + (daynight.speed > 1 ? ' ▸▸' : '');
    if (clockTimeEl.textContent !== lbl) clockTimeEl.textContent = lbl;
    requestAnimationFrame(frame);
  }
  // straight into the game (a returning player), once all of the game above exists. With no click yet the browser
  // refuses the pointer lock, the sound and the full screen: on desktop the pause card waits for one ("Bentornato"),
  // on phones the first touch turns them on
  if (straightIn) {
    autoEnter = () => {
      autoEnter = () => {};
      startScreen.onEnter?.();
      if (touch) {
        addEventListener('pointerup', () => { gunAudio.resume(); others.engines.resume(); enterLandscape(); }, { once: true });
      } else if (!document.pointerLockElement) {
        pauseTitle.textContent = 'Bentornato';
        pause.hidden = !menu.hidden;
      }
    };
    readyToEnter();
  }
  frame();
  (window as unknown as { __game: unknown }).__game = {
    // the dynamic resolution's state, for the performance checks (gputime.ts, perf.ts)
    drs: () => ({ scale: drs.scale, cpuBound: drs.cpuBound, gpuMs: gpuTimer?.ms, tier }),
    zombies: () => zombieRef, post: () => post, cascades: () => cascades, relief, dn: daynight, propInstances, player, character, water, terrain, renderer, camera, trees, walls, boats, scene, THREE, ferry, ferryWake, ferryPose: () => ferryPose, ferryJump: (cycle: number) => { if (devMode) ferryJump = { cycle, elapsed: ferryElapsed }; }, gunplay, others, shotFx, warmup, backend: backendMode(), fleet, drive: driving, boatDrive, gozzo, editor, drivable, gamepads, navigator: nav, bigmap, npcs, balconyGuy, garibaldiGuy, muse, companions, patrol, patrolNpc, applyArrest: () => applyArrest(), updateBarOutings, npcNavReady, sync, npcAuthority, museCommand: (t: string) => { const a = addressedToNpc(t); museDo(parseMuseCommand(a?.rest ?? t), { x: player.pos.x, z: player.pos.z }, 'Andrea', true, a?.id ?? 'lisanna', sync?.id ?? 'local'); }, race, heli, flyMission, mission2, flamingo, sup, sandFx, breakables, paint, brush, zombieRules, chat: () => chat, thinking, knockMe, myKnock, noiseGain, noiseBehind, gunAudio, recovery: () => recoveryJob, updateRecovery };
}

main().catch((e) => {
  console.error(e);
  const s = document.getElementById('status');
  if (s) s.textContent = `Errore: ${e.message ?? e}`;
  document.getElementById('start')?.removeAttribute('hidden');
});
