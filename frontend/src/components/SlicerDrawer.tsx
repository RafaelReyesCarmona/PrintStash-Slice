"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { GcodeViewer } from "./GcodeViewer";

import { uiText } from "@/lib/locale";
import { formatNumber } from "@/lib/format";
import { useUiLocale } from "@/lib/i18n";
import { discardStagedGcode, readSliceError, usePendingStagedGcode } from "@/lib/slicer-staging";

import { toast } from "@/lib/toast";
import { createPortal } from "react-dom";

interface SlicerDrawerProps {
  fileId: number;
  modelId?: string;
  onSliceComplete?: () => void;
  onAttached?: () => void;
}

interface ProfileItem {
  id: string;
  name: string;
  brand: string;
  is_custom?: boolean;
  compatible_printers?: string[];
  associated_filament_id?: string;
  associated_filament_name?: string;
}

interface InstalledPrinterPreset {
  id: string;
  name: string;
  brand: string;
  printerProfile: string;
  printerName?: string;
  filamentProfile: string;
  filamentName?: string;
  processProfile: string;
  processName?: string;
  overrides: Record<string, string>;
  postProcessScript?: string;
  postProcessArgs?: string;
}

const DEFAULT_OVERRIDES: Record<string, string> = {
  layer_height: "0.20",
  initial_layer_print_height: "0.20",
  wall_loops: "3",
  top_shell_layers: "4",
  bottom_shell_layers: "3",
  seam_position: "aligned",
  sparse_infill_density: "15%",
  sparse_infill_pattern: "gyroid",
  initial_layer_speed: "30",
  outer_wall_speed: "120",
  inner_wall_speed: "200",
  sparse_infill_speed: "250",
  travel_speed: "400",
  nozzle_temperature: "215",
  hot_plate_temp: "60",
  filament_flow_ratio: "0.98",
  enable_support: "0",
  support_type: "normal(auto)",
  support_threshold_angle: "30",
  support_on_build_plate_only: "0",
  support_top_z_distance: "0.215",
  support_interface_pattern: "auto",
  brim_type: "no_brim",
  brim_width: "5",

  // Calidad y Paredes
  alternate_extra_wall: "0",

  // Fuerza / Relleno (Infill)
  infill_combination: "0",
  infill_multilines: "2",
  top_surface_pattern: "monotonic",
  bottom_surface_pattern: "monotonic",
  internal_solid_infill_pattern: "monotonicline",
  solid_infill_rotate_template: "45,30,60,75,105",
  infill_wall_overlap: "28%",
  top_bottom_infill_wall_overlap: "28%",
};

const FILAMENT_KEYS = new Set([
  "nozzle_temperature",
  "hot_plate_temp",
  "filament_flow_ratio",
]);

const PROCESS_KEYS = new Set([
  "layer_height",
  "initial_layer_print_height",
  "wall_loops",
  "top_shell_layers",
  "bottom_shell_layers",
  "seam_position",
  "sparse_infill_density",
  "sparse_infill_pattern",
  "initial_layer_speed",
  "outer_wall_speed",
  "inner_wall_speed",
  "sparse_infill_speed",
  "travel_speed",
  "enable_support",
  "support_type",
  "support_threshold_angle",
  "support_on_build_plate_only",
  "support_top_z_distance",
  "support_interface_pattern",
  "brim_type",
  "brim_width",

  // Calidad y Paredes
  "alternate_extra_wall",

  // Fuerza / Relleno (Infill)
  "infill_combination",
  "infill_multilines",
  "top_surface_pattern",
  "bottom_surface_pattern",
  "internal_solid_infill_pattern",
  "solid_infill_rotate_template",
  "infill_wall_overlap",
  "top_bottom_infill_wall_overlap",
]);

const STORAGE_KEY = "printstash.orca.installed_printers.v1";
const PROCESS_FILAMENT_LINKS_KEY = "printstash.orca.process_filament_links.v1";

type StepWeaveConfig = {
  enabled: boolean;               // Activar StepWeave
  startLayer: number;             // Capa de inicio
  extrusionMultiplier: number;    // Multiplicador de extrusión
  nozzleDiameter: number;         // Diámetro de boquilla (mm)
  weaveBottomSurfaces: boolean;   // Entrelazar superficies inferiores
  weaveTopLayer: boolean;         // Entrelazar última capa superior
  detectBridgesSkip: boolean;     // Detectar puentes y omitir BrickLayers en esas capas
  protectBridges: boolean;        // Proteger puentes
  ignoredLayers: string;          // Capas (Ej: 10, 15, 21)
  ignoredRanges: string;          // Rangos (Ej: 1,10,40,43)
};

const DEFAULT_STEPWEAVE_CONFIG: StepWeaveConfig = {
  enabled: true,
  startLayer: 3,
  extrusionMultiplier: 1.05,
  nozzleDiameter: 0.4,
  weaveBottomSurfaces: true,
  weaveTopLayer: false,
  detectBridgesSkip: false,
  protectBridges: true,
  ignoredLayers: "",
  ignoredRanges: "",
};


function getProcessFilamentLinks(): Record<string, { filamentId: string; filamentName: string }> {
  try {
    const raw = localStorage.getItem(PROCESS_FILAMENT_LINKS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveProcessFilamentLink(processId: string, filamentId: string, filamentName: string) {
  try {
    const current = getProcessFilamentLinks();
    current[processId] = { filamentId, filamentName };
    localStorage.setItem(PROCESS_FILAMENT_LINKS_KEY, JSON.stringify(current));
  } catch {
    // Ignorar errores de cuota
  }
}

function getNextModifiedName(baseName: string, existingNames: string[]): string {
  const clean = baseName.replace(/^★\s*/, "").trim();
  const match = clean.match(/^(.*?\s-\sMod\.)(?:\s*(\d+))?$/i);
  const prefix = match ? match[1] : `${clean} - Mod.`;
  let nextNum = match ? (match[2] ? parseInt(match[2], 10) + 1 : 2) : 1;

  let candidate = nextNum === 1 ? prefix : `${prefix} ${nextNum}`;
  while (existingNames.some((n) => n.replace(/^★\s*/, "").trim().toLowerCase() === candidate.toLowerCase())) {
    nextNum += 1;
    candidate = `${prefix} ${nextNum}`;
  }
  return candidate;
}

interface PatternOption {
  value: string;
  label: string;
}

const SPARSE_INFILL_PATTERNS: PatternOption[] = [
  { value: "concentric", label: "Concéntrico (Concentric)" },
  { value: "grid", label: "Cuadrícula (Grid)" },
  { value: "line", label: "Línea (Line)" },
  { value: "cubic", label: "Cúbico (Cubic)" },
  { value: "triangles", label: "Triángulos (Triangles)" },
  { value: "tri-hexagon", label: "Tri-hexágono (Tri-hexagon)" },
  { value: "gyroid", label: "Giroide (Gyroid)" },
  { value: "honeycomb", label: "Panal de abeja (Honeycomb)" },
  { value: "3dhoneycomb", label: "Panal de abeja 3D (3D Honeycomb)" },
  { value: "adaptivecubic", label: "Cúbico adaptativo (Adaptive Cubic)" },
  { value: "supportcubic", label: "Cúbico de soporte (Support Cubic)" },
  { value: "rectilinear", label: "Rectilíneo (Rectilinear)" },
  { value: "alignedrectilinear", label: "Rectilíneo alineado (Aligned Rectilinear)" },
  { value: "monotonic", label: "Monotónico (Monotonic)" },
  { value: "monotonicline", label: "Línea monotónica (Monotonic line)" },
  { value: "hilbertcurve", label: "Curva de Hilbert (Hilbert Curve)" },
  { value: "archimedeanchords", label: "Cuerdas de Arquímedes (Archimedean Chords)" },
  { value: "octagramspiral", label: "Espiral octagrama (Octagram Spiral)" },
  { value: "lightning", label: "Rayo (Lightning)" },
  { value: "crosshatch", label: "Tramado cruzado (Cross Hatch)" },
  { value: "zig-zag", label: "Zig-zag (Zig-zag)" },
];

const SURFACE_INFILL_PATTERNS: PatternOption[] = [
  { value: "monotonic", label: "Monotónico (Monotonic)" },
  { value: "monotonicline", label: "Línea monotónica (Monotonic line)" },
  { value: "rectilinear", label: "Rectilíneo (Rectilinear)" },
  { value: "alignedrectilinear", label: "Rectilíneo alineado (Aligned rectilinear)" },
  { value: "concentric", label: "Concéntrico (Concentric)" },
  { value: "hilbertcurve", label: "Curva de Hilbert (Hilbert curve)" },
  { value: "archimedeanchords", label: "Cuerdas de Arquímedes (Archimedean chords)" },
  { value: "octagramspiral", label: "Espiral octagrama (Octagram spiral)" },
];

const SOLID_INFILL_PATTERNS: PatternOption[] = [
  { value: "monotonicline", label: "Línea monotónica (Monotonic line)" },
  { value: "monotonic", label: "Monotónico (Monotonic)" },
  { value: "rectilinear", label: "Rectilíneo (Rectilinear)" },
  { value: "alignedrectilinear", label: "Rectilíneo alineado (Aligned rectilinear)" },
  { value: "concentric", label: "Concéntrico (Concentric)" },
  { value: "hilbertcurve", label: "Curva de Hilbert (Hilbert curve)" },
  { value: "archimedeanchords", label: "Cuerdas de Arquímedes (Archimedean chords)" },
  { value: "octagramspiral", label: "Espiral octagrama (Octagram spiral)" },
  { value: "zig-zag", label: "Zig-zag (Zig-zag)" },
];

const SUPPORT_INTERFACE_PATTERNS: PatternOption[] = [
  { value: "auto", label: "Automático (Auto)" },
  { value: "rectilinear", label: "Rectilíneo (Rectilinear)" },
  { value: "rectilinear_interlaced", label: "Rectilíneo entrelazado (Interlaced)" },
  { value: "grid", label: "Cuadrícula (Grid)" },
  { value: "concentric", label: "Concéntrico (Concentric)" },
];


const PatternIcon: React.FC<{ pattern: string }> = ({ pattern }) => {
  const renderShape = () => {
    switch (pattern) {
      case "concentric":
        return (
          <>
            <rect x="3" y="3" width="18" height="18" rx="1" />
            <rect x="6.5" y="6.5" width="11" height="11" rx="0.5" />
            <rect x="10" y="10" width="4" height="4" />
          </>
        );
      case "grid":
        return (
          <>
            <path d="M3 8h18M3 16h18M8 3v18M16 3v18" />
          </>
        );
      case "line":
        return (
          <>
            <path d="M3 10L10 3M3 17L17 3M6 21L21 6M13 21L21 13" />
          </>
        );
      case "cubic":
      case "adaptivecubic":
      case "supportcubic":
        return (
          <>
            <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
            <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
            {pattern === "adaptivecubic" && <path d="M12 7.5l4 2.2v4.5" strokeDasharray="1.5 1.5" />}
          </>
        );
      case "triangles":
        return (
          <>
            <path d="M3 19L12 4l9 15H3z" />
            <path d="M7.5 11.5h9L12 19l-4.5-7.5z" />
          </>
        );
      case "tri-hexagon":
        return (
          <>
            <polygon points="12,4 18,7.5 18,16.5 12,20 6,16.5 6,7.5" />
            <path d="M3 7.5h18M3 16.5h18M6 4l12 16M18 4L6 20" />
          </>
        );
      case "gyroid":
        return (
          <>
            <path d="M3 7c3-3 6 3 9 0s6 3 9 0" />
            <path d="M3 12c3-3 6 3 9 0s6 3 9 0" />
            <path d="M3 17c3-3 6 3 9 0s6 3 9 0" />
          </>
        );
      case "honeycomb":
      case "3dhoneycomb":
        return (
          <>
            <polygon points="8,4 13,4 15.5,8.5 13,13 8,13 5.5,8.5" />
            <polygon points="13,13 18,13 20.5,17.5 18,21 13,21 10.5,17.5" />
            {pattern === "3dhoneycomb" && <path d="M8 4v9M13 4v9" strokeDasharray="1.5 1.5" />}
          </>
        );
      case "rectilinear":
      case "alignedrectilinear":
        return (
          <>
            <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />
            {pattern === "rectilinear" && <path d="M6 4v16M14 4v16" opacity="0.45" />}
          </>
        );
      case "monotonic":
        return (
          <>
            <path d="M4 6h16v4H4v4h16v4H4" />
          </>
        );
      case "monotonicline":
        return (
          <>
            <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />
            <path d="M18 4.5l2 1.5-2 1.5M18 12.5l2 1.5-2 1.5" />
          </>
        );
      case "hilbertcurve":
        return (
          <>
            <path d="M4 4h6v6H4v4h6v6H4M14 4h6v6h-6v4h6v6h-6M10 10h4" />
          </>
        );
      case "archimedeanchords":
        return (
          <>
            <path d="M12 12c0-1.5 1.5-2.5 3-2.5 2.5 0 4 2 4 4.5 0 3.5-3 6-6.5 6-4.5 0-8-3.5-8-8s3.5-8 8-8c5.5 0 9.5 4 9.5 9.5" />
          </>
        );
      case "octagramspiral":
        return (
          <>
            <polygon points="12,3 14.5,9.5 21,12 14.5,14.5 12,21 9.5,14.5 3,12 9.5,9.5" />
            <circle cx="12" cy="12" r="2" />
          </>
        );
      case "lightning":
        return (
          <>
            <path d="M13 3L6 13h5l-1 8 8-11h-5l0-7z" />
          </>
        );
      case "crosshatch":
        return (
          <>
            <path d="M4 8l4-4M4 14L14 4M4 20L20 4M10 20L20 10M16 20l4-4" />
            <path d="M4 16l4 4M4 10l10 10M4 4l16 16M10 4l10 10M16 4l4 4" opacity="0.5" />
          </>
        );
      case "zig-zag":
        return (
          <>
            <path d="M3 8l4.5-4 4.5 4 4.5-4 4.5 4M3 16l4.5-4 4.5 4 4.5-4 4.5 4" />
          </>
        );
      case "auto":
        return (
          <>
            <rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="2 2" />
            <path d="M9 16l3-8 3 8M10 13.5h4" />
          </>
        );
      case "rectilinear_interlaced":
        return (
          <>
            <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />
            <path d="M7 4v16M12 4v16M17 4v16" />
          </>
        );
      default:
        return <rect x="4" y="4" width="16" height="16" rx="2" />;
    }
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400"
    >
      {renderShape()}
    </svg>
  );
};

const PatternSelect: React.FC<{
  value: string;
  options: PatternOption[];
  onChange: (val: string) => void;
}> = ({ value, options, onChange }) => {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = React.useCallback(() => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const margin = 8;
    const desiredMaxHeight = 260;

    const spaceBelow = viewportHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;

    if (spaceBelow >= desiredMaxHeight || spaceBelow >= spaceAbove) {
      // Abrir hacia abajo (o pegado al borde inferior si hay más sitio abajo que arriba)
      const maxH = Math.max(120, Math.min(desiredMaxHeight, spaceBelow));
      setMenuStyle({
        position: "fixed",
        top: rect.bottom + 4,
        left: rect.left,
        width: rect.width,
        maxHeight: maxH,
      });
    } else {
      // Abrir hacia arriba cuando está cerca del borde inferior
      const maxH = Math.max(120, Math.min(desiredMaxHeight, spaceAbove));
      setMenuStyle({
        position: "fixed",
        bottom: viewportHeight - rect.top + 4,
        left: rect.left,
        width: rect.width,
        maxHeight: maxH,
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current &&
        !buttonRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleScrollOrResize = () => updatePosition();

    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("resize", handleScrollOrResize);
    window.addEventListener("scroll", handleScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("scroll", handleScrollOrResize, true);
    };
  }, [open, updatePosition]);

  const selected = options.find((o) => o.value === value) || {
    value,
    label: value,
  };

  return (
    <div className="relative mt-1">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 border rounded p-1.5 bg-background text-left text-xs hover:border-emerald-500/60 transition-colors"
      >
        <span className="flex items-center gap-2 truncate">
          <PatternIcon pattern={selected.value} />
          <span className="truncate">{selected.label}</span>
        </span>
        <span className="text-[10px] text-muted-foreground shrink-0">▼</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="overflow-y-auto rounded-md border border-border bg-background shadow-2xl z-[100] py-1"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-muted transition-colors ${
                    isSelected
                      ? "bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300"
                      : ""
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <PatternIcon pattern={opt.value} />
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <span className="text-emerald-600 font-bold shrink-0">✓</span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};

const ToggleSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}> = ({ checked, disabled = false, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 focus:outline-none ${
      disabled
        ? "opacity-40 cursor-not-allowed bg-muted border-border"
        : checked
        ? "bg-emerald-600 border-emerald-600 cursor-pointer"
        : "bg-slate-300 dark:bg-slate-700 border-slate-400/50 dark:border-slate-600 cursor-pointer"
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
        checked ? "translate-x-4" : "translate-x-0.5"
      }`}
    />
  </button>
);


export const SlicerDrawer: React.FC<SlicerDrawerProps> = ({
  fileId,
  modelId = "model",
  onSliceComplete,
  onAttached,
}) => {
  const [brands, setBrands] = useState<string[]>([]);
  const [printers, setPrinters] = useState<ProfileItem[]>([]);
  const [filaments, setFilaments] = useState<ProfileItem[]>([]);
  const [processes, setProcesses] = useState<ProfileItem[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);

  // Añade los estados para scripts
  const [availableScripts, setAvailableScripts] = useState<{ name: string; description: string }[]>([]);
  const [selectedScript, setSelectedScript] = useState<string>("");
  const [scriptArgs, setScriptArgs] = useState<string>("");
  const skipNextInspectRef = useRef(false);

  // Configuración StepWeave + BrickLayers
  const [detectedScripts, setDetectedScripts] = useState<string[]>([]);
  const [stepWeaveConfig, setStepWeaveConfig] = useState<StepWeaveConfig>(
    DEFAULT_STEPWEAVE_CONFIG
  );

  const hasScripts = detectedScripts.length > 0;
  const stepWeaveScriptName = useMemo(
    () =>
      detectedScripts.find((s) =>
        /run_stepweave[-_]bricklayers\.py$/i.test(s.trim())
      ) || "",
    [detectedScripts]
  );
  const hasStepWeaveScript = Boolean(stepWeaveScriptName);

  // Impresoras instaladas por el usuario
  const [savedPresets, setSavedPresets] = useState<InstalledPrinterPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const [newPresetName, setNewPresetName] = useState<string>("");

  // Selección jerárquica: Fabricante -> Máquina -> Filamento / Proceso
  const [selectedBrand, setSelectedBrand] = useState<string>("");
  const [printer, setPrinter] = useState<string>("");
  const [filament, setFilament] = useState<string>("");
  const [process, setProcess] = useState<string>("");

  // Valores iniciales del perfil seleccionado vs valores editados por el usuario
  const [initialOverrides, setInitialOverrides] = useState<Record<string, string>>(DEFAULT_OVERRIDES);
  const [overrides, setOverrides] = useState<Record<string, string>>(DEFAULT_OVERRIDES);

  // Estado para guardar nuevo proceso modificado
  const [newProcessName, setNewProcessName] = useState<string>("");
  const [savingProcess, setSavingProcess] = useState(false);

  const [filamentPrompt, setFilamentPrompt] = useState<{
    processName: string;
    filamentId: string;
    filamentName: string;
  } | null>(null);

  // Modal para añadir nuevo filamento
  const [showFilamentModal, setShowFilamentModal] = useState(false);
  const [newFilName, setNewFilName] = useState("");
  const [newFilBase, setNewFilBase] = useState("");
  const [newFilNozzleTemp, setNewFilNozzleTemp] = useState("215");
  const [newFilBedTemp, setNewFilBedTemp] = useState("60");
  const [newFilFlow, setNewFilFlow] = useState("0.98");
  const [savingFilament, setSavingFilament] = useState(false);

  const tabs = [
    { id: "quality", label: uiText("Quality"), disabled: false },
    { id: "infill", label: uiText("Infill"), disabled: false },
    { id: "speed", label: uiText("Speeds"), disabled: false },
    { id: "temp", label: uiText("Temp."), disabled: false },
    { id: "support", label: uiText("Supports/Brim"), disabled: false },
    {
      id: "post",
      label: hasStepWeaveScript ? "StepWeave" : uiText("Post-scripts"),
      disabled: !hasScripts,
    },
  ] as const;

  const [activeTab, setActiveTab] = useState<"quality" | "infill" | "speed" | "temp" | "support" | "post">("quality");
  const [slicing, setSlicing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [resultGcode, setResultGcode] = useState<string | null>(null);
  // G-code ya guardado en la ficha del modelo (la copia temporal ya no existe).
  const [attachedGcode, setAttachedGcode] = useState<string | null>(null);
  const slicingRef = useRef(false);
  const pendingStagedRef = usePendingStagedGcode(resultGcode, attachedGcode);

  // Split-button tipo OrcaSlicer (Descargar / Adjuntar a PrintStash)
  const [postSliceAction, setPostSliceAction] = useState<"attach" | "download">("attach");
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [attaching, setAttaching] = useState(false);

  // Detectar si algún parámetro cambió respecto al perfil cargado
  const [isAddingNewPrinter, setIsAddingNewPrinter] = useState(false);

  const isProcessDirty = useMemo(
    () => Array.from(PROCESS_KEYS).some((k) => overrides[k] !== initialOverrides[k]),
    [overrides, initialOverrides]
  );

  const isFilamentDirty = useMemo(
    () => Array.from(FILAMENT_KEYS).some((k) => overrides[k] !== initialOverrides[k]),
    [overrides, initialOverrides]
  );

  const isAnyProfileDirty = isProcessDirty || isFilamentDirty;

  const currentProcessObj = useMemo(
    () => processes.find((pr) => pr.id === process),
    [processes, process]
  );

  const currentFilamentObj = useMemo(
    () => filaments.find((f) => f.id === filament),
    [filaments, filament]
  );

  useEffect(() => {
    if (isAnyProfileDirty && currentProcessObj) {
      const suggested = getNextModifiedName(
        currentProcessObj.name,
        processes.map((p) => p.name)
      );
      setNewProcessName(suggested);
    }
  }, [isAnyProfileDirty, currentProcessObj, processes]);

  const enrichProcessesWithLinks = (list: ProfileItem[]): ProfileItem[] => {
    const links = getProcessFilamentLinks();
    return list.map((item) => {
      const link = links[item.id];
      if (link) {
        return {
          ...item,
          associated_filament_id: item.associated_filament_id || link.filamentId,
          associated_filament_name: item.associated_filament_name || link.filamentName,
        };
      }
      return item;
    });
  };

  const applyPreset = (preset: InstalledPrinterPreset) => {
    skipNextInspectRef.current = true;
    const inferredBrand =
      preset.brand ||
      (preset.printerProfile.split("/").length >= 4
        ? preset.printerProfile.split("/")[2]
        : "Genérico");

    const technicalPrinterName =
      preset.printerProfile.split("/").pop()?.replace(/\.json$/i, "") ||
      preset.printerName ||
      preset.name;

    setIsAddingNewPrinter(false);
    setLoadingProfiles(false);
    setSelectedPresetId(preset.id);
    setSelectedBrand(inferredBrand);
    setSelectedScript(preset.postProcessScript || "");
    setScriptArgs(preset.postProcessArgs || "");
    setFilamentPrompt(null);

    setBrands((prev) => (prev.includes(inferredBrand) ? prev : [inferredBrand, ...prev]));
    setPrinter(preset.printerProfile);
    setFilament(preset.filamentProfile);
    setProcess(preset.processProfile);

    // Poblar opciones mínimas al instante
    setPrinters([{ id: preset.printerProfile, name: technicalPrinterName, brand: inferredBrand }]);
    setFilaments([
      {
        id: preset.filamentProfile,
        name: preset.filamentName || preset.filamentProfile.split("/").pop() || "Filamento",
        brand: inferredBrand,
      },
    ]);
    setProcesses(
      enrichProcessesWithLinks([
        {
          id: preset.processProfile,
          name: preset.processName || preset.processProfile.split("/").pop() || "Proceso",
          brand: inferredBrand,
        },
      ])
    );

    const mergedOv = { ...DEFAULT_OVERRIDES, ...preset.overrides };
    setOverrides(mergedOv);
    setInitialOverrides(mergedOv);

    // Cargar en segundo plano todas las impresoras, filamentos y procesos compatibles
    void (async () => {
      try {
        const res = await fetch(
          `/api/v1/slicer/profiles?brand=${encodeURIComponent(inferredBrand)}&printer_name=${encodeURIComponent(technicalPrinterName)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.printers) && data.printers.length > 0) setPrinters(data.printers);
        if (Array.isArray(data.filaments) && data.filaments.length > 0) {
          setFilaments((prev) => {
            const exists = data.filaments.some((f: ProfileItem) => f.id === preset.filamentProfile);
            return exists ? data.filaments : [...prev, ...data.filaments];
          });
        }
        if (Array.isArray(data.processes) && data.processes.length > 0) {
          const enriched = enrichProcessesWithLinks(data.processes);
          setProcesses((prev) => {
            const exists = enriched.some((pr: ProfileItem) => pr.id === preset.processProfile);
            return exists ? enriched : [...prev, ...enriched];
          });
        }
      } catch {
        // Mantener los valores mínimos si falla la red
      }
    })();
  };


  // Carga los scripts de post-proceso de la carpeta /opt/orca/post_scripts
  useEffect(() => {
    fetch("/api/v1/slicer/scripts")
      .then((r) => (r.ok ? r.json() : { scripts: [] }))
      .then((d) => {
        const rawList: Array<{ name: string; description?: string } | string> =
          d.scripts || [];
        const normalized = rawList.map((item) =>
          typeof item === "string"
            ? { name: item, description: "" }
            : { name: item.name, description: item.description || "" }
        );
        setAvailableScripts(normalized);
        const names = normalized.map((item) => item.name).filter(Boolean);
        setDetectedScripts(names);
        if (names.length > 0 && !selectedScript) {
          setSelectedScript(names[0]);
        }
      })
      .catch(() => {});
  }, []);


  // 1. Cargar presets guardados en localStorage al abrir (respuesta instantánea)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: InstalledPrinterPreset[] = JSON.parse(raw);
        setSavedPresets(parsed);
        if (parsed.length > 0) {
          applyPreset(parsed[0]);
          return;
        }
      }
    } catch (e) {
      console.error("Error leyendo presets guardados", e);
    }
    // Si no hay impresoras instaladas, activar modo añadir nueva y cargar catálogo
    setIsAddingNewPrinter(true);
  }, []);

  // 2. Cargar fabricantes solo cuando se está añadiendo o editando una impresora nueva
  useEffect(() => {
    if (!isAddingNewPrinter) return;
    async function fetchBrands() {
      setLoadingProfiles(true);
      try {
        const res = await fetch("/api/v1/slicer/brands");
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        const list: string[] = data.brands || [];
        setBrands(list);
        if (!selectedBrand && list.length > 0) {
          setSelectedBrand(list.includes("Bambu Lab") ? "Bambu Lab" : list[0]);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setErrorMsg(`No se pudieron cargar los fabricantes: ${message}`);
      } finally {
        setLoadingProfiles(false);
      }
    }
    void fetchBrands();
  }, [isAddingNewPrinter]);

  // 3. Cargar máquinas al cambiar de fabricante en modo nueva impresora
  useEffect(() => {
    if (!isAddingNewPrinter || !selectedBrand) return;
    async function fetchBrandPrinters() {
      setLoadingProfiles(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/v1/slicer/profiles?brand=${encodeURIComponent(selectedBrand)}`);
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        const pList: ProfileItem[] = data.printers || [];
        setPrinters(pList);
        setFilaments(data.filaments || []);
        setProcesses(enrichProcessesWithLinks(data.processes || []));

        if (pList.length > 0 && !pList.some((p) => p.id === printer)) {
          setPrinter(pList[0].id);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setErrorMsg(`Error cargando perfiles de ${selectedBrand}: ${message}`);
      } finally {
        setLoadingProfiles(false);
      }
    }
    void fetchBrandPrinters();
  }, [selectedBrand, isAddingNewPrinter]);

  // 4. Cargar todos los filamentos y procesos compatibles siempre que exista marca e impresora
  useEffect(() => {
    if (!selectedBrand || !printer) return;
    const printerObj = printers.find((p) => p.id === printer);
    const printerName =
      printer.split("/").pop()?.replace(/\.json$/i, "") || printerObj?.name || "";
    if (!printerName) return;

    let cancelled = false;
    async function fetchCompatibleProfiles() {
      if (isAddingNewPrinter) {
        setLoadingProfiles(true);
      }
      try {
        const url = `/api/v1/slicer/profiles?brand=${encodeURIComponent(selectedBrand)}&printer_name=${encodeURIComponent(printerName)}`;
        const res = await fetch(url);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const fList: ProfileItem[] = data.filaments || [];
        const prList: ProfileItem[] = enrichProcessesWithLinks(data.processes || []);

        setFilaments((prev) => {
          if (fList.length === 0) return prev;
          const active = prev.find((f) => f.id === filament);
          if (active && !fList.some((f) => f.id === active.id)) {
            return [active, ...fList];
          }
          return fList;
        });

        setProcesses((prev) => {
          if (prList.length === 0) return prev;
          const active = prev.find((pr) => pr.id === process);
          if (active && !prList.some((pr) => pr.id === active.id)) {
            return [active, ...prList];
          }
          return prList;
        });

        if (fList.length > 0 && !filament) {
          setFilament(fList[0].id);
        }
        if (prList.length > 0 && !process) {
          setProcess(prList[0].id);
        }
      } catch (e) {
        console.error("Error filtrando compatibles", e);
      } finally {
        if (!cancelled) setLoadingProfiles(false);
      }
    }
    void fetchCompatibleProfiles();
    return () => {
      cancelled = true;
    };
  }, [selectedBrand, printer, isAddingNewPrinter]);

  // 5. Auto-rellenar los valores reales del perfil SIEMPRE que cambie impresora, filamento o proceso
  useEffect(() => {
    if (!printer || !filament || !process) return;

    if (skipNextInspectRef.current) {
      skipNextInspectRef.current = false;
      return;
    }

    let cancelled = false;
    async function inspectSelectedProfiles() {
      try {
        const res = await fetch("/api/v1/slicer/profiles/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            printer_profile: printer,
            filament_profile: filament,
            process_profile: process,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const vals = data.values || {};
        const merged: Record<string, string> = { ...DEFAULT_OVERRIDES };
        for (const [k, v] of Object.entries(vals)) {
          if (v !== undefined && v !== null) {
            merged[k] = Array.isArray(v) ? String(v[0]) : String(v);
          }
        }
        setInitialOverrides(merged);
        setOverrides(merged);
      } catch (e) {
        console.error("Error inspeccionando parámetros del perfil", e);
      }
    }
    void inspectSelectedProfiles();
    return () => {
      cancelled = true;
    };
  }, [printer, filament, process]);

  const handleProcessSelection = (nextProcessId: string) => {
    setProcess(nextProcessId);
    const selectedProc = processes.find((p) => p.id === nextProcessId);
    const links = getProcessFilamentLinks();
    const linked =
      links[nextProcessId] ||
      (selectedProc?.associated_filament_id
        ? {
            filamentId: selectedProc.associated_filament_id,
            filamentName: selectedProc.associated_filament_name || "Filamento asociado",
          }
        : undefined);

    if (linked && linked.filamentId && linked.filamentId !== filament) {
      const existsInList = filaments.find((f) => f.id === linked.filamentId);
      setFilamentPrompt({
        processName: selectedProc?.name || "Proceso personalizado",
        filamentId: linked.filamentId,
        filamentName: existsInList?.name || linked.filamentName,
      });
    } else {
      setFilamentPrompt(null);
    }
  };

  const handleSavePreset = () => {
    const printerObj = printers.find((p) => p.id === printer);
    const filamentObj = filaments.find((f) => f.id === filament);
    const processObj = processes.find((pr) => pr.id === process);

    const name = newPresetName.trim() || printerObj?.name || "Mi Impresora";
    const presetId = selectedPresetId || crypto.randomUUID();

    const newPreset: InstalledPrinterPreset = {
      id: presetId,
      name,
      brand: selectedBrand,
      printerProfile: printer,
      printerName: printerObj?.name || name,
      filamentProfile: filament,
      filamentName: filamentObj?.name,
      processProfile: process,
      processName: processObj?.name,
      overrides,
      postProcessScript: selectedScript,
      postProcessArgs: scriptArgs,
    };

    const updated = selectedPresetId
      ? savedPresets.map((p) => (p.id === selectedPresetId ? newPreset : p))
      : [...savedPresets, newPreset];

    setSavedPresets(updated);
    setSelectedPresetId(presetId);
    setNewPresetName("");
    setIsAddingNewPrinter(false);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    setSuccessMsg(`Impresora "${name}" guardada.`);
  };

  const handleDeletePreset = (id: string) => {
    const updated = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(updated);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    if (selectedPresetId === id) {
      setSelectedPresetId("");
      if (updated.length === 0) setIsAddingNewPrinter(true);
    }
  };

  const handleDeleteCustomProfile = async (category: "filament" | "process") => {
    const targetObj = category === "filament" ? currentFilamentObj : currentProcessObj;
    if (!targetObj || !targetObj.is_custom) return;

    const label = category === "filament" ? "filamento" : "proceso";
    if (!window.confirm(`¿Eliminar el ${label} personalizado "${targetObj.name}"?`)) {
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/v1/slicer/profiles?category=${encodeURIComponent(category)}&profile_id=${encodeURIComponent(targetObj.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error(await res.text());

      if (category === "filament") {
        const remaining = filaments.filter((f) => f.id !== targetObj.id);
        setFilaments(remaining);
        setFilament(remaining[0]?.id || "");
        setFilamentPrompt(null);
        setSuccessMsg(`Filamento personalizado "${targetObj.name}" eliminado.`);
      } else {
        const remaining = processes.filter((p) => p.id !== targetObj.id);
        setProcesses(remaining);
        setProcess(remaining[0]?.id || "");
        setFilamentPrompt(null);
        setSuccessMsg(`Proceso personalizado "${targetObj.name}" eliminado.`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : `Error eliminando ${label}`);
    }
  };

  const handlePersistModifiedProfile = async (mode: "create" | "update") => {
    const targetName =
      mode === "update" && currentProcessObj?.is_custom
        ? currentProcessObj.name
        : newProcessName.trim();

    if (!targetName) {
      setErrorMsg("Escribe un nombre para el perfil de Proceso / Calidad.");
      return;
    }

    setSavingProcess(true);
    setErrorMsg(null);
    try {
      let activeFilamentId = filament;
      let activeFilamentName = currentFilamentObj?.name || "Filamento";

      if (isFilamentDirty) {
        const shouldUpdateExistingFilament = Boolean(currentFilamentObj?.is_custom);
        const targetFilName = shouldUpdateExistingFilament
          ? currentFilamentObj!.name
          : getNextModifiedName(
              `${currentFilamentObj?.name || "Filamento"} (${targetName})`,
              filaments.map((f) => f.name)
            );

        const filRes = await fetch("/api/v1/slicer/profiles/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: "filament",
            mode: shouldUpdateExistingFilament ? "update" : "create",
            profile_id: shouldUpdateExistingFilament ? filament : undefined,
            name: targetFilName,
            base_profile: filament,
            overrides: {
              nozzle_temperature: [overrides.nozzle_temperature],
              nozzle_temperature_initial_layer: [overrides.nozzle_temperature],
              hot_plate_temp: [overrides.hot_plate_temp],
              hot_plate_temp_initial_layer: [overrides.hot_plate_temp],
              filament_flow_ratio: [overrides.filament_flow_ratio],
            },
          }),
        });
        if (!filRes.ok) throw new Error(await filRes.text());
        const savedFil = await filRes.json();

        activeFilamentId = savedFil.id || filament;
        activeFilamentName = savedFil.name || targetFilName;

        if (shouldUpdateExistingFilament) {
          setFilaments((prev) =>
            prev.map((f) =>
              f.id === filament
                ? { ...f, id: activeFilamentId, name: activeFilamentName, is_custom: true }
                : f
            )
          );
        } else {
          setFilaments((prev) => [
            { id: activeFilamentId, name: activeFilamentName, brand: "Custom", is_custom: true },
            ...prev,
          ]);
        }
        setFilament(activeFilamentId);
      }

      const procRes = await fetch("/api/v1/slicer/profiles/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "process",
          mode,
          profile_id: mode === "update" ? process : undefined,
          name: targetName,
          base_profile: process,
          associated_filament_id: activeFilamentId,
          associated_filament_name: activeFilamentName,
          overrides,
        }),
      });
      if (!procRes.ok) throw new Error(await procRes.text());
      const savedProc = await procRes.json();

      saveProcessFilamentLink(savedProc.id || process, activeFilamentId, activeFilamentName);

      if (mode === "update") {
        setProcesses((prev) =>
          prev.map((p) =>
            p.id === process
              ? {
                  ...p,
                  id: savedProc.id || p.id,
                  name: savedProc.name || targetName,
                  is_custom: true,
                  associated_filament_id: activeFilamentId,
                  associated_filament_name: activeFilamentName,
                }
              : p
          )
        );
        if (savedProc.id && savedProc.id !== process) {
          setProcess(savedProc.id);
        }
        setSuccessMsg(
          isFilamentDirty
            ? currentFilamentObj?.is_custom
              ? `Proceso "${targetName}" y filamento "${activeFilamentName}" actualizados.`
              : `Proceso "${targetName}" actualizado y vinculado al nuevo filamento "${activeFilamentName}".`
            : `Proceso personalizado "${targetName}" actualizado.`
        );
      } else {
        setProcesses((prev) => [
          {
            id: savedProc.id,
            name: savedProc.name,
            brand: "Custom",
            is_custom: true,
            associated_filament_id: activeFilamentId,
            associated_filament_name: activeFilamentName,
          },
          ...prev,
        ]);
        setProcess(savedProc.id);
        setSuccessMsg(
          isFilamentDirty
            ? currentFilamentObj?.is_custom
              ? `Nuevo proceso "${savedProc.name}" guardado y filamento "${activeFilamentName}" actualizado.`
              : `Nuevo proceso "${savedProc.name}" y filamento asociado "${activeFilamentName}" guardados.`
            : `Nuevo proceso "${savedProc.name}" guardado correctamente.`
        );
      }

      setInitialOverrides(overrides);
      setNewProcessName("");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error guardando perfil");
    } finally {
      setSavingProcess(false);
    }
  };


  const handleCreateFilament = async () => {
    if (!newFilName.trim() || !newFilBase) {
      setErrorMsg("Indica el nombre y el filamento base.");
      return;
    }
    setSavingFilament(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/slicer/profiles/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "filament",
          name: newFilName.trim(),
          base_profile: newFilBase,
          overrides: {
            nozzle_temperature: [newFilNozzleTemp],
            nozzle_temperature_initial_layer: [newFilNozzleTemp],
            hot_plate_temp: [newFilBedTemp],
            hot_plate_temp_initial_layer: [newFilBedTemp],
            filament_flow_ratio: [newFilFlow],
          },
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const saved = await res.json();

      setFilaments((prev) => [
        { id: saved.id, name: saved.name, brand: "Custom", is_custom: true },
        ...prev,
      ]);
      setFilament(saved.id);
      setShowFilamentModal(false);
      setNewFilName("");
      setSuccessMsg(`Filamento "${saved.name}" añadido y seleccionado.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error creando filamento");
    } finally {
      setSavingFilament(false);
    }
  };

  const handleOverrideChange = (key: string, value: string) => {
    setOverrides((prev) => ({ ...prev, [key]: value }));
  };

  function buildStepWeaveArgs(cfg: StepWeaveConfig): string {
    const protectBridges = cfg.protectBridges ? 1 : 0;
    const detectBridgeLayers = !cfg.protectBridges && cfg.detectBridgesSkip ? 1 : 0;
    const enableFloor = cfg.weaveBottomSurfaces ? 1 : 0;
    const enableFloorTopLayer = cfg.weaveBottomSurfaces && cfg.weaveTopLayer ? 1 : 0;

    const args: string[] = [
      `-enabled ${cfg.enabled ? 1 : 0}`,
      `-startAtLayer ${Math.max(1, Math.floor(cfg.startLayer || 3))}`,
      `-extrusionMultiplier ${cfg.extrusionMultiplier || 1.05}`,
      `-nozzleDiameter ${cfg.nozzleDiameter || 0.4}`,
      `-enableFloor ${enableFloor}`,
      `-enableFloorTopLayer ${enableFloorTopLayer}`,
      `-protectBridges ${protectBridges}`,
      `-detectBridgeLayers ${detectBridgeLayers}`,
    ];

    const singleLayers = cfg.ignoredLayers
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s));
    if (singleLayers.length > 0) {
      args.push(`-ignoreLayers ${singleLayers.join(" ")}`);
    }

    const rangeTokens = cfg.ignoredRanges
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s));
    // Solo añadir pares completos inicio-fin para evitar error en argparse
    const evenCount = rangeTokens.length - (rangeTokens.length % 2);
    if (evenCount >= 2) {
      args.push(`-ignoreLayersFromTo ${rangeTokens.slice(0, evenCount).join(" ")}`);
    }

    return args.join(" ");
  }

  const handleSlice = async () => {
    // Una segunda pulsación mientras se lamina no lanza otro trabajo.
    if (slicingRef.current) return;
    slicingRef.current = true;
    // Al volver a laminar el servidor sustituye el resultado anterior; si el
    // nuevo falla, el anterior (que la interfaz ya no muestra) se descarta.
    const previousStaged = pendingStagedRef.current;
    setSlicing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setResultGcode(null);
    try {
      const useStepWeave = hasStepWeaveScript && stepWeaveConfig.enabled;
      const effectivePostProcessScript = useStepWeave
        ? `${stepWeaveScriptName} ${buildStepWeaveArgs(stepWeaveConfig)}`.trim()
        : !hasStepWeaveScript && selectedScript
        ? `${selectedScript} ${scriptArgs}`.trim()
        : null;

      const effectiveOverrides: Record<string, string> = useStepWeave
        ? {
            ...overrides,
            enable_arc_fitting: "0",
            wall_generator: "classic",
            wall_sequence: "inner wall/outer wall",
            internal_solid_infill_pattern: "monotonicline",
          }
        : overrides;

      const res = await fetch(`/api/v1/slicer/models/${modelId}/slice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          file_id: fileId,
          printer_profile: printer,
          filament_profile: filament,
          process_profile: process,
          overrides: effectiveOverrides,
          post_process_script: effectivePostProcessScript,
          stepweave_config: hasStepWeaveScript ? stepWeaveConfig : null,
        }),
      });
      if (!res.ok) {
        throw new Error(await readSliceError(res));
      }
      const data = await res.json();
      setResultGcode(data.gcode_staging_path || data.gcode_path);
      setAttachedGcode(null);
      onSliceComplete?.();
    } catch (err: unknown) {
      discardStagedGcode(previousStaged);
      const message = err instanceof Error ? err.message : "Error desconocido al laminar";
      setErrorMsg(message);
    } finally {
      slicingRef.current = false;
      setSlicing(false);
    }
  };

  const stagedFilename = resultGcode ? resultGcode.split("/").pop() || "" : "";
  const gcodeUrl = stagedFilename
    ? `/api/v1/slicer/staging/${encodeURIComponent(stagedFilename)}`
    : "";

  const handleDownloadGcode = () => {
    if (!gcodeUrl) return;
    const a = document.createElement("a");
    a.href = gcodeUrl;
    a.download = stagedFilename || `model_${fileId}.gcode`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleAttachToModel = async () => {
    if (!resultGcode) return;
    setAttaching(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const printerLabel =
        printer.split("/").pop()?.replace(".json", "") || "OrcaSlicer";
      const res = await fetch(`/api/v1/slicer/files/${fileId}/attach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gcode_staging_path: resultGcode,
          custom_name: `${printerLabel}_${stagedFilename}`,
        }),
      });

      if (res.ok) {
        setAttachedGcode(resultGcode);
        setSuccessMsg("G-code adjuntado correctamente a la ficha del modelo en PrintStash.");
        // Refrescar la vista de la ficha del modelo para mostrar inmediatamente el nuevo G-code con sus tiempos
        onAttached?.();
        window.dispatchEvent(new CustomEvent("printstash:gcode-attached", { detail: { fileId } }));
      } else {
        throw new Error(await res.text());
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error adjuntando G-code al modelo"
      );
    } finally {
      setAttaching(false);
    }
  };

  const STEPWEAVE_STORAGE_KEY = "printstash.stepweave.config";

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STEPWEAVE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setStepWeaveConfig((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // Ignorar
    }

    fetch("/api/v1/slicer/stepweave-config")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data === "object") {
          setStepWeaveConfig((prev) => ({ ...prev, ...data }));
          localStorage.setItem(STEPWEAVE_STORAGE_KEY, JSON.stringify(data));
        }
      })
      .catch(() => null);
  }, []);

  async function handleSaveStepWeaveConfig(config: StepWeaveConfig) {
    try {
      localStorage.setItem(STEPWEAVE_STORAGE_KEY, JSON.stringify(config));

      const res = await fetch("/api/v1/slicer/stepweave-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });

      if (!res.ok) {
        throw new Error(await res.text());
      }

      toast.info(uiText("StepWeave settings saved."));
    } catch {
      toast.error(uiText("Could not save StepWeave settings."));
    }
  }

  return (
    <div
      className={`p-4 sm:p-5 text-sm flex flex-col ${
        resultGcode ? "lg:h-full lg:min-h-0 space-y-3" : "space-y-5"
      }`}
    >
      <div className="border-b pb-2.5 shrink-0">
        <h3 className="font-bold text-lg">OrcaSlicer Web — Laminado y Ajuste Fino</h3>
        <p className="text-xs text-muted-foreground">Archivo ID #{fileId}</p>
      </div>

      <div
        className={`grid gap-5 ${
          resultGcode
            ? "grid-cols-1 lg:grid-cols-12 lg:flex-1 lg:min-h-0"
            : "grid-cols-1"
        }`}
      >

        {/* COLUMNA IZQUIERDA: PANEL COMPLETO ORIGINAL */}
        <div
          className={`${
            resultGcode
              ? "lg:col-span-6 lg:overflow-y-auto lg:pr-2 lg:min-h-0"
              : ""
          } space-y-4`}
        >
          {/* BLOQUE 1: MIS IMPRESORAS INSTALADAS */}
          <div className="p-3 rounded-md border bg-muted/30 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-xs uppercase tracking-wider">
                Mis Impresoras Instaladas
              </span>
              {selectedPresetId && (
                <button
                  type="button"
                  onClick={() => handleDeletePreset(selectedPresetId)}
                  className="text-xs text-red-500 hover:underline"
                >
                  Eliminar seleccionada
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <select
                value={selectedPresetId}
                onChange={(e) => {
                  const found = savedPresets.find((p) => p.id === e.target.value);
                  if (found) {
                    applyPreset(found);
                  } else {
                    setSelectedPresetId("");
                    setIsAddingNewPrinter(true);
                  }
                }}
                className="border rounded p-2 bg-background w-full"
              >
                <option value="">-- Añadir nueva impresora --</option>
                {savedPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.brand})
                  </option>
                ))}
              </select>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nombre (ej. Mi P1S PLA)"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  className="border rounded p-2 bg-background flex-1"
                />
                <button
                  type="button"
                  onClick={handleSavePreset}
                  className="bg-slate-700 hover:bg-slate-800 text-white px-3 py-2 rounded text-xs font-medium whitespace-nowrap"
                >
                  {selectedPresetId ? "Actualizar" : "Guardar impresora"}
                </button>
              </div>
            </div>
          </div>

          {/* BLOQUE 2: SELECCIÓN JERÁRQUICA */}
          <div className="relative rounded-md">
            {loadingProfiles && (isAddingNewPrinter || printers.length === 0) && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-md bg-background/80 backdrop-blur-[1px]">
                <div className="h-7 w-7 animate-spin rounded-full border-4 border-emerald-600 border-t-transparent" />
                <span className="mt-2 text-xs font-medium text-foreground">
                  Cargando datos de impresoras...
                </span>
              </div>
            )}

            <div
              className={`grid grid-cols-1 gap-3 transition-opacity ${
                loadingProfiles && (isAddingNewPrinter || printers.length === 0)
                  ? "opacity-40 pointer-events-none"
                  : ""
              }`}
            >
              {(isAddingNewPrinter || savedPresets.length === 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">1. Fabricante / Marca</label>
                    <select
                      value={selectedBrand}
                      onChange={(e) => {
                        setSelectedPresetId("");
                        setSelectedBrand(e.target.value);
                      }}
                      className="border rounded p-2 bg-background w-full"
                    >
                      {brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1">
                      2. Modelo de Impresora ({printers.length})
                    </label>
                    <select
                      value={printer}
                      onChange={(e) => setPrinter(e.target.value)}
                      className="border rounded p-2 bg-background w-full"
                    >
                      {printers.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium">
                      3. Filamento compatible ({filaments.length})
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setNewFilBase(filament || (filaments[0]?.id ?? ""));
                        setShowFilamentModal((prev) => !prev);
                      }}
                      className="text-xs text-emerald-600 hover:underline font-medium"
                    >
                      + Añadir filamento
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={filament}
                      onChange={(e) => {
                        setFilament(e.target.value);
                        setFilamentPrompt(null);
                      }}
                      className="border rounded p-2 bg-background w-full"
                    >
                      {filaments.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.is_custom ? `★ ${item.name}` : item.name}
                        </option>
                      ))}
                    </select>
                    {currentFilamentObj?.is_custom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomProfile("filament")}
                        title={`Eliminar filamento "${currentFilamentObj.name}"`}
                        className="shrink-0 p-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="w-4 h-4"
                        >
                          <path d="M3 6h18" />
                          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                          <line x1="10" x2="10" y1="11" y2="17" />
                          <line x1="14" x2="14" y1="11" y2="17" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    4. Proceso / Calidad ({processes.length})
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={process}
                      onChange={(e) => handleProcessSelection(e.target.value)}
                      className="border rounded p-2 bg-background w-full"
                    >
                      {processes.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.is_custom ? `★ ${item.name}` : item.name}
                        </option>
                      ))}
                    </select>
                    {currentProcessObj?.is_custom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomProfile("process")}
                        title={`Eliminar proceso "${currentProcessObj.name}"`}
                        className="shrink-0 p-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="w-4 h-4"
                        >
                          <path d="M3 6h18" />
                          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                          <line x1="10" x2="10" y1="11" y2="17" />
                          <line x1="14" x2="14" y1="11" y2="17" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              </div>

            </div>
          </div>

          {/* AVISO AL SELECCIONAR PROCESO PERSONALIZADO CON FILAMENTO ASOCIADO */}
          {filamentPrompt && (
            <div className="p-3 rounded-md border border-sky-500/50 bg-sky-500/10 space-y-2">
              <p className="text-xs text-sky-900 dark:text-sky-200">
                El proceso <strong>«{filamentPrompt.processName}»</strong> tiene asociado el filamento{" "}
                <strong>«{filamentPrompt.filamentName}»</strong>. ¿Quieres cambiar también al filamento asociado o
                mantener <strong>«{currentFilamentObj?.name || "el actual"}»</strong>?
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFilament(filamentPrompt.filamentId);
                    setFilamentPrompt(null);
                  }}
                  className="bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 rounded text-xs font-medium"
                >
                  Cambiar filamento
                </button>
                <button
                  type="button"
                  onClick={() => setFilamentPrompt(null)}
                  className="border border-sky-500/40 hover:bg-sky-500/20 px-3 py-1.5 rounded text-xs font-medium"
                >
                  Mantener actual
                </button>
              </div>
            </div>
          )}

          {/* PANEL DESPLEGABLE PARA CREAR NUEVO FILAMENTO MANUAL */}
          {showFilamentModal && (
            <div className="p-3 rounded-md border border-emerald-500/40 bg-emerald-500/5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs">Nuevo Perfil de Filamento</span>
                <button
                  type="button"
                  onClick={() => setShowFilamentModal(false)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Cerrar
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Nombre (ej. eSUN PLA+ Negro)"
                  value={newFilName}
                  onChange={(e) => setNewFilName(e.target.value)}
                  className="border rounded p-1.5 bg-background text-xs"
                />
                <select
                  value={newFilBase}
                  onChange={(e) => setNewFilBase(e.target.value)}
                  className="border rounded p-1.5 bg-background text-xs"
                >
                  {filaments.map((f) => (
                    <option key={f.id} value={f.id}>
                      Base: {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[11px] text-muted-foreground">Boquilla (°C)</span>
                  <input
                    type="number"
                    value={newFilNozzleTemp}
                    onChange={(e) => setNewFilNozzleTemp(e.target.value)}
                    className="border rounded p-1.5 w-full bg-background text-xs mt-0.5"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-muted-foreground">Cama (°C)</span>
                  <input
                    type="number"
                    value={newFilBedTemp}
                    onChange={(e) => setNewFilBedTemp(e.target.value)}
                    className="border rounded p-1.5 w-full bg-background text-xs mt-0.5"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-muted-foreground">Flujo (Flow)</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0.1"
                    max="2"
                    value={newFilFlow}
                    onChange={(e) => setNewFilFlow(e.target.value)}
                    onBlur={(e) => {
                      const num = parseFloat(e.target.value);
                      if (!isNaN(num)) {
                        setNewFilFlow(Number(num.toFixed(3)).toString());
                      }
                    }}
                    className="border rounded p-1.5 w-full bg-background text-xs mt-0.5"
                  />
                </label>

              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCreateFilament}
                  disabled={savingFilament}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded text-xs font-medium"
                >
                  {savingFilament ? "Guardando..." : "Guardar Filamento"}
                </button>
              </div>
            </div>
          )}

          {/* AVISO DE CAMBIOS SIN GUARDAR EN PROCESO / FILAMENTO */}
          {isAnyProfileDirty && (
            <div className="p-3 rounded-md border border-amber-500/50 bg-amber-500/10 space-y-2.5">
              <div className="space-y-1">
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  Has modificado parámetros del perfil. Guárdalo como un nuevo Proceso / Calidad
                  {currentProcessObj?.is_custom ? " o actualiza el actual:" : ":"}
                </p>
                {isFilamentDirty && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    {currentFilamentObj?.is_custom ? (
                      <>
                        • También has cambiado parámetros de <strong>Temp. y Flujo</strong>: al guardar se{" "}
                        <strong>actualizará</strong> el filamento personalizado{" "}
                        <strong>«{currentFilamentObj.name}»</strong>.
                      </>
                    ) : (
                      <>
                        • También has cambiado parámetros de <strong>Temp. y Flujo</strong>: al guardar se{" "}
                        <strong>creará un nuevo filamento asociado</strong> automáticamente.
                      </>
                    )}
                  </p>
                )}

              </div>

              <div className="flex flex-wrap gap-2 items-center">
                {currentProcessObj?.is_custom && (
                  <button
                    type="button"
                    onClick={() => handlePersistModifiedProfile("update")}
                    disabled={savingProcess}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap"
                  >
                    {savingProcess ? "Guardando..." : `Actualizar "${currentProcessObj.name}"`}
                  </button>
                )}

                <input
                  type="text"
                  placeholder="Nombre nuevo proceso (ej. ... - Mod.)"
                  value={newProcessName}
                  onChange={(e) => setNewProcessName(e.target.value)}
                  className="border rounded p-1.5 bg-background text-xs flex-1 min-w-[200px]"
                />
                <button
                  type="button"
                  onClick={() => handlePersistModifiedProfile("create")}
                  disabled={savingProcess}
                  className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap"
                >
                  {savingProcess ? "Guardando..." : "Guardar como nuevo"}
                </button>
              </div>
            </div>
          )}

          {/* BLOQUE 3: PESTAÑAS DE AJUSTE FINO */}
          <div className="border rounded-md overflow-hidden">
            <div className="flex border-b bg-muted/40 text-xs font-medium overflow-x-auto">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  disabled={tab.disabled}
                  onClick={() => !tab.disabled && setActiveTab(tab.id as typeof activeTab)}
                  title={
                    tab.disabled
                      ? uiText("No post-processing scripts have been detected")
                      : undefined
                  }
                  className={`px-3 py-2 flex-1 text-center transition-colors ${
                    tab.disabled
                      ? "opacity-40 cursor-not-allowed text-muted-foreground"
                      : activeTab === tab.id
                      ? "bg-background border-b-2 border-emerald-600 font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-4 grid grid-cols-2 gap-3 bg-background">
              {activeTab === "quality" && (
                <>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Altura de capa (mm)</span>
                    <input
                      type="text"
                      value={overrides.layer_height}
                      onChange={(e) => handleOverrideChange("layer_height", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Altura 1.ª capa (mm)</span>
                    <input
                      type="text"
                      value={overrides.initial_layer_print_height}
                      onChange={(e) => handleOverrideChange("initial_layer_print_height", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Perímetros (paredes)</span>
                    <input
                      type="number"
                      value={overrides.wall_loops}
                      onChange={(e) => handleOverrideChange("wall_loops", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Posición costura (Seam)</span>
                    <select
                      value={overrides.seam_position}
                      onChange={(e) => handleOverrideChange("seam_position", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1 bg-background"
                    >
                      <option value="aligned">Alineada (Aligned)</option>
                      <option value="nearest">Más cercana (Nearest)</option>
                      <option value="back">Trasera (Back)</option>
                      <option value="random">Aleatoria (Random)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Capas sólidas superiores</span>
                    <input
                      type="number"
                      value={overrides.top_shell_layers}
                      onChange={(e) => handleOverrideChange("top_shell_layers", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Capas sólidas inferiores</span>
                    <input
                      type="number"
                      value={overrides.bottom_shell_layers}
                      onChange={(e) => handleOverrideChange("bottom_shell_layers", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <div className="flex items-center justify-between gap-2 rounded border border-border/60 px-2.5 py-2 mt-1">
                    <div>
                      <span className="block text-xs font-medium text-foreground">
                        Perímetro adicional alternado
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Añade una pared extra en capas alternas
                      </span>
                    </div>
                    <ToggleSwitch
                      checked={(overrides.alternate_extra_wall ?? "0") === "1"}
                      onChange={(next) =>
                        handleOverrideChange("alternate_extra_wall", next ? "1" : "0")
                      }
                    />
                  </div>
                </>
              )}

              {activeTab === "infill" && (
                <>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Densidad de relleno %</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={(overrides.sparse_infill_density ?? "15%").replace("%", "")}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^0-9.]/g, "");
                        handleOverrideChange("sparse_infill_density", clean ? `${clean}%` : "0%");
                      }}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Relleno multilínea (1–10)</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={overrides.infill_multilines ?? "2"}
                      onChange={(e) => {
                        const val = Math.min(10, Math.max(1, Number(e.target.value) || 1));
                        handleOverrideChange("infill_multilines", String(val));
                      }}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <div className="block">
                    <span className="text-xs text-muted-foreground">Patrón de relleno</span>
                    <PatternSelect
                      value={overrides.sparse_infill_pattern}
                      options={SPARSE_INFILL_PATTERNS}
                      onChange={(val) => handleOverrideChange("sparse_infill_pattern", val)}
                    />
                  </div>
                  <div className="block">
                    <span className="text-xs text-muted-foreground">Patrón de relleno cubierta superior</span>
                    <PatternSelect
                      value={overrides.top_surface_pattern ?? "monotonic"}
                      options={SURFACE_INFILL_PATTERNS}
                      onChange={(val) => handleOverrideChange("top_surface_pattern", val)}
                    />
                  </div>
                  <div className="block">
                    <span className="text-xs text-muted-foreground">Patrón de relleno cubierta inferior</span>
                    <PatternSelect
                      value={overrides.bottom_surface_pattern ?? "monotonic"}
                      options={SURFACE_INFILL_PATTERNS}
                      onChange={(val) => handleOverrideChange("bottom_surface_pattern", val)}
                    />
                  </div>
                  <div className="block">
                    <span className="text-xs text-muted-foreground">Patrón de relleno sólido</span>
                    <PatternSelect
                      value={overrides.internal_solid_infill_pattern ?? "monotonicline"}
                      options={SOLID_INFILL_PATTERNS}
                      onChange={(val) => handleOverrideChange("internal_solid_infill_pattern", val)}
                    />
                  </div>

                  <label className="block">
                    <span className="text-xs text-muted-foreground">
                      Rotación del relleno sólido º (valores separados por ,)
                    </span>
                    <input
                      type="text"
                      placeholder="45,30,60,75,105"
                      value={overrides.solid_infill_rotate_template ?? "45,30,60,75,105"}
                      onChange={(e) =>
                        handleOverrideChange("solid_infill_rotate_template", e.target.value)
                      }
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Solape % (relleno y cubierta)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={(overrides.infill_wall_overlap ?? "28%").replace("%", "")}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^0-9.]/g, "");
                        const formatted = clean ? `${clean}%` : "28%";
                        setOverrides((prev) => ({
                          ...prev,
                          infill_wall_overlap: formatted,
                          top_bottom_infill_wall_overlap: formatted,
                        }));
                      }}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                </>
              )}


              {activeTab === "speed" && (
                <>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Velocidad 1.ª capa (mm/s)</span>
                    <input
                      type="number"
                      min={1}
                      value={(overrides.initial_layer_speed ?? "30").replace("%", "")}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^0-9.]/g, "");
                        handleOverrideChange("initial_layer_speed", clean);
                      }}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Pared exterior (mm/s)</span>
                    <input
                      type="number"
                      value={overrides.outer_wall_speed}
                      onChange={(e) => handleOverrideChange("outer_wall_speed", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Pared interior (mm/s)</span>
                    <input
                      type="number"
                      value={overrides.inner_wall_speed}
                      onChange={(e) => handleOverrideChange("inner_wall_speed", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Relleno (mm/s)</span>
                    <input
                      type="number"
                      value={overrides.sparse_infill_speed}
                      onChange={(e) => handleOverrideChange("sparse_infill_speed", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Desplazamiento (mm/s)</span>
                    <input
                      type="number"
                      value={overrides.travel_speed}
                      onChange={(e) => handleOverrideChange("travel_speed", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                </>
              )}

              {activeTab === "temp" && (
                <>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Temp. Boquilla (°C)</span>
                    <input
                      type="number"
                      value={overrides.nozzle_temperature}
                      onChange={(e) => handleOverrideChange("nozzle_temperature", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Temp. Cama (°C)</span>
                    <input
                      type="number"
                      value={overrides.hot_plate_temp}
                      onChange={(e) => handleOverrideChange("hot_plate_temp", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted-foreground">Ratio de flujo (Flow) - (1 ="&gt;" 100%)</span>
                    <input
                      type="number"
                      step="0.001"
                      min="0.1"
                      max="2"
                      value={overrides.filament_flow_ratio}
                      onChange={(e) => handleOverrideChange("filament_flow_ratio", e.target.value)}
                      onBlur={(e) => {
                        const num = parseFloat(e.target.value);
                        if (!isNaN(num)) {
                          handleOverrideChange("filament_flow_ratio", Number(num.toFixed(3)).toString());
                        }
                      }}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>

                </>
              )}

              {activeTab === "support" && (
                <>
                  <div className="flex items-center justify-between gap-2 rounded border border-border/60 px-2.5 py-2">
                    <div>
                      <span className="block text-xs font-medium text-foreground">
                        Soportes
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Generar material de soporte
                      </span>
                    </div>
                    <ToggleSwitch
                      checked={(overrides.enable_support ?? "0") === "1"}
                      onChange={(next) =>
                        handleOverrideChange("enable_support", next ? "1" : "0")
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded border border-border/60 px-2.5 py-2">
                    <div>
                      <span className="block text-xs font-medium text-foreground">
                        Solo en la cama de impresión
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Evita soportes apoyados sobre la pieza
                      </span>
                    </div>
                    <ToggleSwitch
                      disabled={(overrides.enable_support ?? "0") !== "1"}
                      checked={(overrides.support_on_build_plate_only ?? "0") === "1"}
                      onChange={(next) =>
                        handleOverrideChange(
                          "support_on_build_plate_only",
                          next ? "1" : "0"
                        )
                      }
                    />
                  </div>

                  <label className="block">
                    <span className="text-xs text-muted-foreground">Tipo de soporte</span>
                    <select
                      disabled={(overrides.enable_support ?? "0") !== "1"}
                      value={overrides.support_type}
                      onChange={(e) => handleOverrideChange("support_type", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1 bg-background disabled:opacity-50"
                    >
                      <option value="normal(auto)">Normal (Auto)</option>
                      <option value="tree(auto)">Árbol (Tree Auto)</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-xs text-muted-foreground">Ángulo umbral (°)</span>
                    <input
                      type="number"
                      disabled={(overrides.enable_support ?? "0") !== "1"}
                      value={overrides.support_threshold_angle}
                      onChange={(e) =>
                        handleOverrideChange("support_threshold_angle", e.target.value)
                      }
                      className="border rounded p-1.5 w-full mt-1 disabled:opacity-50"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs text-muted-foreground">
                      Distancia Z superior (mm)
                    </span>
                    <input
                      type="number"
                      step="0.02"
                      min="0"
                      max="2"
                      disabled={(overrides.enable_support ?? "0") !== "1"}
                      value={overrides.support_top_z_distance ?? "0.2"}
                      onChange={(e) =>
                        handleOverrideChange("support_top_z_distance", e.target.value)
                      }
                      className="border rounded p-1.5 w-full mt-1 disabled:opacity-50"
                    />
                  </label>

                  <div
                    className={`block ${
                      (overrides.enable_support ?? "0") !== "1"
                        ? "opacity-50 pointer-events-none"
                        : ""
                    }`}
                  >
                    <span className="text-xs text-muted-foreground">
                      Patrón de interfaz de soporte
                    </span>
                    <PatternSelect
                      value={overrides.support_interface_pattern ?? "auto"}
                      options={SUPPORT_INTERFACE_PATTERNS}
                      onChange={(val) =>
                        handleOverrideChange("support_interface_pattern", val)
                      }
                    />
                  </div>

                  <label className="block">
                    <span className="text-xs text-muted-foreground">Tipo de Brim</span>
                    <select
                      value={overrides.brim_type}
                      onChange={(e) => handleOverrideChange("brim_type", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1 bg-background"
                    >
                      <option value="no_brim">Sin Brim</option>
                      <option value="outer_only">Solo exterior (Outer only)</option>
                      <option value="inner_only">Solo interior (Inner only)</option>
                      <option value="outer_and_inner">Exterior e interior</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-xs text-muted-foreground">Ancho de Brim (mm)</span>
                    <input
                      type="number"
                      value={overrides.brim_width}
                      onChange={(e) => handleOverrideChange("brim_width", e.target.value)}
                      className="border rounded p-1.5 w-full mt-1"
                    />
                  </label>
                </>
              )}

              {activeTab === "post" && hasScripts && (
                <div className="col-span-2 space-y-4 py-2 text-xs">
                  {hasStepWeaveScript ? (
                    <>
                      {/* Cabecera */}
                      <div className="flex items-center justify-between border-b border-border pb-2">
                        <div>
                          <h3 className="text-sm font-semibold">
                            StepWeave on BrickLayers
                          </h3>
                          <p className="text-[11px] text-muted-foreground">
                            BrickLayers v0.2.1 + StepWeave 0.1.4
                          </p>
                        </div>
                      </div>

                      {/* Sección: General */}
                      <div className="space-y-2.5 rounded-md border border-border p-3">
                        <h4 className="font-semibold text-foreground">General</h4>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-medium">Activar StepWeave</span>
                            <p className="text-[11px] text-muted-foreground">
                              Activa o desactiva todo el post-procesado
                            </p>
                          </div>
                          <ToggleSwitch
                            checked={stepWeaveConfig.enabled}
                            onChange={(next) =>
                              setStepWeaveConfig((prev) => ({
                                ...prev,
                                enabled: next,
                              }))
                            }
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <div>
                            <label className="block font-medium mb-1">
                              Capa de inicio
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={stepWeaveConfig.startLayer}
                              onChange={(e) =>
                                setStepWeaveConfig((prev) => ({
                                  ...prev,
                                  startLayer: Number(e.target.value) || 1,
                                }))
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1"
                            />
                            <span className="text-[10px] text-muted-foreground">
                              Primera capa con Brick Layers
                            </span>
                          </div>

                          <div>
                            <label className="block font-medium mb-1">
                              Multiplicador de extrusión
                            </label>
                            <input
                              type="number"
                              step={0.01}
                              min={0.5}
                              max={2}
                              value={stepWeaveConfig.extrusionMultiplier}
                              onChange={(e) =>
                                setStepWeaveConfig((prev) => ({
                                  ...prev,
                                  extrusionMultiplier: Number(e.target.value) || 1,
                                }))
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1"
                            />
                            <span className="text-[10px] text-muted-foreground">
                              Aplicado a las líneas procesadas
                            </span>
                          </div>

                          <div>
                            <label className="block font-medium mb-1">
                              Diámetro de boquilla (mm)
                            </label>
                            <input
                              type="number"
                              step={0.05}
                              min={0.1}
                              max={2}
                              value={stepWeaveConfig.nozzleDiameter}
                              onChange={(e) =>
                                setStepWeaveConfig((prev) => ({
                                  ...prev,
                                  nozzleDiameter: Number(e.target.value) || 0.4,
                                }))
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1"
                            />
                            <span className="text-[10px] text-muted-foreground">
                              Calcula el desplazamiento seguro
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Sección: Superficies sólidas */}
                      <div className="space-y-3 rounded-md border border-border p-3">
                        <h4 className="font-semibold text-foreground">
                          Superficies sólidas
                        </h4>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-medium">
                              Entrelazar superficies inferiores
                            </span>
                            <p className="text-[11px] text-muted-foreground">
                              Alterna Z en el relleno sólido
                            </p>
                          </div>
                          <ToggleSwitch
                            checked={stepWeaveConfig.weaveBottomSurfaces}
                            onChange={(next) =>
                              setStepWeaveConfig((prev) => ({
                                ...prev,
                                weaveBottomSurfaces: next,
                                weaveTopLayer: next ? prev.weaveTopLayer : false,
                              }))
                            }
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-medium">
                              Entrelazar última capa superior
                            </span>
                            <p className="text-[11px] text-muted-foreground">
                              Requiere superficies inferiores
                            </p>
                          </div>
                          <ToggleSwitch
                            disabled={!stepWeaveConfig.weaveBottomSurfaces}
                            checked={stepWeaveConfig.weaveTopLayer}
                            onChange={(next) =>
                              setStepWeaveConfig((prev) => ({
                                ...prev,
                                weaveTopLayer: next,
                              }))
                            }
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-medium">
                              Detectar puentes y omitir BrickLayers en esas capas
                            </span>
                            <p className="text-[11px] text-muted-foreground">
                              Omite BrickLayers en capas donde los puentes pueden fallar
                            </p>
                          </div>
                          <ToggleSwitch
                            checked={stepWeaveConfig.detectBridgesSkip}
                            onChange={(next) =>
                              setStepWeaveConfig((prev) => ({
                                ...prev,
                                detectBridgesSkip: next,
                                protectBridges: next ? false : prev.protectBridges,
                              }))
                            }
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-medium">Proteger puentes</span>
                            <p className="text-[11px] text-muted-foreground">
                              Imprime los puentes tras los perímetros desplazados
                            </p>
                          </div>
                          <ToggleSwitch
                            checked={stepWeaveConfig.protectBridges}
                            onChange={(next) =>
                              setStepWeaveConfig((prev) => ({
                                ...prev,
                                protectBridges: next,
                                detectBridgesSkip: next ? false : prev.detectBridgesSkip,
                              }))
                            }
                          />
                        </div>
                      </div>

                      {/* Sección: Capas ignoradas */}
                      <div className="space-y-2.5 rounded-md border border-border p-3">
                        <h4 className="font-semibold text-foreground">
                          Capas ignoradas
                        </h4>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-medium mb-1">
                              Capas
                            </label>
                            <input
                              type="text"
                              placeholder="Ej: 10, 15, 21"
                              value={stepWeaveConfig.ignoredLayers}
                              onChange={(e) =>
                                setStepWeaveConfig((prev) => ({
                                  ...prev,
                                  ignoredLayers: e.target.value,
                                }))
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 font-mono"
                            />
                          </div>

                          <div>
                            <label className="block font-medium mb-1">
                              Rangos
                            </label>
                            <input
                              type="text"
                              placeholder="Pares inicio,fin. Ej: 1,10,40,43"
                              value={stepWeaveConfig.ignoredRanges}
                              onChange={(e) =>
                                setStepWeaveConfig((prev) => ({
                                  ...prev,
                                  ignoredRanges: e.target.value,
                                }))
                              }
                              className="w-full rounded border border-border bg-background px-2 py-1 font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Acciones y nota Bambu Lab X1C */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveStepWeaveConfig(stepWeaveConfig)}
                            className="rounded bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-medium transition-colors"
                          >
                            {uiText("Save configuration")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setStepWeaveConfig(DEFAULT_STEPWEAVE_CONFIG)}
                            className="rounded border border-border bg-background hover:bg-muted px-3 py-1.5 transition-colors"
                          >
                            {uiText("Default values")}
                          </button>
                        </div>

                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          {uiText("Bambu Lab X1C: disable «Arc fitting» in Quality → Accuracy.")}
                        </p>
                      </div>
                    </>
                  ) : (
                    /* Vista estándar si se detectan otros scripts distintos a StepWeave */
                    <div className="space-y-2 rounded-md border border-border p-3">
                      <label className="block font-medium">
                        {uiText("Post-processing script")}
                      </label>
                      <select
                        value={selectedScript}
                        onChange={(e) => setSelectedScript(e.target.value)}
                        className="w-full rounded border border-border bg-background px-2.5 py-1.5 font-mono"
                      >
                        {detectedScripts.map((script) => (
                          <option key={script} value={script}>
                            {script}
                          </option>
                        ))}
                      </select>
                      <label className="block">
                        <span className="text-xs text-muted-foreground">{uiText("Execution parameters")}</span>
                        <input
                          type="text"
                          placeholder="Ej. -extrusionMultiplier 1.05 -noHeader"
                          value={scriptArgs}
                          onChange={(e) => setScriptArgs(e.target.value)}
                          disabled={!selectedScript}
                          className="border rounded p-1.5 w-full mt-1 disabled:opacity-50"
                        />
                      </label>
                      <p className="text-[11px] text-muted-foreground">
                        {uiText("The selected script will receive the indicated arguments followed by the path to the generated .gcode file.")}
                      </p>

                    </div>
                  )}
                </div>
              )}

            </div>
          </div>

          {successMsg && (
            <div className="p-3 rounded bg-emerald-500/10 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs">
              {successMsg}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded bg-red-500/10 border border-red-500/40 text-red-600 dark:text-red-400 text-xs">
              <strong>Error:</strong> {errorMsg}
            </div>
          )}

          {/* BARRA INFERIOR DE ACCIONES ESTILO ORCASLICER */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t">
            <button
              type="button"
              onClick={handleSlice}
              disabled={slicing || !printer}
              className="bg-slate-700 hover:bg-slate-800 disabled:opacity-50 text-white px-4 py-2 rounded font-medium text-xs"
            >
              {slicing
                ? "Laminando en servidor..."
                : resultGcode
                ? "Volver a laminar"
                : "Generar G-code"}
            </button>

            {resultGcode && (
              <div className="relative inline-flex rounded shadow-sm">
                <button
                  type="button"
                  disabled={attaching || attachedGcode === resultGcode}
                  onClick={() =>
                    postSliceAction === "download"
                      ? handleDownloadGcode()
                      : handleAttachToModel()
                  }
                  className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 rounded-l font-medium text-xs flex items-center gap-1.5"
                >
                  {attaching
                    ? "Adjuntando..."
                    : attachedGcode === resultGcode
                    ? "Adjuntado"
                    : postSliceAction === "download"
                    ? "Descargar G-code"
                    : "Adjuntar a ficha del modelo"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowActionMenu((prev) => !prev)}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-2 rounded-r border-l border-emerald-500 text-xs"
                  title="Cambiar acción"
                >
                  ▼
                </button>

                {showActionMenu && (
                  <div className="absolute right-0 bottom-full mb-1 w-60 rounded-md shadow-lg bg-background border z-30 py-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setPostSliceAction("download");
                        setShowActionMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-muted flex items-center justify-between"
                    >
                      <span>Descargar archivo .gcode</span>
                      {postSliceAction === "download" && (
                        <span className="text-emerald-600 font-bold">✓</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPostSliceAction("attach");
                        setShowActionMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-muted flex items-center justify-between"
                    >
                      <span>Adjuntar a ficha en PrintStash</span>
                      {postSliceAction === "attach" && (
                        <span className="text-emerald-600 font-bold">✓</span>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* COLUMNA DERECHA: VISOR 3D DEL G-CODE GENERADO */}
        {resultGcode && gcodeUrl && (
          <div className="lg:col-span-6 flex flex-col h-[70vh] lg:h-full min-h-0">
            <GcodeViewer gcodeUrl={gcodeUrl} />
          </div>
        )}
      </div>
    </div>
  );
};
