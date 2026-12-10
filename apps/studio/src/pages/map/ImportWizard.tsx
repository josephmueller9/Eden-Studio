/**
 * Smart Map Import: upload a color-coded map, assign meaning to its colors, resolve anything
 * uncertain, preview the interpretation and convert it into editable geometry and entities.
 * Nothing is guessed silently: suggestions are shown, and only applied when the developer
 * accepts them.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeImage,
  clusterAt,
  convertImport,
  createId,
  DEFAULT_IMPORT_SETTINGS,
  defaultRegistry,
  effectiveRegionCategory,
  hexToRgb,
  IGNORE,
  splitOutlines,
  MERGE,
  OUTLINE,
  importReferencePlacement,
  listAmbiguities,
  regionAt,
  suggestCategory,
  type Ambiguity,
  type ConversionResult,
  type EdenProject,
  type GameMap,
  type ImportAnalysis,
  type ImportAssignments,
  type ImportRegion,
  type ImportSettings,
  type RasterImage,
  type SemanticCategory,
} from '@eden/core';
import { addAsset, update } from '../../lib/store';
import { decodeImage, SUPPORTED_IMAGE_TYPES } from '../../lib/image';
import { Help, Modal, NumberInput } from '../../components/common';
import { fitView, render } from './render';

type Step = 'upload' | 'colors' | 'check' | 'preview';

interface Source {
  name: string;
  mime: string;
  bytes: ArrayBuffer;
  raster: RasterImage;
  bitmap: CanvasImageSource;
}

export function ImportWizard({ project, map, onClose, onDone }: { project: EdenProject; map: GameMap; onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<Step>('upload');
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [settings, setSettings] = useState<ImportSettings>({ ...DEFAULT_IMPORT_SETTINGS, mapWidth: map.width, mapHeight: map.height });
  const [lockAspect, setLockAspect] = useState(true);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [assign, setAssign] = useState<ImportAssignments>({ colors: {}, regions: {} });
  const [ack, setAck] = useState<{ unmatched?: boolean; blends?: boolean }>({});
  const [activeCluster, setActiveCluster] = useState<string | null>(null);
  const [activeRegion, setActiveRegion] = useState<string | null>(null);
  // several regions chosen at once with a box (an emblem drawn as many stripes, a cluster of marks)
  const [boxMode, setBoxMode] = useState(false);
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState<'original' | 'colors' | 'result'>('result');
  const [conversion, setConversion] = useState<ConversionResult | null>(null);
  const [replace, setReplace] = useState(false);
  // the "use only the framed map?" question is asked once per image
  const [cropAnswered, setCropAnswered] = useState(false);
  // categories created during this import (added to the project when the import is applied)
  const [newCats, setNewCats] = useState<SemanticCategory[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(() => [...project.categories, ...newCats], [project.categories, newCats]);
  const hasContent = map.shapes.length + map.entities.length + map.zones.length + map.paths.length > 0;

  const loadFile = async (file: File) => {
    setError(null);
    setBusy('Reading image…');
    try {
      const bytes = await file.arrayBuffer();
      const { raster, bitmap } = await decodeImage(bytes, file.type);
      setSource({ name: file.name, mime: file.type || 'image/png', bytes, raster, bitmap });
      setCropAnswered(false);
      const aspect = raster.height / raster.width;
      setSettings((s) => {
        const { crop: _old, ...rest } = s;
        return { ...rest, mapHeight: Math.round(s.mapWidth * aspect * 100) / 100 };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runAnalysis = (s: ImportSettings, keepAssignments: boolean) => {
    if (!source) return;
    setBusy('Finding colors and regions…');
    setTimeout(() => {
      try {
        const a = analyzeImage(source.raster, s);
        setAnalysis(a);
        setConversion(null);
        if (!keepAssignments) setAssign({ colors: {}, regions: {} });
        else {
          // keep color assignments for clusters that still exist (by nearest color)
          setAssign((prev) => {
            const colors: Record<string, string> = {};
            for (const c of a.clusters) {
              const old = prev.colors[c.id];
              if (old) colors[c.id] = old;
            }
            return { colors, regions: {} };
          });
        }
        setActiveCluster(a.clusters[0]?.id ?? null);
        setStep('colors');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    }, 30);
  };

  const placement = useMemo(() => (analysis ? importReferencePlacement(analysis) : null), [analysis]);
  const ambiguities = useMemo(() => (analysis ? listAmbiguities(analysis, assign, categories, ack) : []), [analysis, assign, categories, ack]);

  const doConvert = () => {
    if (!analysis || !source) return;
    setBusy('Converting regions into map geometry…');
    setTimeout(() => {
      try {
        setConversion(convertImport({ analysis, assignments: assign, categories, map, assetId: 'preview', fileName: source.name }));
        setStep('preview');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    }, 30);
  };

  const apply = async () => {
    if (!analysis || !source || !conversion) return;
    setBusy('Saving…');
    const assetId = await addAsset(project.id, source.name, source.mime, source.bytes);
    // re-run conversion with the real asset id so the record points at the stored source image
    const result = convertImport({ analysis, assignments: assign, categories, map, assetId, fileName: source.name });
    update(`Import map image ${source.name}`, (d) => {
      const p = d as unknown as EdenProject;
      const m = p.maps.find((x) => x.id === map.id)!;
      for (const c of newCats) if (!p.categories.some((x) => x.id === c.id)) p.categories.push(c);
      p.assets.push({ id: assetId, name: source.name, mime: source.mime, size: source.bytes.byteLength, kind: 'image', source: 'import-source', createdAt: new Date().toISOString() });
      const oldW = m.width;
      const oldH = m.height;
      if (replace) {
        m.shapes = [];
        m.zones = [];
        m.entities = [];
        m.paths = [];
      }
      m.width = analysis.settings.mapWidth;
      m.height = analysis.settings.mapHeight;
      if (m.symmetry.origin.x === oldW / 2 && m.symmetry.origin.y === oldH / 2) m.symmetry.origin = { x: m.width / 2, y: m.height / 2 };
      m.shapes.push(...result.shapes);
      m.zones.push(...result.zones);
      m.entities.push(...result.entities);
      m.imports.push(result.record);
      m.reference = { assetId, visible: true, opacity: 0.35, ...importReferencePlacement(analysis) };
    });
    setBusy(null);
    onDone();
  };

  /** Analyse only part of the image (or the whole image again, with null); the map keeps the part's proportions. */
  const applyCrop = (crop: ImportSettings['crop'] | null) => {
    if (!source) return;
    setCropAnswered(true);
    const w = crop ? crop.width : source.raster.width;
    const h = crop ? crop.height : source.raster.height;
    const { crop: _old, ...rest } = settings;
    const next: ImportSettings = { ...rest, ...(crop ? { crop } : {}), mapHeight: Math.round(((settings.mapWidth * h) / w) * 100) / 100 };
    setSettings(next);
    runAnalysis(next, false);
  };

  const assignColor = (clusterId: string, categoryId: string) => setAssign((a) => ({ ...a, colors: { ...a.colors, [clusterId]: categoryId } }));
  const assignRegion = (regionId: string, value: string | null) =>
    setAssign((a) => {
      const regions = { ...a.regions };
      if (value === null) delete regions[regionId];
      else regions[regionId] = value;
      return { ...a, regions };
    });

  const stepIndex = ['upload', 'colors', 'check', 'preview'].indexOf(step);

  return (
    <Modal title="Smart Map Import" onClose={onClose} wide testId="import-wizard">
      <div className="steps" style={{ marginBottom: 12 }}>
        {['1. Upload', '2. Colors', '3. Check', '4. Preview'].map((s, i) => (
          <span key={s} className={`step ${i <= stepIndex ? 'on' : ''}`}>
            {s}
          </span>
        ))}
      </div>
      {error && <div className="notice danger">{error}</div>}
      {busy && <div className="notice info" data-testid="import-busy">{busy}</div>}

      {step === 'upload' && (
        <div className="col">
          <Help
            help="Upload a hand-drawn or digital map where colors mean things (for example green = ground, grey = walls, blue = water). Eden Studio keeps your layout exactly: it never redesigns, adds or moves anything."
            detail="Photos and scans work best when the paper is evenly lit. Highlighter strokes, JPEG compression and slight color variations are handled; anything uncertain is shown to you for confirmation."
          />
          <div
            className="card flat"
            style={{ textAlign: 'center', padding: 24, borderStyle: 'dashed' }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) void loadFile(f);
            }}
          >
            <button className="btn primary" onClick={() => fileRef.current?.click()} data-testid="import-choose-file">
              Choose a map image
            </button>
            <div className="small muted" style={{ marginTop: 6 }}>
              or drop it here · PNG, JPEG, WebP, GIF, BMP or SVG
            </div>
            <input
              ref={fileRef}
              type="file"
              accept={SUPPORTED_IMAGE_TYPES}
              className="hidden"
              data-testid="import-file-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void loadFile(f);
              }}
            />
          </div>
          {source && (
            <div className="import-grid">
              <div className="import-preview">
                <SourceThumb source={source} />
              </div>
              <div className="col">
                <div className="small">
                  <strong>{source.name}</strong> · {source.raster.width} × {source.raster.height} px
                </div>
                <h3>Real-world size</h3>
                <Help help="How large is the area the image shows, in meters? A typical MOBA map is 100–200 m across. The image proportions are kept." />
                <div className="row">
                  <label className="field" style={{ width: 120 }}>
                    <span className="lbl">Width (m)</span>
                    <NumberInput
                      value={settings.mapWidth}
                      min={4}
                      max={5000}
                      testId="import-map-width"
                      onChange={(v) =>
                        setSettings((s) => ({ ...s, mapWidth: v, mapHeight: lockAspect ? Math.round(v * (source.raster.height / source.raster.width) * 100) / 100 : s.mapHeight }))
                      }
                    />
                  </label>
                  <label className="field" style={{ width: 120 }}>
                    <span className="lbl">Height (m)</span>
                    <NumberInput
                      value={settings.mapHeight}
                      min={4}
                      max={5000}
                      onChange={(v) => setSettings((s) => ({ ...s, mapHeight: v, mapWidth: lockAspect ? Math.round(v * (source.raster.width / source.raster.height) * 100) / 100 : s.mapWidth }))}
                    />
                  </label>
                  <label className="row small">
                    <input type="checkbox" checked={lockAspect} onChange={(e) => setLockAspect(e.target.checked)} /> Keep proportions
                  </label>
                </div>
                <div className="small muted">
                  Scale: 1 image pixel = {(settings.mapWidth / source.raster.width).toFixed(3)} m
                </div>
                <AnalysisSettings settings={settings} setSettings={setSettings} />
                <div>
                  <button className="btn primary" onClick={() => runAnalysis(settings, false)} disabled={!!busy} data-testid="import-analyze">
                    Find colors
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {step !== 'upload' && analysis && source && (
        <div className="import-grid">
          <div className="col">
            <div className="row">
              {(['original', 'colors', 'result'] as const).map((m) => (
                <button key={m} className={`btn small ${previewMode === m ? 'active' : ''}`} onClick={() => setPreviewMode(m)}>
                  {m === 'original' ? 'Original' : m === 'colors' ? 'Detected colors' : 'Meaning'}
                </button>
              ))}
            </div>
            {step === 'preview' && conversion ? (
              <ResultPreview
                project={project}
                map={map}
                conversion={conversion}
                source={source}
                settings={analysis.settings}
                placement={placement!}
                categories={categories}
              />
            ) : (
              <AnalysisPreview
                source={source}
                analysis={analysis}
                assign={assign}
                categories={categories}
                mode={previewMode}
                activeCluster={activeCluster}
                activeRegion={activeRegion}
                selectedRegions={selectedRegions}
                boxMode={boxMode}
                onBox={(box) => {
                  const ids = analysis.regions
                    .filter((r) => r.bbox.minX >= box.minX && r.bbox.maxX <= box.maxX && r.bbox.minY >= box.minY && r.bbox.maxY <= box.maxY)
                    .map((r) => r.id);
                  setSelectedRegions(ids);
                  setActiveRegion(null);
                }}
                onClearFocus={() => {
                  setActiveCluster(null);
                  setActiveRegion(null);
                }}
                onPick={(x, y) => {
                  const c = clusterAt(analysis, x, y);
                  const r = regionAt(analysis, x, y);
                  if (c) setActiveCluster(c.id);
                  if (r) setActiveRegion(r.id);
                }}
              />
            )}
            <Help help="Click the image to pick a color (eyedropper) and inspect the region under the cursor." />
            {step !== 'preview' && (
              <div className="row small">
                <button
                  className={`btn small ${boxMode ? 'active' : ''}`}
                  onClick={() => {
                    setBoxMode((b) => !b);
                    setSelectedRegions([]);
                  }}
                  data-testid="import-box-mode"
                >
                  {boxMode ? 'Done selecting' : 'Select several regions'}
                </button>
                {boxMode && <span className="muted">Drag a box over the image: every region that lies entirely inside it is selected.</span>}
              </div>
            )}
            {boxMode && selectedRegions.length > 0 && step !== 'preview' && (
              <MultiRegionPanel
                count={selectedRegions.length}
                categories={categories}
                onAssign={(v) => setAssign((a) => {
                  const regions = { ...a.regions };
                  for (const id of selectedRegions) {
                    if (v === null) delete regions[id];
                    else regions[id] = v;
                  }
                  return { ...a, regions };
                })}
                onClear={() => setSelectedRegions([])}
              />
            )}
            {activeRegion && step !== 'preview' && (
              <RegionPanel analysis={analysis} regionId={activeRegion} assign={assign} categories={categories} onAssign={assignRegion} />
            )}
          </div>
          <div className="col">
            {step === 'colors' && (
              <>
                <div className="row">
                  <h3 className="grow" style={{ margin: 0 }}>
                    What does each color mean? ({analysis.clusters.filter((c) => assign.colors[c.id]).length}/{analysis.clusters.length})
                  </h3>
                </div>
                {analysis.suggestedCrop && !cropAnswered && (
                  <div className="notice info small col" data-testid="import-crop-question">
                    <strong>Is the map only the framed part of this image?</strong>
                    <span>Things around it (a title, a legend, margins) would otherwise be imported as part of the map. The image itself is kept whole.</span>
                    <CropThumb source={source} crop={analysis.suggestedCrop} />
                    <div className="row">
                      <button className="btn small primary" onClick={() => applyCrop(analysis.suggestedCrop!)} data-testid="import-crop-yes">
                        Yes, use only the framed map
                      </button>
                      <button className="btn small" onClick={() => setCropAnswered(true)} data-testid="import-crop-no">
                        No, use the whole image
                      </button>
                    </div>
                  </div>
                )}
                {analysis.settings.crop && (
                  <div className="small muted row" data-testid="import-crop-active">
                    <span className="grow">
                      Using the framed part of the image ({analysis.crop.width} × {analysis.crop.height} of {analysis.sourceWidth} × {analysis.sourceHeight} px).
                    </span>
                    <button className="btn small" onClick={() => applyCrop(null)}>
                      Use the whole image
                    </button>
                  </div>
                )}
                <Help help="Pick a meaning for every color. The matching regions are highlighted while you work on a color. Suggestions are only applied when you click them." />
                <div className="row">
                  <button
                    className="btn small"
                    onClick={() => {
                      const colors = { ...assign.colors };
                      for (const c of analysis.clusters) {
                        if (colors[c.id]) continue;
                        const s = suggestCategory(c.lab, categories.filter((x) => x.kind !== 'ignore'));
                        if (s && s.confidence >= 0.5) colors[c.id] = s.categoryId;
                      }
                      setAssign((a) => ({ ...a, colors }));
                    }}
                    data-testid="import-accept-suggestions"
                  >
                    Use confident suggestions
                  </button>
                  <label className="row small">
                    Color tolerance
                    <input
                      type="range"
                      min={4}
                      max={40}
                      step={1}
                      value={settings.tolerance}
                      onChange={(e) => setSettings((s) => ({ ...s, tolerance: Number(e.target.value) }))}
                      onPointerUp={() => runAnalysis(settings, true)}
                      onKeyUp={() => runAnalysis(settings, true)}
                      data-testid="import-tolerance"
                    />
                    {settings.tolerance}
                  </label>
                </div>
                <div className="col" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
                  {analysis.clusters.map((c) => (
                    <ColorRow
                      key={c.id}
                      cluster={c}
                      active={activeCluster === c.id}
                      onActivate={() => setActiveCluster(c.id)}
                      categories={categories}
                      value={assign.colors[c.id]}
                      onAssign={(cat) => assignColor(c.id, cat)}
                      project={project}
                      onCreateCategory={(cat) => {
                        setNewCats((n) => [...n, cat]);
                        assignColor(c.id, cat.id);
                      }}
                      onEditNewCategory={(id, patch) => setNewCats((n) => n.map((x) => (x.id === id ? { ...x, ...patch, properties: { ...x.properties, ...(patch.properties ?? {}) } } : x)))}
                      newCats={newCats}
                    />
                  ))}
                </div>
                <div className="row wizard-actions">
                  <button className="btn" onClick={() => setStep('upload')}>
                    Back
                  </button>
                  <span className="spacer" />
                  <button className="btn primary" disabled={analysis.clusters.some((c) => !assign.colors[c.id])} onClick={() => setStep('check')} data-testid="import-to-check">
                    Next: check uncertain spots
                  </button>
                  {analysis.clusters.some((c) => !assign.colors[c.id]) && (
                    <span className="why small muted">
                      Pick a meaning for {analysis.clusters.filter((c) => !assign.colors[c.id]).length} more color(s) first.
                    </span>
                  )}
                </div>
              </>
            )}
            {step === 'check' && (
              <CheckStep
                analysis={analysis}
                ambiguities={ambiguities}
                assign={assign}
                categories={categories}
                onAssignRegion={assignRegion}
                onAck={(k) => setAck((a) => ({ ...a, [k]: true }))}
                onFocusRegion={(id) => setActiveRegion(id)}
                onBack={() => setStep('colors')}
                onNext={doConvert}
                busy={!!busy}
                setAssign={setAssign}
              />
            )}
            {step === 'preview' && conversion && (
              <div className="col" data-testid="import-preview-step">
                <h3>Preview</h3>
                <div className="small">
                  {conversion.shapes.length} areas · {conversion.zones.length} zones · {conversion.entities.length} entities will be created.
                </div>
                <EntitySummary conversion={conversion} project={project} />
                {conversion.warnings.map((w, i) => (
                  <div key={i} className="notice warn small">
                    {w}
                  </div>
                ))}
                <Help help="Each region becomes its own editable object. The original image is stored with the project and shown as an overlay you can hide or download later." />
                {hasContent && (
                  <div className="notice warn small">
                    This map already has content.
                    <label className="row" style={{ marginTop: 4 }}>
                      <input type="radio" checked={!replace} onChange={() => setReplace(false)} /> Add the imported content to it
                    </label>
                    <label className="row">
                      <input type="radio" checked={replace} onChange={() => setReplace(true)} data-testid="import-replace" /> Replace all areas, zones, paths and entities (undo is available)
                    </label>
                  </div>
                )}
                <div className="row wizard-actions">
                  <button className="btn" onClick={() => setStep('check')}>
                    Back
                  </button>
                  <span className="spacer" />
                  <button className="btn primary" onClick={() => void apply()} disabled={!!busy} data-testid="import-apply">
                    Import into the map
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function AnalysisSettings({ settings, setSettings }: { settings: ImportSettings; setSettings: (fn: (s: ImportSettings) => ImportSettings) => void }) {
  return (
    <details>
      <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
        Recognition settings
      </summary>
      <div className="grid2" style={{ marginTop: 6 }}>
        <label className="field">
          <span className="lbl">Color tolerance</span>
          <NumberInput value={settings.tolerance} min={2} max={60} onChange={(v) => setSettings((s) => ({ ...s, tolerance: v }))} />
          <span className="help">Higher groups more similar colors together.</span>
        </label>
        <label className="field">
          <span className="lbl">Detail (pixels)</span>
          <NumberInput value={settings.workingResolution} min={64} max={2048} integer onChange={(v) => setSettings((s) => ({ ...s, workingResolution: v }))} />
          <span className="help">Long side of the analysis image. Higher keeps finer detail but is slower.</span>
        </label>
        <label className="field">
          <span className="lbl">Noise cleanup passes</span>
          <NumberInput value={settings.cleanupPasses} min={0} max={6} integer onChange={(v) => setSettings((s) => ({ ...s, cleanupPasses: v }))} />
        </label>
        <label className="field">
          <span className="lbl">Smallest region to trust (px)</span>
          <NumberInput value={settings.minRegionPixels} min={1} max={10000} integer onChange={(v) => setSettings((s) => ({ ...s, minRegionPixels: v }))} />
          <span className="help">Smaller spots are shown to you as possible noise.</span>
        </label>
        <label className="field">
          <span className="lbl">Outline simplification (px)</span>
          <NumberInput value={settings.simplify} min={0} max={5} step={0.1} onChange={(v) => setSettings((s) => ({ ...s, simplify: v }))} />
        </label>
        <label className="field">
          <span className="lbl">Smoothing (0 = off)</span>
          <NumberInput value={settings.smoothing} min={0} max={4} integer onChange={(v) => setSettings((s) => ({ ...s, smoothing: v }))} />
          <span className="help">Rounds the jagged pixel outlines of hand-drawn maps.</span>
        </label>
      </div>
    </details>
  );
}

function SourceThumb({ source }: { source: Source }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = Math.min(600, source.raster.width);
    c.width = w;
    c.height = Math.round((w * source.raster.height) / source.raster.width);
    c.getContext('2d')!.drawImage(source.bitmap, 0, 0, c.width, c.height);
  }, [source]);
  return <canvas ref={ref} />;
}

function CropThumb({ source, crop }: { source: Source; crop: NonNullable<ImportSettings['crop']> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = Math.min(320, source.raster.width);
    const k = w / source.raster.width;
    c.width = w;
    c.height = Math.round(source.raster.height * k);
    const ctx = c.getContext('2d')!;
    ctx.globalAlpha = 0.35;
    ctx.drawImage(source.bitmap, 0, 0, c.width, c.height);
    ctx.globalAlpha = 1;
    ctx.drawImage(source.bitmap, crop.x, crop.y, crop.width, crop.height, crop.x * k, crop.y * k, crop.width * k, crop.height * k);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#d33';
    ctx.lineWidth = 2;
    ctx.strokeRect(crop.x * k, crop.y * k, crop.width * k, crop.height * k);
  }, [source, crop]);
  return <canvas ref={ref} style={{ maxWidth: '100%', alignSelf: 'flex-start' }} />;
}

function AnalysisPreview({
  source,
  analysis,
  assign,
  categories,
  mode,
  activeCluster,
  activeRegion,
  selectedRegions = [],
  boxMode = false,
  onBox,
  onPick,
  onClearFocus,
}: {
  source: Source;
  analysis: ImportAnalysis;
  assign: ImportAssignments;
  categories: SemanticCategory[];
  mode: 'original' | 'colors' | 'result';
  activeCluster: string | null;
  activeRegion: string | null;
  selectedRegions?: string[];
  boxMode?: boolean;
  onBox?: (box: { minX: number; minY: number; maxX: number; maxY: number }) => void;
  onPick: (x: number, y: number) => void;
  onClearFocus?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width: w, height: h } = analysis;
  const activeIdx = activeCluster ? analysis.clusters.findIndex((cl) => cl.id === activeCluster) : -1;
  // The color being looked for is shown as it is; everything else turns grey and moves to the opposite brightness
  // (dark around light colors, light around dark ones), so even a few-pixel mark of that color stands out.
  const focus = useMemo(() => {
    if (activeIdx < 0) return null;
    const cluster = analysis.clusters[activeIdx];
    const cat = categories.find((c) => c.id === assign.colors[cluster.id]);
    const shown = mode === 'result' && cat ? hexToRgb(cat.color) : hexToRgb(cluster.color);
    return { cluster, shown, darkRest: relativeLuminance(shown) > 0.3 };
  }, [analysis, activeIdx, categories, assign, mode]);
  // small marks get a ring around them so they can be found at a glance
  const locators = useMemo(() => {
    const side = Math.max(w, h);
    const small = (r: ImportRegion) => Math.max(r.bbox.maxX - r.bbox.minX + 1, r.bbox.maxY - r.bbox.minY + 1) <= Math.max(6, side * 0.04);
    const picked = new Set<ImportRegion>();
    if (focus) for (const r of analysis.regions) if (r.clusterId === focus.cluster.id && small(r)) picked.add(r);
    for (const id of [activeRegion, ...selectedRegions]) {
      const r = id ? analysis.regions.find((x) => x.id === id) : undefined;
      if (r && small(r)) picked.add(r);
    }
    // marks close together share one ring
    const minR = side * 0.022;
    const ring = (b: ImportRegion['bbox']) => ({
      x: (b.minX + b.maxX + 1) / 2,
      y: (b.minY + b.maxY + 1) / 2,
      r: Math.max(Math.hypot(b.maxX - b.minX + 1, b.maxY - b.minY + 1) / 2 + 3, minR),
    });
    const groups: { key: string; box: ImportRegion['bbox']; marks: number; x: number; y: number; r: number }[] = [];
    for (const reg of picked) {
      const own = ring(reg.bbox);
      const near = groups.find((g) => Math.hypot(g.x - own.x, g.y - own.y) < g.r + own.r * 0.5);
      if (near) {
        const b = near.box;
        near.box = { minX: Math.min(b.minX, reg.bbox.minX), minY: Math.min(b.minY, reg.bbox.minY), maxX: Math.max(b.maxX, reg.bbox.maxX), maxY: Math.max(b.maxY, reg.bbox.maxY) };
        near.marks += focus && reg.clusterId === focus.cluster.id ? 1 : 0;
        Object.assign(near, ring(near.box));
      } else groups.push({ key: reg.id, box: { ...reg.bbox }, marks: focus && reg.clusterId === focus.cluster.id ? 1 : 0, ...own });
      if (groups.length >= 150) break;
    }
    return groups;
  }, [analysis, focus, activeRegion, selectedRegions, w, h]);
  const smallCount = locators.reduce((n, l) => n + l.marks, 0);
  useEffect(() => {
    const c = ref.current!;
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const catColor = new Map(categories.map((x) => [x.id, hexToRgb(x.color)]));
    const regionColor: ([number, number, number] | null)[] = analysis.regions.map((r) => {
      if (mode === 'colors') return hexToRgb(analysis.clusters.find((cl) => cl.id === r.clusterId)!.color);
      const cat = effectiveRegionCategory(analysis, assign, r);
      if (!cat) return [255, 0, 255];
      if (cat === IGNORE) return [235, 235, 235];
      if (cat === OUTLINE) return [40, 60, 90];
      return catColor.get(cat) ?? [255, 0, 255];
    });
    const activeRegionIdx = activeRegion ? analysis.regions.findIndex((r) => r.id === activeRegion) : -1;
    const selected = new Set(selectedRegions.map((id) => analysis.regions.findIndex((r) => r.id === id)));
    // in the meaning view, boundary lines are shown split between the areas on each side, as they will be imported
    const regionMap = mode === 'result' ? splitOutlines(analysis, assign) : analysis.regionMap;
    if (mode === 'original') {
      const { crop } = analysis;
      ctx.drawImage(source.bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, w, h);
      const base = ctx.getImageData(0, 0, w, h);
      img.data.set(base.data);
    }
    // 1 = the color being looked for, 2 = the picked or selected region(s)
    const hi = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const ri = regionMap[i];
      if ((activeRegionIdx >= 0 && ri === activeRegionIdx) || selected.has(ri)) hi[i] = 2;
      else if (activeIdx >= 0 && analysis.labels[i] === activeIdx) hi[i] = 1;
    }
    const regionMark = contrastingMark(focus?.shown ?? null);
    const clusterRgb = analysis.clusters.map((cl) => hexToRgb(cl.color));
    const assigned = analysis.regions.map((r) => !!effectiveRegionCategory(analysis, assign, r));
    const halo: [number, number, number] = focus && focus.darkRest ? [255, 255, 255] : [0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      const ri = regionMap[i];
      let rgb: [number, number, number];
      if (mode === 'original') rgb = [img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]];
      else rgb = regionColor[ri] ?? [0, 0, 0];
      if (hi[i] === 2) rgb = regionMark;
      // the color being looked for keeps its own color (or its meaning, once it has one) in every view
      else if (hi[i] === 1 && mode !== 'original' && !(mode === 'result' && assigned[ri])) rgb = clusterRgb[activeIdx];
      else if (hi[i] === 0 && (focus || activeRegionIdx >= 0 || selected.size > 0) && touchesHighlight(hi, i, w, h)) rgb = halo;
      else if (hi[i] === 0 && focus) {
        // grey, low-contrast rest of the map at the opposite brightness of the color being looked for
        const base = mode === 'original' ? rgb : clusterRgb[analysis.labels[i]];
        const g = (base[0] * 0.299 + base[1] * 0.587 + base[2] * 0.114) / 255;
        const v = focus.darkRest ? 28 + g * 62 : 182 + g * 58;
        rgb = [v, v, v];
      }
      img.data[i * 4] = rgb[0];
      img.data[i * 4 + 1] = rgb[1];
      img.data[i * 4 + 2] = rgb[2];
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [source, analysis, assign, categories, mode, activeIdx, focus, activeRegion, selectedRegions, w, h]);
  // box selection, in analysis pixels
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const toPx = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * w, y: ((e.clientY - r.top) / r.height) * h };
  };
  return (
    <div className="import-preview">
      <div className="import-canvas">
        <canvas
          ref={ref}
          style={{ imageRendering: 'pixelated' }}
          data-testid="import-preview-canvas"
          onPointerDown={(e) => {
            if (!boxMode) return;
            (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
            const p = toPx(e);
            setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
          }}
          onPointerMove={(e) => {
            if (!drag) return;
            const p = toPx(e);
            setDrag((d) => (d ? { ...d, x1: p.x, y1: p.y } : d));
          }}
          onPointerUp={() => {
            if (!drag) return;
            onBox?.({ minX: Math.min(drag.x0, drag.x1), minY: Math.min(drag.y0, drag.y1), maxX: Math.max(drag.x0, drag.x1), maxY: Math.max(drag.y0, drag.y1) });
            setDrag(null);
          }}
          onClick={(e) => {
            if (boxMode) return;
            const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
            onPick(Math.floor(((e.clientX - r.left) / r.width) * w), Math.floor(((e.clientY - r.top) / r.height) * h));
          }}
        />
        {locators.length > 0 && (
          <svg className={`locators ${focus?.darkRest ? 'on-dark' : 'on-light'}`} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
            {locators.map((l) => (
              <g key={l.key} data-testid="import-locator">
                <circle cx={l.x} cy={l.y} r={l.r} className="ring-under" vectorEffect="non-scaling-stroke" />
                <circle cx={l.x} cy={l.y} r={l.r} className="ring" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </svg>
        )}
        {drag && (
          <div
            style={{
              position: 'absolute',
              left: `${(Math.min(drag.x0, drag.x1) / w) * 100}%`,
              top: `${(Math.min(drag.y0, drag.y1) / h) * 100}%`,
              width: `${(Math.abs(drag.x1 - drag.x0) / w) * 100}%`,
              height: `${(Math.abs(drag.y1 - drag.y0) / h) * 100}%`,
              border: '2px dashed #d9480f',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
      {focus && (
        <div className="focus-bar" data-testid="import-focus-bar">
          <span className="swatch" style={{ background: focus.cluster.color }} />
          <span>
            Showing <strong>{focus.cluster.color}</strong> only, the rest is greyed out
            {smallCount > 0 && (
              <>
                {' '}
                · {smallCount} small mark{smallCount === 1 ? '' : 's'} circled
              </>
            )}
          </span>
          {onClearFocus && (
            <button className="btn small ghost" onClick={onClearFocus} data-testid="import-focus-clear">
              Show all colors
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** WCAG relative luminance of an sRGB color, 0 (black) to 1 (white). */
function relativeLuminance([r, g, b]: [number, number, number]): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/** The highlight for a picked region: whichever of orange, blue or magenta is furthest from the color being looked for. */
function contrastingMark(from: [number, number, number] | null): [number, number, number] {
  const marks: [number, number, number][] = [
    [255, 106, 0],
    [0, 132, 255],
    [225, 0, 170],
  ];
  if (!from) return marks[0];
  const dist = (m: [number, number, number]) => (m[0] - from[0]) ** 2 + (m[1] - from[1]) ** 2 + (m[2] - from[2]) ** 2;
  return marks.reduce((best, m) => (dist(m) > dist(best) ? m : best));
}

/** Whether a pixel that is not highlighted touches one that is (8 neighbours): those pixels draw the outline. */
function touchesHighlight(hi: Uint8Array, i: number, w: number, h: number): boolean {
  const x = i % w;
  const y = (i - x) / w;
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= h) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if ((dx || dy) && xx >= 0 && xx < w && hi[yy * w + xx]) return true;
    }
  }
  return false;
}

function ColorRow({
  cluster,
  active,
  onActivate,
  categories,
  value,
  onAssign,
  project,
  onCreateCategory,
  onEditNewCategory,
  newCats,
}: {
  cluster: ImportAnalysis['clusters'][number];
  active: boolean;
  onActivate: () => void;
  categories: SemanticCategory[];
  value: string | undefined;
  onAssign: (cat: string) => void;
  project: EdenProject;
  onCreateCategory: (cat: SemanticCategory) => void;
  onEditNewCategory: (id: string, patch: Partial<SemanticCategory>) => void;
  newCats: SemanticCategory[];
}) {
  const suggestion = suggestCategory(cluster.lab, categories.filter((c) => c.kind !== 'ignore'));
  const cat = categories.find((c) => c.id === value);
  const type = cat?.kind === 'entity' ? defaultRegistry.entityType(cat.entityTypeId ?? '') : undefined;
  const isNew = cat && newCats.some((n) => n.id === cat.id);
  return (
    <div className={`colorrow ${active ? 'active' : ''}`} onClick={onActivate} data-testid="import-color-row" data-color={cluster.color}>
      <span className="swatch" style={{ background: cluster.color, width: 26, height: 26 }} />
      <div className="col" style={{ gap: 4 }}>
        <div className="small">
          <strong>{cluster.color}</strong> · {(cluster.share * 100).toFixed(1)}% of the image · {cluster.regionIds.length} region(s)
        </div>
        <select
          value={value ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__new_area' || v === '__new_entity') {
              const id = createId('cat');
              onCreateCategory({
                id,
                name: v === '__new_area' ? 'Custom area' : 'Custom marker',
                color: cluster.color,
                kind: v === '__new_area' ? 'area' : 'entity',
                surface: v === '__new_area' ? 'walkable' : undefined,
                entityTypeId: v === '__new_entity' ? 'custom' : undefined,
                properties: {},
              });
            } else onAssign(v);
          }}
          data-testid="import-color-category"
        >
          <option value="">— choose a meaning —</option>
          <optgroup label="Areas">
            {categories
              .filter((c) => c.kind === 'area')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </optgroup>
          <optgroup label="Entities (each region becomes one)">
            {categories
              .filter((c) => c.kind === 'entity')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </optgroup>
          <optgroup label="Not part of the map">
            <option value={OUTLINE}>Boundary line between areas (not a wall)</option>
            <option value={MERGE}>Part of the drawing around it (shading, details, text)</option>
            <option value={IGNORE}>Ignore (background, legend)</option>
          </optgroup>
          <option value="__new_area">+ New area category…</option>
          <option value="__new_entity">+ New entity category…</option>
        </select>
        {!value && suggestion && suggestion.confidence >= 0.25 && (
          <button
            className="btn small ghost"
            style={{ alignSelf: 'flex-start' }}
            onClick={(e) => {
              e.stopPropagation();
              onAssign(suggestion.categoryId);
            }}
          >
            Looks like {categories.find((c) => c.id === suggestion.categoryId)?.name} ({Math.round(suggestion.confidence * 100)}% similar color) · use it
          </button>
        )}
        {isNew && cat && (
          <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <input type="text" value={cat.name} onChange={(e) => onEditNewCategory(cat.id, { name: e.target.value })} aria-label="Category name" />
            {cat.kind === 'area' ? (
              <select value={cat.surface} onChange={(e) => onEditNewCategory(cat.id, { surface: e.target.value as SemanticCategory['surface'] })}>
                <option value="walkable">Walkable</option>
                <option value="blocking">Blocking</option>
                <option value="water">Water</option>
                <option value="decorative">Decorative</option>
                <option value="zone">Zone</option>
              </select>
            ) : (
              <select value={cat.entityTypeId} onChange={(e) => onEditNewCategory(cat.id, { entityTypeId: e.target.value })}>
                {defaultRegistry.entityTypes().map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {/* category-specific questions */}
        {cat?.kind === 'entity' && type?.teamed && (
          <TeamQuestion cat={cat} cluster={cluster} project={project} categories={categories} onAssign={onAssign} onCreateCategory={onCreateCategory} />
        )}
        {cat?.kind === 'area' && cat.surface === 'blocking' && (
          <div className="small muted">
            Wall height: {String(cat.properties.height ?? 3)} m (change it later under Categories).
          </div>
        )}
      </div>
    </div>
  );
}

/** "Which team do these belong to?" Creates (or reuses) a team-specific category for the color. */
function TeamQuestion({
  cat,
  cluster,
  project,
  categories,
  onAssign,
  onCreateCategory,
}: {
  cat: SemanticCategory;
  cluster: ImportAnalysis['clusters'][number];
  project: EdenProject;
  categories: SemanticCategory[];
  onAssign: (cat: string) => void;
  onCreateCategory: (cat: SemanticCategory) => void;
}) {
  const team = typeof cat.properties.team === 'string' ? cat.properties.team : '';
  if (project.teams.length === 0) return <div className="small muted">No teams exist yet, so these will be neutral. Add the Teams system to assign sides.</div>;
  return (
    <label className="row small" onClick={(e) => e.stopPropagation()}>
      Which team do these belong to?
      <select
        value={team}
        data-testid="import-color-team"
        onChange={(e) => {
          const t = e.target.value;
          const baseId = typeof cat.properties.baseCategory === 'string' ? cat.properties.baseCategory : cat.id;
          const base = categories.find((c) => c.id === baseId) ?? cat;
          if (!t) {
            onAssign(base.id);
            return;
          }
          const existing = categories.find((c) => c.properties.baseCategory === base.id && c.properties.team === t);
          if (existing) {
            onAssign(existing.id);
            return;
          }
          const teamName = project.teams.find((x) => x.id === t)?.name ?? t;
          onCreateCategory({
            id: createId('cat'),
            name: `${base.name} (${teamName})`,
            color: cluster.color,
            kind: 'entity',
            entityTypeId: base.entityTypeId,
            properties: { ...base.properties, team: t, baseCategory: base.id },
            description: `${base.name} of team ${teamName}, created during map import.`,
          });
        }}
      >
        <option value="">No team / neutral</option>
        {project.teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function RegionPanel({
  analysis,
  regionId,
  assign,
  categories,
  onAssign,
}: {
  analysis: ImportAnalysis;
  regionId: string;
  assign: ImportAssignments;
  categories: SemanticCategory[];
  onAssign: (id: string, v: string | null) => void;
}) {
  const r = analysis.regions.find((x) => x.id === regionId);
  if (!r) return null;
  const cluster = analysis.clusters.find((c) => c.id === r.clusterId)!;
  const own = assign.regions[r.id];
  const effective = effectiveRegionCategory(analysis, assign, r);
  return (
    <div className="card flat small" style={{ padding: 10 }} data-testid="region-panel">
      <div className="row">
        <span className="swatch" style={{ background: cluster.color }} />
        <strong>Region {r.index + 1}</strong>
        <span className="muted">
          {r.pixelCount} px · now:{' '}
          {effective === IGNORE ? 'ignored' : effective === OUTLINE ? 'boundary line' : (categories.find((c) => c.id === effective)?.name ?? 'not assigned')}
        </span>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span>This region only:</span>
        <select value={own ?? ''} onChange={(e) => onAssign(r.id, e.target.value || null)} data-testid="region-assign">
          <option value="">Same as its color</option>
          <option value={MERGE}>Noise or detail: part of what is around it</option>
          <option value={OUTLINE}>Boundary line: split between the areas on each side</option>
          {categories
            .filter((c) => c.kind !== 'ignore')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          <option value={IGNORE}>Ignore</option>
        </select>
      </div>
    </div>
  );
}

function MultiRegionPanel({
  count,
  categories,
  onAssign,
  onClear,
}: {
  count: number;
  categories: SemanticCategory[];
  onAssign: (v: string | null) => void;
  onClear: () => void;
}) {
  return (
    <div className="card flat small" style={{ padding: 10 }} data-testid="multi-region-panel">
      <div className="row">
        <strong className="grow">{count} regions selected</strong>
        <button className="btn small" onClick={onClear}>
          Clear selection
        </button>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <span>All of them:</span>
        <select value="" onChange={(e) => e.target.value && onAssign(e.target.value === '__color' ? null : e.target.value)} data-testid="multi-region-assign">
          <option value="">— choose —</option>
          <option value="__color">Same as their colors</option>
          <option value={MERGE}>Noise or detail: part of what is around them</option>
          <option value={OUTLINE}>Boundary line: split between the areas on each side</option>
          {categories
            .filter((c) => c.kind !== 'ignore')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          <option value={IGNORE}>Ignore</option>
        </select>
      </div>
    </div>
  );
}

function CheckStep({
  analysis,
  ambiguities,
  assign,
  categories,
  onAssignRegion,
  onAck,
  onFocusRegion,
  onBack,
  onNext,
  busy,
  setAssign,
}: {
  analysis: ImportAnalysis;
  ambiguities: Ambiguity[];
  assign: ImportAssignments;
  categories: SemanticCategory[];
  onAssignRegion: (id: string, v: string | null) => void;
  onAck: (k: 'unmatched' | 'blends') => void;
  onFocusRegion: (id: string) => void;
  onBack: () => void;
  onNext: () => void;
  busy: boolean;
  setAssign: (fn: (a: ImportAssignments) => ImportAssignments) => void;
}) {
  const small = ambiguities.filter((a) => a.kind === 'small-region') as Extract<Ambiguity, { kind: 'small-region' }>[];
  const inMarkers = ambiguities.filter((a) => a.kind === 'inside-marker') as Extract<Ambiguity, { kind: 'inside-marker' }>[];
  const rings = ambiguities.filter((a) => a.kind === 'marker-outline') as Extract<Ambiguity, { kind: 'marker-outline' }>[];
  const mergeAll = (list: { regionId: string }[]) =>
    setAssign((a) => ({ ...a, regions: { ...a.regions, ...Object.fromEntries(list.map((s) => [s.regionId, MERGE])) } }));
  const keepAll = (list: { regionId: string; clusterId: string }[]) =>
    setAssign((a) => ({ ...a, regions: { ...a.regions, ...Object.fromEntries(list.map((s) => [s.regionId, a.colors[s.clusterId] ?? IGNORE])) } }));
  return (
    <div className="col" data-testid="import-check">
      <h3>Please confirm {ambiguities.length === 0 ? '— all clear' : `(${ambiguities.length} item${ambiguities.length > 1 ? 's' : ''})`}</h3>
      <Help help="Eden Studio does not guess when it is unsure. Confirm these before converting. Click a spot to highlight it in the image." />
      {ambiguities.length === 0 && <div className="notice ok">Everything is assigned. Continue to the preview.</div>}
      {small.length > 1 && (
        <div className="row">
          <button
            className="btn small"
            data-testid="merge-all-small"
            onClick={() => mergeAll(small)}
          >
            Treat all {small.length} small spots as noise
          </button>
          <button className="btn small" onClick={() => keepAll(small)}>
            Keep them all
          </button>
        </div>
      )}
      {inMarkers.length > 1 && (
        <div className="row">
          <button className="btn small" data-testid="merge-all-inside" onClick={() => mergeAll(inMarkers)}>
            All {inMarkers.length} spots inside markers are part of the marker
          </button>
          <button className="btn small" onClick={() => keepAll(inMarkers)}>
            Keep them all
          </button>
        </div>
      )}
      {rings.length > 1 && (
        <div className="row">
          <button className="btn small" data-testid="merge-all-rings" onClick={() => mergeAll(rings)}>
            All {rings.length} rings are only marker outlines
          </button>
          <button className="btn small" onClick={() => keepAll(rings)}>
            Keep them all
          </button>
        </div>
      )}
      <div className="col" style={{ maxHeight: '50vh', overflowY: 'auto' }}>
        {ambiguities.map((a, i) => {
          if (a.kind === 'small-region' || a.kind === 'inside-marker' || a.kind === 'marker-outline') {
            const r = analysis.regions.find((x) => x.id === a.regionId)!;
            const yes = a.kind === 'small-region' ? 'Noise' : a.kind === 'inside-marker' ? 'Part of the marker' : 'Only an outline';
            return (
              <div key={a.regionId} className="listrow" onClick={() => onFocusRegion(a.regionId)} style={{ alignItems: 'flex-start' }}>
                <span className="swatch" style={{ background: analysis.clusters.find((c) => c.id === a.clusterId)?.color }} />
                <span className="grow small">
                  {a.message}
                  <div className="tiny muted">
                    at pixel {Math.round(r.centroid.x)}, {Math.round(r.centroid.y)}
                  </div>
                </span>
                <button className="btn small" onClick={(e) => (e.stopPropagation(), onAssignRegion(a.regionId, MERGE))} data-testid={`answer-${a.kind}`}>
                  {yes}
                </button>
                <button className="btn small" onClick={(e) => (e.stopPropagation(), onAssignRegion(a.regionId, assign.colors[a.clusterId] ?? IGNORE))}>
                  Keep
                </button>
              </div>
            );
          }
          if (a.kind === 'unassigned-color') {
            return (
              <div key={i} className="notice warn small">
                {a.message} Go back to assign it.
              </div>
            );
          }
          return (
            <div key={i} className="notice info small row">
              <span className="grow">{a.message}</span>
              {a.kind === 'blend-colors' && (
                <span className="row" style={{ gap: 2 }}>
                  {a.colors.slice(0, 8).map((c) => (
                    <span key={c} className="swatch" style={{ background: c }} title={c} />
                  ))}
                </span>
              )}
              <button className="btn small" onClick={() => onAck(a.kind === 'unmatched-pixels' ? 'unmatched' : 'blends')} data-testid={`ack-${a.kind}`}>
                OK, looks right
              </button>
            </div>
          );
        })}
      </div>
      <div className="small muted">
        {categories.length} categories · {analysis.regions.length} regions detected
      </div>
      <div className="row wizard-actions">
        <button className="btn" onClick={onBack}>
          Back
        </button>
        <span className="spacer" />
        <button className="btn primary" disabled={ambiguities.length > 0 || busy} onClick={onNext} data-testid="import-to-preview">
          Next: preview
        </button>
        {ambiguities.length > 0 && (
          <span className="why small muted" data-testid="import-check-left">
            Answer the {ambiguities.length} item{ambiguities.length > 1 ? 's' : ''} above to continue.
          </span>
        )}
      </div>
    </div>
  );
}

function EntitySummary({ conversion, project }: { conversion: ConversionResult; project: EdenProject }) {
  const counts = new Map<string, number>();
  for (const e of conversion.entities) {
    const label = `${defaultRegistry.entityType(e.typeId)?.label ?? e.typeId}${e.team ? ` (${project.teams.find((t) => t.id === e.team)?.name ?? e.team})` : ''}`;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (!counts.size) return null;
  return (
    <ul className="small" style={{ margin: 0, paddingLeft: 18 }} data-testid="import-entity-summary">
      {[...counts.entries()].map(([k, n]) => (
        <li key={k}>
          {n} × {k}
        </li>
      ))}
    </ul>
  );
}

function ResultPreview({
  project,
  map,
  conversion,
  source,
  settings,
  placement,
  categories,
}: {
  project: EdenProject;
  map: GameMap;
  conversion: ConversionResult;
  source: Source;
  settings: ImportSettings;
  placement: { x: number; y: number; width: number; height: number };
  categories: SemanticCategory[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [showImage, setShowImage] = useState(true);
  useEffect(() => {
    const c = ref.current!;
    const w = c.parentElement!.clientWidth || 600;
    const h = Math.round((w * settings.mapHeight) / settings.mapWidth);
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    c.style.height = `${h}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const temp: GameMap = {
      ...map,
      width: settings.mapWidth,
      height: settings.mapHeight,
      shapes: conversion.shapes,
      zones: conversion.zones,
      entities: conversion.entities,
      paths: [],
      symmetry: { ...map.symmetry, mode: 'off', overrides: {} },
      reference: { assetId: 'preview', visible: showImage, opacity: 0.45, ...placement },
    };
    render(ctx, {
      project: { ...project, categories },
      map: temp,
      view: fitView(temp, w, h, 4),
      width: w,
      height: h,
      selection: [],
      ghosts: [],
      reference: source.bitmap,
      showGrid: false,
      showRanges: false,
      mode: 'blueprint',
      handles: false,
    });
  }, [project, map, conversion, source, settings, placement, categories, showImage]);
  return (
    <div className="col">
      <div className="import-preview" style={{ background: '#fff' }}>
        <canvas ref={ref} style={{ width: '100%' }} data-testid="import-result-canvas" />
      </div>
      <label className="row small">
        <input type="checkbox" checked={showImage} onChange={(e) => setShowImage(e.target.checked)} /> Overlay the original image to compare
      </label>
    </div>
  );
}
