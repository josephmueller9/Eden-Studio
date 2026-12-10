import { useMemo, useRef, useState } from 'react';
import { buildManifest, createArena, createId, defaultVisualProfile, enableSystem, PAINTERLY_DEFAULTS, painterlyAnimeProfile, type PainterlySettings, type VisualProfile, type VisualStyle } from '@eden/core';
import { addAsset, update, useProject } from '../lib/store';
import { Help, NumberInput, TextInput, useConfirm } from '../components/common';
import { ManifestView } from './three/Preview3D';
import { SUPPORTED_IMAGE_TYPES } from '../lib/image';
import { AssetThumb } from './AssetThumb';

const STYLES: { id: VisualStyle; label: string; description: string; supported: boolean }[] = [
  { id: 'realistic', label: 'Realistic', description: 'Soft light, physically based materials and shadows.', supported: true },
  { id: 'cel', label: 'Cel-shaded', description: 'Cartoon look with hard light bands and optional outlines.', supported: true },
  { id: 'flat', label: 'Flat-shaded', description: 'Low-poly look with faceted shading. Cheap on mobile devices.', supported: true },
  { id: 'painterly', label: 'Painterly anime', description: 'Anime cel shading with soft band edges, coloured shadows, rim light, brush-stroke colour variation and a gradient sky.', supported: true },
  { id: 'stylized', label: 'Stylized PBR', description: 'Exaggerated proportions with hand-painted materials.', supported: false },
];

function recommendation(platforms: string[], style: VisualStyle): string[] {
  const out: string[] = [];
  const mobile = platforms.some((p) => p === 'android' || p === 'ios' || p === 'mobile');
  if (mobile) {
    out.push('Mobile devices: cel or flat shading keeps the frame rate high.');
    out.push('Mobile devices: keep fog off and shadow strength moderate.');
  }
  if (platforms.includes('web')) out.push('Web builds: prefer flat or cel shading and avoid soft shadows on large maps.');
  if (style === 'realistic' && mobile) out.push('Realistic shading is supported but is the most expensive option on phones.');
  if (style === 'cel') out.push('Cel shading reads best with 2–4 light bands and a thin outline.');
  if (style === 'painterly') out.push('Painterly anime reads best with 2–3 soft bands, a cool shadow colour, warm sunlight and slightly raised saturation.');
  if (style === 'painterly' && mobile) out.push('Mobile devices: painterly costs a little more than cel shading; turn brush strokes down if the frame rate drops.');
  if (!out.length) out.push('Desktop: every supported style runs comfortably. Shadows add depth to top-down views.');
  return out;
}

export function ArtDirection() {
  const project = useProject()!;
  const [compare, setCompare] = useState(false);
  const [confirmNode, confirm] = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const profile = project.visualProfiles.find((v) => v.id === project.activeVisualProfileId) ?? project.visualProfiles[0];

  const manifest = useMemo(() => {
    if (!profile) return null;
    const arena = createArena('art-playground', { visual: profile, player: project.playerExperience });
    return buildManifest(arena, arena.maps[0].id);
  }, [profile, project.playerExperience]);

  if (!profile) {
    return (
      <div className="page">
        <h1>3. Early art direction</h1>
        <div className="card">
          <p>Decide the overall look early so placeholder art, lighting and shaders match your game from the start. You can change it at any time.</p>
          <button className="btn primary" onClick={() => update('Create visual profile', (d) => enableSystem(d as never, 'art-direction'))} data-testid="create-visual-profile">
            Create a visual profile
          </button>
        </div>
      </div>
    );
  }

  const edit = (label: string, fn: (v: VisualProfile) => void) =>
    update(label, (d) => {
      const v = d.visualProfiles.find((x) => x.id === profile.id);
      if (v) fn(v as VisualProfile);
    });
  const platforms = Array.isArray(project.answers.platforms) ? (project.answers.platforms as string[]) : profile.targetPlatforms;
  const styleInfo = STYLES.find((s) => s.id === profile.style);

  return (
    <div className="page" style={{ maxWidth: 1200 }}>
      {confirmNode}
      <h1>3. Early art direction</h1>
      <Help
        help="Compare looks on the same test scene: a character spawn, a monster, trees, water, walls, a turret and buildings. Saved settings become a Visual Profile used by the 3D preview, the browser playtest and the generated Unity scene."
        detail="Final models and textures come later (Art production). This stage decides lighting, shading, outlines and colors so placeholders already feel like your game."
      />
      <div className="row" style={{ marginBottom: 10 }}>
        <select
          value={profile.id}
          onChange={(e) => update('Switch visual profile', (d) => void (d.activeVisualProfileId = e.target.value))}
          style={{ maxWidth: 260 }}
          data-testid="visual-profile-select"
        >
          {project.visualProfiles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <button
          className="btn small"
          onClick={() =>
            update('Duplicate visual profile', (d) => {
              const copy = { ...JSON.parse(JSON.stringify(profile)), id: createId('vis'), name: `${profile.name} copy` };
              d.visualProfiles.push(copy);
              d.activeVisualProfileId = copy.id;
            })
          }
        >
          Duplicate
        </button>
        <button
          className="btn small"
          onClick={() =>
            update('New visual profile', (d) => {
              const v = defaultVisualProfile(`Look ${d.visualProfiles.length + 1}`);
              d.visualProfiles.push(v);
              d.activeVisualProfileId = v.id;
            })
          }
        >
          New
        </button>
        <button
          className="btn small"
          data-testid="new-painterly-profile"
          title="A ready-made anime look you can change: lush greens, warm sun, soft blue shadows."
          onClick={() =>
            update('New painterly anime look', (d) => {
              const v = painterlyAnimeProfile(`Painterly anime ${d.visualProfiles.length + 1}`);
              d.visualProfiles.push(v);
              d.activeVisualProfileId = v.id;
            })
          }
        >
          + Painterly anime look
        </button>
        {project.visualProfiles.length > 1 && (
          <button
            className="btn small danger"
            onClick={() =>
              confirm({
                title: `Delete "${profile.name}"?`,
                message: 'The project will use another visual profile.',
                confirmLabel: 'Delete',
                danger: true,
                onConfirm: () =>
                  update('Delete visual profile', (d) => {
                    d.visualProfiles = d.visualProfiles.filter((v) => v.id !== profile.id);
                    d.activeVisualProfileId = d.visualProfiles[0]?.id ?? null;
                  }),
              })
            }
          >
            Delete
          </button>
        )}
        <span className="spacer" />
        <label className="row small">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} data-testid="compare-styles" /> Compare supported styles side by side
        </label>
      </div>

      {compare && manifest ? (
        <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          {STYLES.filter((s) => s.supported).map((s) => (
            <div key={s.id} className="card" style={{ padding: 8 }}>
              <div className="row">
                <strong className="grow">{s.label}</strong>
                <button className="btn small" onClick={() => edit(`Use ${s.label} style`, (v) => void (v.style = s.id))} disabled={profile.style === s.id}>
                  {profile.style === s.id ? 'In use' : 'Use this'}
                </button>
              </div>
              <div style={{ position: 'relative', height: 240, marginTop: 6, borderRadius: 8, overflow: 'hidden' }}>
                <ManifestView manifest={{ ...manifest, visual: { ...manifest.visual, style: s.id, styleSupported: true } }} testId={`compare-${s.id}`} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ position: 'relative', height: 'min(58vh, 520px)' }}>{manifest && <ManifestView manifest={manifest} testId="art-playground" />}</div>
        </div>
      )}

      <div className="card">
        <h2>Style</h2>
        <div className="options" data-testid="style-carousel">
          {STYLES.map((s) => (
            <button
              key={s.id}
              className={`option ${profile.style === s.id ? 'selected' : ''}`}
              disabled={!s.supported}
              onClick={() => edit(`Use ${s.label} style`, (v) => void (v.style = s.id))}
              data-testid={`style-${s.id}`}
            >
              <strong>{s.label}</strong> {!s.supported && <span className="badge">Planned</span>}
              <div className="desc">{s.description}</div>
            </button>
          ))}
        </div>
        {styleInfo && !styleInfo.supported && <div className="notice warn">This style is not available yet; previews and Unity use realistic shading instead.</div>}
        <h3>Recommendations for your platforms ({platforms.join(', ') || 'not chosen'})</h3>
        <ul className="small" style={{ marginTop: 0 }}>
          {recommendation(platforms, profile.style).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>

      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <div className="card">
          <h2>Colors</h2>
          <label className="field">
            <span className="lbl">Profile name</span>
            <TextInput value={profile.name} onChange={(v) => edit('Rename visual profile', (x) => void (x.name = v))} />
          </label>
          {(['ground', 'wall', 'water', 'accent', 'decor'] as const).map((k) => (
            <label key={k} className="row small" style={{ marginTop: 6 }}>
              <input type="color" value={profile.palette[k]} onChange={(e) => edit('~Change palette', (v) => void (v.palette[k] = e.target.value))} data-testid={`palette-${k}`} />
              <span style={{ textTransform: 'capitalize' }}>{k}</span>
            </label>
          ))}
          <label className="field" style={{ marginTop: 8 }}>
            <span className="lbl">Color intensity (saturation) {profile.saturation.toFixed(2)}</span>
            <input type="range" min={0} max={2} step={0.05} value={profile.saturation} onChange={(e) => edit('~Change saturation', (v) => void (v.saturation = Number(e.target.value)))} />
          </label>
        </div>
        <div className="card">
          <h2>Light and shadow</h2>
          <Slider label="Sun height" unit="°" min={5} max={90} step={1} value={profile.lighting.sunPitch} onChange={(x) => edit('~Change sun height', (v) => void (v.lighting.sunPitch = x))} testId="sun-pitch" />
          <Slider label="Sun direction" unit="°" min={0} max={360} step={1} value={profile.lighting.sunYaw} onChange={(x) => edit('~Change sun direction', (v) => void (v.lighting.sunYaw = x))} />
          <Slider label="Sun brightness" min={0} max={3} step={0.05} value={profile.lighting.sunIntensity} onChange={(x) => edit('~Change sun brightness', (v) => void (v.lighting.sunIntensity = x))} testId="sun-intensity" />
          <Slider label="Ambient light" min={0} max={3} step={0.05} value={profile.lighting.ambientIntensity} onChange={(x) => edit('~Change ambient light', (v) => void (v.lighting.ambientIntensity = x))} />
          <label className="row small">
            <input type="color" value={profile.lighting.sunColor} onChange={(e) => edit('~Change sun color', (v) => void (v.lighting.sunColor = e.target.value))} /> Sun color
            <input type="color" value={profile.lighting.ambientColor} onChange={(e) => edit('~Change ambient color', (v) => void (v.lighting.ambientColor = e.target.value))} /> Ambient color
          </label>
          <label className="row small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={profile.shadows.enabled} onChange={(e) => edit('Toggle shadows', (v) => void (v.shadows.enabled = e.target.checked))} data-testid="shadows-toggle" /> Shadows
          </label>
          {profile.shadows.enabled && (
            <Slider label="Shadow strength" min={0} max={1} step={0.05} value={profile.shadows.strength} onChange={(x) => edit('~Change shadow strength', (v) => void (v.shadows.strength = x))} />
          )}
          <label className="row small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={profile.fog.enabled} onChange={(e) => edit('Toggle fog', (v) => void (v.fog.enabled = e.target.checked))} /> Distance fog
          </label>
          {profile.fog.enabled && (
            <>
              <Slider label="Fog density" min={0.001} max={0.05} step={0.001} value={profile.fog.density} onChange={(x) => edit('~Change fog', (v) => void (v.fog.density = x))} />
              <label className="row small">
                <input type="color" value={profile.fog.color} onChange={(e) => edit('~Change fog color', (v) => void (v.fog.color = e.target.value))} /> Fog color
              </label>
            </>
          )}
        </div>
        <div className="card">
          <h2>Shading</h2>
          <label className="row small">
            <input type="checkbox" checked={profile.outline.enabled} onChange={(e) => edit('Toggle outlines', (v) => void (v.outline.enabled = e.target.checked))} data-testid="outline-toggle" /> Outlines (cel and
            flat styles)
          </label>
          {profile.outline.enabled && (
            <>
              <Slider label="Outline width" min={0.005} max={0.1} step={0.005} value={profile.outline.width} onChange={(x) => edit('~Change outline width', (v) => void (v.outline.width = x))} />
              <label className="row small">
                <input type="color" value={profile.outline.color} onChange={(e) => edit('~Change outline color', (v) => void (v.outline.color = e.target.value))} /> Outline color
              </label>
            </>
          )}
          {profile.style === 'painterly' && <PainterlyControls value={{ ...PAINTERLY_DEFAULTS, ...profile.painterly }} onChange={(label, patch) => edit(label, (v) => void (v.painterly = { ...PAINTERLY_DEFAULTS, ...v.painterly, ...patch }))} />}
          {(profile.style === 'cel' || profile.style === 'painterly') && (
            <label className="field" style={{ marginTop: 8 }}>
              <span className="lbl">Light bands</span>
              <NumberInput value={profile.toonSteps} min={2} max={8} integer onChange={(x) => edit('Change light bands', (v) => void (v.toonSteps = x))} />
            </label>
          )}
          <h3 style={{ marginTop: 12 }}>Reference images</h3>
          <Help help="Collect images that show the look you want. They are stored with the project (check their licenses before using them in a published game)." />
          <div className="row">
            {profile.referenceAssetIds.map((id) => (
              <AssetThumb key={id} assetId={id} size={72} />
            ))}
          </div>
          <button className="btn small" onClick={() => fileRef.current?.click()}>
            + Add reference image
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={SUPPORTED_IMAGE_TYPES}
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const bytes = await f.arrayBuffer();
              const id = await addAsset(project.id, f.name, f.type, bytes);
              update('Add reference image', (d) => {
                d.assets.push({ id, name: f.name, mime: f.type, size: bytes.byteLength, kind: 'image', source: 'upload', createdAt: new Date().toISOString() });
                const v = d.visualProfiles.find((x) => x.id === profile.id);
                v?.referenceAssetIds.push(id);
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}

function Slider({ label, unit, min, max, step, value, onChange, testId }: { label: string; unit?: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; testId?: string }) {
  return (
    <label className="field" style={{ marginTop: 6 }}>
      <span className="lbl">
        {label}: {value}
        {unit}
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} data-testid={testId} />
    </label>
  );
}

function PainterlyControls({ value, onChange }: { value: PainterlySettings; onChange: (label: string, patch: Partial<PainterlySettings>) => void }) {
  return (
    <div data-testid="painterly-controls" style={{ marginTop: 8 }}>
      <h3>Painterly</h3>
      <Slider label="Soft band edges" min={0} max={1} step={0.05} value={value.bandSoftness} onChange={(x) => onChange('~Change band softness', { bandSoftness: x })} testId="painterly-softness" />
      <Slider label="Rim light" min={0} max={1} step={0.05} value={value.rimStrength} onChange={(x) => onChange('~Change rim light', { rimStrength: x })} />
      <Slider label="Brush strokes" min={0} max={0.6} step={0.02} value={value.brushStrength} onChange={(x) => onChange('~Change brush strokes', { brushStrength: x })} />
      <Slider label="Stroke size" unit="m" min={0.5} max={10} step={0.5} value={value.brushScale} onChange={(x) => onChange('~Change stroke size', { brushScale: x })} />
      <div className="row small" style={{ flexWrap: 'wrap', gap: 12 }}>
        <label className="row small">
          <input type="color" value={value.shadowTint} onChange={(e) => onChange('~Change shadow colour', { shadowTint: e.target.value })} /> Shadow colour
        </label>
        <label className="row small">
          <input type="color" value={value.rimColor} onChange={(e) => onChange('~Change rim colour', { rimColor: e.target.value })} /> Rim colour
        </label>
        <label className="row small">
          <input type="color" value={value.skyTop} onChange={(e) => onChange('~Change sky colour', { skyTop: e.target.value })} /> Sky
        </label>
        <label className="row small">
          <input type="color" value={value.skyHorizon} onChange={(e) => onChange('~Change horizon colour', { skyHorizon: e.target.value })} /> Horizon
        </label>
      </div>
    </div>
  );
}
