import type { PlayerExperienceConfig } from '@eden/core';
import { update, useProject } from '../lib/store';
import { Help, NumberInput } from '../components/common';

type CamKey = keyof PlayerExperienceConfig['camera'];
type CharKey = keyof PlayerExperienceConfig['character'];

const CAMERA_FIELDS: { key: CamKey; label: string; unit?: string; min?: number; max?: number; help: string }[] = [
  { key: 'pitch', label: 'Camera angle', unit: '°', min: 20, max: 90, help: '90° looks straight down; lower values show more of the horizon.' },
  { key: 'yaw', label: 'Camera rotation', unit: '°', min: -180, max: 180, help: 'Turns the view around the vertical axis. 0 looks north.' },
  { key: 'distance', label: 'Camera distance', unit: 'm', min: 4, max: 120, help: 'How far the camera is from the character.' },
  { key: 'fieldOfView', label: 'Field of view', unit: '°', min: 20, max: 90, help: 'Wider shows more of the world; narrower feels more zoomed in.' },
  { key: 'zoomMin', label: 'Closest zoom', unit: 'm', min: 2, max: 200, help: 'Minimum camera distance when zooming with the mouse wheel or pinch.' },
  { key: 'zoomMax', label: 'Farthest zoom', unit: 'm', min: 2, max: 300, help: 'Maximum camera distance when zooming out.' },
];

const CHARACTER_FIELDS: { key: CharKey; label: string; unit?: string; min?: number; max?: number; help: string }[] = [
  { key: 'height', label: 'Character height', unit: 'm', min: 0.3, max: 10, help: 'Used for the capsule, door sizes and camera framing.' },
  { key: 'radius', label: 'Character radius', unit: 'm', min: 0.1, max: 3, help: 'How wide gaps must be for the character to fit through.' },
  { key: 'moveSpeed', label: 'Movement speed', unit: 'm/s', min: 0.5, max: 30, help: 'Walking speed.' },
  { key: 'maxHp', label: 'Maximum HP', min: 1, help: 'Health of the controlled character.' },
  { key: 'damage', label: 'Damage per hit', min: 0, help: 'Basic attack damage.' },
  { key: 'attackRange', label: 'Attack range', unit: 'm', min: 0.5, max: 30, help: 'How close the character must be to hit.' },
  { key: 'attackSpeed', label: 'Attacks per second', min: 0.1, max: 10, help: 'Basic attack rate.' },
  { key: 'respawnTime', label: 'Respawn time', unit: 's', min: 0, max: 300, help: 'Seconds before the character returns after dying.' },
];

/** Fine-tuning of movement, camera and character (used by the browser playtest and Unity). */
export function PlayerSettings() {
  const p = useProject()!;
  const pe = p.playerExperience;
  return (
    <div className="card" data-testid="player-settings">
      <h2>Fine-tune movement and camera</h2>
      <Help help="These values are used by both the browser playtest and the generated Unity scene." />
      <div className="grid2">
        <label className="field">
          <span className="lbl">Movement</span>
          <select
            value={pe.movement}
            onChange={(e) => update('Change movement', (d) => void ((d.playerExperience.movement = e.target.value as never), (d.playerExperience.configured = true)))}
          >
            <option value="click-to-move">Click to move</option>
            <option value="keyboard">Keyboard (WASD / arrows)</option>
            <option value="undecided">Not decided</option>
          </select>
        </label>
        <label className="field">
          <span className="lbl">Move with</span>
          <select value={pe.moveButton} onChange={(e) => update('Change move button', (d) => void (d.playerExperience.moveButton = e.target.value as never))}>
            <option value="right">Right mouse button / tap</option>
            <option value="left">Left mouse button / tap</option>
          </select>
        </label>
        <label className="field">
          <span className="lbl">Camera</span>
          <select value={pe.camera.style} onChange={(e) => update('Change camera style', (d) => void (d.playerExperience.camera.style = e.target.value as never))}>
            <option value="top-down">Top-down</option>
            <option value="isometric">Isometric</option>
            <option value="third-person">Third person (behind the character)</option>
          </select>
        </label>
        <label className="field">
          <span className="lbl">Camera follows the character</span>
          <input type="checkbox" checked={pe.camera.follow} onChange={(e) => update('Toggle camera follow', (d) => void (d.playerExperience.camera.follow = e.target.checked))} />
        </label>
        <label className="field">
          <span className="lbl">Move camera at screen edges</span>
          <input type="checkbox" checked={pe.camera.edgePan} onChange={(e) => update('Toggle edge panning', (d) => void (d.playerExperience.camera.edgePan = e.target.checked))} />
        </label>
        {CAMERA_FIELDS.map((f) => (
          <label className="field" key={f.key}>
            <span className="lbl">
              {f.label} {f.unit && <span className="muted">({f.unit})</span>}
            </span>
            <NumberInput
              value={pe.camera[f.key] as number}
              min={f.min}
              max={f.max}
              onChange={(v) => update(`Change ${f.label.toLowerCase()}`, (d) => void ((d.playerExperience.camera[f.key] as number) = v))}
              testId={`camera-${f.key}`}
            />
            <Help help={f.help} />
          </label>
        ))}
        {CHARACTER_FIELDS.map((f) => (
          <label className="field" key={f.key}>
            <span className="lbl">
              {f.label} {f.unit && <span className="muted">({f.unit})</span>}
            </span>
            <NumberInput
              value={pe.character[f.key]}
              min={f.min}
              max={f.max}
              onChange={(v) => update(`Change ${f.label.toLowerCase()}`, (d) => void (d.playerExperience.character[f.key] = v))}
              testId={`character-${f.key}`}
            />
            <Help help={f.help} />
          </label>
        ))}
      </div>
    </div>
  );
}
