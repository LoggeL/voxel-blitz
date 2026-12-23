// Everything a live match needs beyond the menu: three.js, the chunk mesher and
// world view, the weapon and avatar factories (which wait for the Blender
// library), combat effects, the killcam and the spectator camera. main.js
// imports this module dynamically through the asset scheduler so none of it
// sits on the menu's critical path.
export * as THREE from '../vendor/three.module.js';
export { MuzzleLights } from '../engine/muzzle-lights.js';
export { CombatPostProcess, recommendedPostProcessPixelRatio, POST_PROCESS_PROFILE } from '../engine/combat-post-process.js';
export { graphicsQuality, resolveGraphicsProfile, rendererCapabilities, isTouchDevice, deviceFacts, probeGpuName, readGpuName, softwareRendering } from '../engine/graphics-quality.js';
export { recordMatch, SOFTWARE_RENDERING_WARNING } from '../engine/gpu-class.js';
export { GpuTimer } from '../engine/gpu-timer.js';
export { setVehicleGeometryProfile, vehicleGeometryProfile } from '../vehicles/voxel-model/geometry-profile.js';
export { ShaderErrorMonitor, warmShaders, linkLater, VEHICLE_WARMUP_MATERIALS, WORLD_WARMUP_MATERIALS } from '../engine/shader-warmup.js';
export { WorldView, prewarmWorldView } from '../engine/worldview.js';
export { ConquestAmbience } from '../engine/conquest-ambience.js';
export { ConquestWeatherView } from '../engine/conquest-weather-view.js';
export { decodeConquestWeather } from '../../../shared/conquest-weather.js';
export { ViewmodelRig } from '../guns/viewmodel.js';
export { WeaponState, shouldShowViewmodel } from '../guns/weapon-state.js';
export { Effects, attachMuzzleBridge, attachRemoteMuzzleBridge } from '../weapons/effects.js';
export { projectAimReticle, projectWorldFraction } from '../ui/aim-reticle.js';
export { LauncherRangefinder } from '../ui/launcher-rangefinder.js';
export { TttControls } from '../ui/ttt-controls.js';
export { BastionStragglers } from '../ui/bastion-stragglers.js';
export { TeamPingsHud } from '../ui/team-pings.js';
export { LocalPlayer } from '../player/local-player.js';
export { Killcam } from '../player/killcam.js';
export { MatchScene } from '../player/match-scene.js';
export { DEATH_HEAD, deathFadeOpacity } from '../player/death-head-cam.js';
export { DeathFade } from '../ui/death-fade.js';
export { SpectatorCamera } from '../player/spectator-camera.js';
export { AvatarRoster } from '../avatar/avatar-roster.js';
export { makeVehicleAvatar } from '../avatar/bastion-vehicle.js';
export { BuildController, BUILD_REASON_TEXT } from '../player/build-controller.js';
export { CombatFeedback, applySnapshotBlocks, isWorldPointVisible } from '../combat/feedback.js';
export { disposeFirstPersonBody, makeFirstPersonBody } from '../player/first-person-body.js';

export { VehicleView } from "../engine/vehicle-view.js";
export { VehicleAudio } from "../vehicles/vehicle-audio.js";
export { VehicleDestructionFX } from "../vehicles/vehicle-destruction-fx.js";
export { VehicleController } from "../session/vehicle-controller.js";
export { FpvPilot } from "../session/fpv-controller.js";
export { FpvTransition } from "../session/fpv-transition.js";
export { InteractAnim, rowInteraction } from "../session/interact-anim.js";
export { InteractProps } from "../fx/interact-props.js";
export { VehicleFx } from "../vehicles/vehicle-fx.js";
export { ParticleField } from "../fx/particle-field.js";
export { StructureFx } from "../fx/structure-fx.js";
export { BridgeFx } from "../fx/bridge-fx.js";
export { MapEventFx } from "../fx/map-event-fx.js";
export { particleCapacityForTier } from "../fx/presets.js";
export { CameraShake } from "../engine/camera-shake.js";
export { ConquestHud } from "../ui/conquest-hud.js";
export { ConquestTips } from "../ui/conquest/tips/index.js";
export { createObjectiveCues } from "../audio/objective-cues.js";
export { MapSoundscape } from "../audio/map-soundscape.js";
export { ConquestSoundscape } from "../audio/conquest-soundscape.js";
export { SndAudio } from "../audio/snd-audio.js";
export { SupplyAudio } from "../audio/supply-audio.js";
export { CONQUEST_SAMPLE_MANIFEST, CONQUEST_SAMPLE_MANIFEST_LITE, STRUCTURE_SAMPLE_MANIFEST } from "../audio/conquest-bank.js";
export { FRONTIER_PLAN } from "../../../shared/conquest-contract.js";
export { conquestPlanFor } from "../../../shared/world/battlefield-plans.js";
// Titanfall client registry (docs/titanfall.md §8.5): a loader, so only titanfall matches fetch it.
export const loadTitanfallClient = () => import('../titanfall/titanfall-client.js');
