"use client";

import { Button } from "@/components/ui/button";
import { uiText } from "@/lib/locale";
import { useUiLocale } from "@/lib/i18n";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUp,
  ChevronDown,
  Download,
  ExternalLink,
  FileCode2,
  Folder,
  FolderOpen,
  HardDrive,
  Info,
  RefreshCw,
  Trash2,
  Wrench,
} from "lucide-react";

import { useAuth } from "@/lib/auth-context";
import { getSessionVersion } from "@/lib/session-transport";
import { downloadAuthenticatedFile } from "@/lib/api/request";
import { slicerLink, type ConversionReview, type ProjectSlicer } from "@/lib/project-conversion";
import { ConversionReviewDialog } from "@/components/conversion-review-dialog";
import { toast } from "@/lib/toast";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { SlicerDrawer } from "@/components/SlicerDrawer";

type Slicer = {
  name: string;
  scheme: string;
  types: ReadonlySet<string>;
  project: ProjectSlicer | null;
};

type ProtocolNotice = {
  type: "register" | "unregister";
  scheme: string;
  name: string;
  exePath?: string;
};

type DirCrumb = {
  name: string;
  handle: FileSystemDirectoryHandle;
};

type DirEntry = {
  name: string;
  kind: "file" | "directory";
  handle: FileSystemHandle;
};

const ORCA_TYPES = new Set(["stl", "3mf", "obj", "step", "gcode"]);
const SLICERS: Slicer[] = [
  { name: "OrcaSlicer", scheme: "orcaslicer", types: ORCA_TYPES, project: "orca_slicer" },
  { name: "Bambu Studio", scheme: "bambustudio", types: ORCA_TYPES, project: "bambu_studio" },
  {
    name: "PrusaSlicer",
    scheme: "prusaslicer",
    types: new Set(["stl", "3mf", "obj", "step"]),
    project: null,
  },
];
const LAUNCH_WINDOW_MS = 4000;

function isMacOS() {
  if (!("navigator" in globalThis)) return false;
  const platform = navigator.platform ?? "";
  return /Mac/i.test(platform) || /Mac OS X/i.test(navigator.userAgent ?? "");
}

function slicerHref(scheme: string, fileUrl: string) {
  if (scheme === "bambustudio" && isMacOS()) {
    return `bambustudioopen://${encodeURIComponent(fileUrl)}`;
  }
  return `${scheme}://open?file=${encodeURIComponent(fileUrl)}`;
}

function buildWindowsPath(basePath: string, stack: DirCrumb[], fileName?: string | null): string {
  const cleanBase = basePath.trim().replace(/[\\/]+$/, "");
  const cleanParts = stack
    .map((c) => c.name.replace(/^[\\/]+|[\\/]+$/g, ""))
    .filter(Boolean);

  if (fileName) {
    cleanParts.push(fileName.replace(/^[\\/]+|[\\/]+$/g, ""));
  }

  if (cleanParts.length === 0) {
    return /^[a-zA-Z]:$/.test(cleanBase) ? `${cleanBase}\\` : cleanBase;
  }

  return [cleanBase, ...cleanParts].join("\\").replace(/(?!^)\\{2,}/g, "\\");
}

// Comprueba si un protocolo URI dispara respuesta del sistema operativo en el navegador
function probeProtocolUri(scheme: string): Promise<boolean> {
  return new Promise((resolve) => {
    let detected = false;

    const finish = (result: boolean) => {
      if (detected) return;
      detected = result;
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisChange);
      clearTimeout(timer);
      resolve(result);
    };

    const onBlur = () => {
      // Esperar brevemente a que el usuario cierre el diálogo del navegador antes de continuar
      setTimeout(() => finish(true), 400);
    };
    const onVisChange = () => {
      if (document.hidden) finish(true);
    };

    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisChange);

    const link = document.createElement("a");
    link.href = `${scheme}://`;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();

    const timer = setTimeout(() => finish(false), 1200);
  });
}

// Genera y descarga un archivo .reg para añadir o quitar el protocolo en Windows
function downloadWindowsRegFile(mode: "register" | "unregister", scheme: string, exePath?: string) {
  let content = "Windows Registry Editor Version 5.00\r\n\r\n";

  if (mode === "register") {
    const cleanPath = (exePath || `C:\\Program Files\\${scheme}\\${scheme}.exe`)
      .trim()
      .replace(/^"+|"+$/g, "");
    const escapedPath = cleanPath.replace(/\\/g, "\\\\");

    content +=
      `[HKEY_CURRENT_USER\\Software\\Classes\\${scheme}]\r\n` +
      `@="URL:${scheme} Protocol"\r\n` +
      `"URL Protocol"=""\r\n\r\n` +
      `[HKEY_CURRENT_USER\\Software\\Classes\\${scheme}\\DefaultIcon]\r\n` +
      `@="\\"${escapedPath}\\",0"\r\n\r\n` +
      `[HKEY_CURRENT_USER\\Software\\Classes\\${scheme}\\shell\\open\\command]\r\n` +
      `@="\\"${escapedPath}\\" \\"%1\\""\r\n`;
  } else {
    content += `[-HKEY_CURRENT_USER\\Software\\Classes\\${scheme}]\r\n`;
  }

  const blob = new Blob([content], { type: "application/x-ms-regedit" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = mode === "register" ? `registrar_${scheme}.reg` : `eliminar_${scheme}.reg`;
  a.click();
  URL.revokeObjectURL(url);
}

let cachedInstalledSchemes: string[] | null = null;

export function SlicerOpenButton({
  fileId,
  fileType,
  size = "md",
  showLabel = false,
  primary = false,
  outline = false,
}: {
  fileId: number;
  fileType: string;
  size?: "sm" | "md";
  showLabel?: boolean;
  primary?: boolean;
  outline?: boolean;
}) {
  useUiLocale();
  const [open, setOpen] = useState(false);
  const [isWebSlicerOpen, setIsWebSlicerOpen] = useState(false);
  const [hasSliced, setHasSliced] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [installedSchemes, setInstalledSchemes] = useState<string[] | null>(
    () => cachedInstalledSchemes
  );

  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [regScheme, setRegScheme] = useState<string>("orcaslicer");
  const [regExePath, setRegExePath] = useState<string>("");
  const [protocolNotice, setProtocolNotice] = useState<ProtocolNotice | null>(null);

  const [isExeModalOpen, setIsExeModalOpen] = useState(false);
  const [modalBasePath, setModalBasePath] = useState<string>("D:\\");
  const [rootBasePath, setRootBasePath] = useState<string>("D:\\");
  const [isTypingPath, setIsTypingPath] = useState<boolean>(false);
  const [dirStack, setDirStack] = useState<DirCrumb[]>([]);
  const [dirEntries, setDirEntries] = useState<DirEntry[]>([]);
  const [selectedExeFile, setSelectedExeFile] = useState<string | null>(null);
  const [dirError, setDirError] = useState<string>("");

  const [review, setReview] = useState<{
    fileId: number;
    slicer: Slicer;
    conversion: ConversionReview;
    session: ReturnType<typeof getSessionVersion>;
  } | null>(null);

  const { user } = useAuth();
  const storageOrigin = typeof window !== "undefined" ? window.location.origin : "local";
  const preferenceKey = user ? `printstash.slicer.${storageOrigin}.${user.id}` : null;
  const installedStorageKey = `printstash.installed_slicers.${storageOrigin}`;
  const customPathsStorageKey = `printstash.slicer_paths.${storageOrigin}`;

  const [preference, setPreference] = useState<{ key: string | null; scheme: string } | null>(null);
  const storedPreference =
    preferenceKey && typeof window !== "undefined" ? localStorage.getItem(preferenceKey) : null;
  const preferred = preference?.key === preferenceKey ? preference.scheme : storedPreference;

  useEffect(() => {
    if (cachedInstalledSchemes !== null) {
      setInstalledSchemes(cachedInstalledSchemes);
      return;
    }
    try {
      const saved = localStorage.getItem(installedStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          cachedInstalledSchemes = parsed;
          setInstalledSchemes(parsed);
        }
      }
    } catch {
      // Ignorar errores de parseo en localStorage
    }
  }, [installedStorageKey]);

  function saveInstalledList(list: string[]) {
    cachedInstalledSchemes = list;
    setInstalledSchemes(list);
    try {
      localStorage.setItem(installedStorageKey, JSON.stringify(list));
    } catch {
      // Ignorar
    }
  }

  function getSavedExePath(scheme: string): string {
    try {
      const raw = localStorage.getItem(customPathsStorageKey);
      if (!raw) return "";
      const map = JSON.parse(raw);
      return typeof map?.[scheme] === "string" ? map[scheme] : "";
    } catch {
      return "";
    }
  }

  function saveExePath(scheme: string, path: string) {
    try {
      const raw = localStorage.getItem(customPathsStorageKey);
      const map = raw ? JSON.parse(raw) : {};
      map[scheme] = path;
      localStorage.setItem(customPathsStorageKey, JSON.stringify(map));
    } catch {
      // Ignorar
    }
  }

  const currentDirCrumb = dirStack[dirStack.length - 1];

  // Construye la ruta completa combinando ruta base + pila de carpetas + archivo .exe seleccionado
  const modalFullPath = useMemo(() => {
    if (dirStack.length === 0) {
      return isTypingPath ? rootBasePath : modalBasePath;
    }
    return buildWindowsPath(rootBasePath, dirStack, selectedExeFile);
  }, [modalBasePath, rootBasePath, dirStack, selectedExeFile, isTypingPath]);

  const refreshDirEntries = useCallback(async (handle: FileSystemDirectoryHandle) => {
    const list: DirEntry[] = [];
    for await (const [name, h] of (
      handle as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>;
      }
    ).entries()) {
      // Mostrar todas las subcarpetas y únicamente archivos ejecutables (.exe)
      if (h.kind === "directory" || name.toLowerCase().endsWith(".exe")) {
        list.push({ name, kind: h.kind, handle: h });
      }
    }
    list.sort((a, b) =>
      a.kind === b.kind
        ? a.name.localeCompare(b.name)
        : a.kind === "directory"
        ? -1
        : 1
    );
    setDirEntries(list);
  }, []);

  const resetExeExplorer = useCallback((drive = "D:\\") => {
    const normalizedDrive = /^[a-zA-Z]:/.test(drive)
      ? `${drive.slice(0, 2).toUpperCase()}\\`
      : "D:\\";
    setRootBasePath(normalizedDrive);
    setModalBasePath(normalizedDrive);
    setDirStack([]);
    setDirEntries([]);
    setSelectedExeFile(null);
    setDirError("");
    setIsTypingPath(false);
  }, []);

  useEffect(() => {
    if (currentDirCrumb) {
      refreshDirEntries(currentDirCrumb.handle).catch(() => {
        resetExeExplorer(modalBasePath);
      });
    }
  }, [currentDirCrumb, refreshDirEntries, resetExeExplorer, modalBasePath]);

  async function handleChooseRootFolder() {
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker;

      if (!picker) {
        toast.info(
          uiText("Your browser does not support browsing folders directly; type the path above.")
        );
        return;
      }

      const handle = await picker();
      const rawName = handle.name || "";

      if (/^[a-zA-Z]:[\\/]*$/.test(rawName)) {
        const driveRoot = `${rawName.slice(0, 2).toUpperCase()}\\`;
        setRootBasePath(driveRoot);
        setModalBasePath(driveRoot);
        setDirStack([{ name: "", handle }]);
      } else if (rawName === "\\" || rawName === "/" || rawName === "") {
        const currentDrive = `${modalBasePath.slice(0, 2).toUpperCase()}\\`;
        setRootBasePath(currentDrive);
        setModalBasePath(currentDrive);
        setDirStack([{ name: "", handle }]);
      } else {
        const cleanName = rawName.replace(/^[\\/]+|[\\/]+$/g, "");
        // Si el usuario escribió una ruta padre antes (ej. D:\Apps), la respetamos si no acaba ya en cleanName
        const typedClean = modalBasePath.trim().replace(/[\\/]+$/, "");
        const parentBase =
          typedClean.toLowerCase().endsWith(`\\${cleanName.toLowerCase()}`)
            ? typedClean.slice(0, -(cleanName.length + 1)) || `${typedClean.slice(0, 2)}\\`
            : typedClean || "D:\\";

        const normalizedParent = /^[a-zA-Z]:$/.test(parentBase) ? `${parentBase}\\` : parentBase;
        const nextStack: DirCrumb[] = [{ name: cleanName, handle }];

        setRootBasePath(normalizedParent);
        setDirStack(nextStack);
        setModalBasePath(buildWindowsPath(normalizedParent, nextStack));
      }

      setSelectedExeFile(null);
      setDirError("");
      setIsTypingPath(false);
    } catch {
      // El usuario canceló el selector
    }
  }

  async function navigateToTypedPath(rawInput: string) {
    const trimmed = rawInput.trim().replace(/^"+|"+$/g, "");
    if (!trimmed) return;

    // 1. Si escribió directamente un archivo .exe completo
    if (trimmed.toLowerCase().endsWith(".exe")) {
      const lastSlash = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
      const folderPart = lastSlash > 0 ? trimmed.slice(0, lastSlash) : trimmed;
      const exeName = lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed;
      setRootBasePath(folderPart);
      setModalBasePath(folderPart);
      setDirStack([]);
      setSelectedExeFile(exeName);
      setRegExePath(trimmed);
      setIsTypingPath(false);
      return;
    }

    // 2. Si todavía no hay carpeta raíz concedida por el navegador, abrir selector
    if (dirStack.length === 0) {
      setIsTypingPath(false);
      await handleChooseRootFolder();
      return;
    }

    // 3. Calcular ruta relativa respecto a la raíz concedida (rootBasePath + dirStack[0])
    const rootCrumb = dirStack[0];
    const rootOrigin = buildWindowsPath(rootBasePath, [rootCrumb]).replace(/[\\/]+$/, "");
    const targetClean = trimmed.replace(/[\\/]+$/, "");

    if (!targetClean.toLowerCase().startsWith(rootOrigin.toLowerCase())) {
      await handleChooseRootFolder();
      return;
    }

    const relative = targetClean.slice(rootOrigin.length).replace(/^[\\/]+/, "");
    const segments = relative ? relative.split(/[\\/]+/).filter(Boolean) : [];

    const nextStack: DirCrumb[] = [rootCrumb];
    let currentHandle = rootCrumb.handle;

    try {
      for (const seg of segments) {
        const subHandle = await currentHandle.getDirectoryHandle(seg);
        nextStack.push({ name: seg, handle: subHandle });
        currentHandle = subHandle;
      }
      setDirStack(nextStack);
      setModalBasePath(buildWindowsPath(rootBasePath, nextStack));
      setSelectedExeFile(null);
      setDirError("");
      setIsTypingPath(false);
      await refreshDirEntries(currentHandle);
    } catch {
      toast.info(
        uiText('Subfolder "{value1}" was not found inside the opened folder.', {
          value1: segments[segments.length - 1] || trimmed,
        })
      );
      resetExeExplorer(trimmed);
    }
  }

  function closeExeModalReturnToRegister() {
    setIsExeModalOpen(false);
    setShowRegisterModal(true);
  }

  async function detectClientSlicers() {
    setDetecting(true);
    setProtocolNotice(null);
    const detected: string[] = [];
    for (const s of SLICERS) {
      const ok = await probeProtocolUri(s.scheme);
      if (ok) detected.push(s.scheme);
    }
    saveInstalledList(detected);
    setDetecting(false);

    if (detected.length === 0) {
      setOpen(false);
      setProtocolNotice({
        type: "register",
        scheme: "orcaslicer",
        name: "OrcaSlicer",
      });
    }
  }

  function markSchemeAsInstalled(scheme: string) {
    const next = Array.from(new Set([...(installedSchemes ?? []), scheme]));
    saveInstalledList(next);
  }

  async function handleRegisterPortable() {
    const trimmed = regExePath.trim().replace(/^"+|"+$/g, "");
    if (!trimmed || (!trimmed.includes("\\") && !trimmed.includes("/"))) {
      toast.error(uiText("Enter the full path to the executable (.exe)."));
      return;
    }

    const slicerMeta = SLICERS.find((s) => s.scheme === regScheme);
    const slicerName = slicerMeta?.name || regScheme;
    saveExePath(regScheme, trimmed);
    markSchemeAsInstalled(regScheme);

    const hasProtocol = await probeProtocolUri(regScheme);
    if (!hasProtocol) {
      setShowRegisterModal(true);
      setProtocolNotice({
        type: "register",
        scheme: regScheme,
        name: slicerName,
        exePath: trimmed,
      });
    } else {
      setProtocolNotice(null);
      setShowRegisterModal(false);
      toast.info(uiText("{value1} registered and ready to use.", { value1: slicerName }));
    }
  }

  function handleRemoveSlicer(slicer: Slicer) {
    const next = (installedSchemes ?? []).filter((s) => s !== slicer.scheme);
    saveInstalledList(next);
    setOpen(false);
    setShowRegisterModal(false);
    setProtocolNotice({
      type: "unregister",
      scheme: slicer.scheme,
      name: slicer.name,
    });
  }

  const iconSize = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const chevronSize = size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3";

  // Filtrar por formato compatible y, si ya hay detección, mostrar SOLO los instalados
  const formatCompatibleSlicers = SLICERS.filter((s) => s.types.has(fileType));
  const slicers =
    installedSchemes !== null
      ? formatCompatibleSlicers.filter((s) => installedSchemes.includes(s.scheme))
      : [];

  slicers.sort((a, b) => Number(b.scheme === preferred) - Number(a.scheme === preferred));

  async function download() {
    setOpen(false);
    try {
      await downloadAuthenticatedFile(`/api/v1/files/${fileId}/download`);
    } catch {
      toast.error(uiText("The file could not be downloaded. Try again from this Artifact."));
    }
  }

  function launch(scheme: string, fileUrl: string) {
    try {
      // Si el navegador pierde el foco al lanzar el protocolo, confirmamos que está instalado
      const onBlur = () => {
        markSchemeAsInstalled(scheme);
        window.removeEventListener("blur", onBlur);
      };
      window.addEventListener("blur", onBlur);
      setTimeout(() => window.removeEventListener("blur", onBlur), 2000);

      window.location.assign(slicerHref(scheme, fileUrl));
      toast.info(
        uiText("Slicer launch requested. If it does not open, download the file instead.")
      );
    } catch {
      toast.error(uiText("The slicer protocol could not be launched. Download the file instead."));
    }
  }

  async function openInSlicer(slicer: Slicer, acknowledgedReport?: string) {
    const { scheme, project, name } = slicer;
    setOpen(false);
    const session = getSessionVersion();
    const notice = `slicer-conversion:${fileId}`;

    let outcome;
    try {
      outcome = await slicerLink(fileId, project, {
        acknowledgedReport,
        onPreparing: () =>
          toast.progress(uiText("Preparing this project for {value1}…", { value1: name }), notice),
      });
    } catch {
      if (getSessionVersion() === session)
        toast.error(
          uiText("Could not prepare the slicer download. You can still download this Artifact.")
        );
      return;
    } finally {
      toast.dismiss(notice);
    }
    if (getSessionVersion() !== session) return;
    if (!outcome.ready) {
      toast.error(outcome.message);
      return;
    }
    if ("review" in outcome) {
      setReview({ fileId, slicer, conversion: outcome.review, session });
      return;
    }
    if (preferenceKey) localStorage.setItem(preferenceKey, scheme);
    setPreference({ key: preferenceKey, scheme });
    const fileUrl = `${window.location.origin}${outcome.link.url}`;
    if (outcome.waitedMs > LAUNCH_WINDOW_MS) {
      toast.successAction(
        uiText("Project ready for {value1}", { value1: name }),
        uiText("Open in {value1}", { value1: name }),
        () => launch(scheme, fileUrl),
        `${notice}:ready`
      );
      return;
    }
    launch(scheme, fileUrl);
  }

  return (
    <>
      {review?.fileId === fileId && (
        <ConversionReviewDialog
          key={review.conversion.digest}
          review={review.conversion}
          actionLabel={uiText("Open in {value1}", { value1: review.slicer.name })}
          onClose={() => setReview(null)}
          onConfirm={() => {
            setReview(null);
            if (getSessionVersion() === review.session)
              void openInSlicer(review.slicer, review.conversion.digest);
          }}
        />
      )}

      <DropdownMenu
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen && installedSchemes === null && !detecting) {
            void detectClientSlicers();
          }
        }}
        portal
        align="end"
        role="menu"
        aria-label={uiText("Open in slicer")}
        trigger={
          primary || outline ? (
            <Button
              type="button"
              variant={outline ? "outline" : "default"}
              size={outline && size === "sm" ? "sm" : undefined}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {uiText("Open in slicer")}
              <ChevronDown className="h-3.5 w-3.5 ml-1" />
            </Button>
          ) : (
            <button
              type="button"
              data-menu-trigger
              onClick={() => setOpen((o) => !o)}
              title={uiText("Open in slicer")}
              aria-label={uiText("Open in slicer")}
              aria-haspopup="menu"
              aria-expanded={open}
              className="inline-flex items-center gap-0.5 text-on-surface-variant hover:text-primary p-2 rounded hover:bg-surface-container-high transition-colors"
            >
              <ExternalLink className={iconSize} />
              {showLabel && <span className="text-xs ml-1">{uiText("Open in slicer")}</span>}
              <ChevronDown className={chevronSize} />
            </button>
          )
        }
        contentClassName="w-60 border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
      >
        {slicers.length > 0 && (
          <p className="px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground">
            {uiText(
              "Opening requires a registered slicer protocol and an address and certificate the slicer accepts."
            )}
            {fileType === "3mf" && ` ${uiText("Opens the whole project, including all plates.")}`}
          </p>
        )}

        {slicers.map((slicer) => (
          <div
            key={slicer.scheme}
            className="flex items-center justify-between gap-1 rounded hover:bg-popover-hover"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void openInSlicer(slicer)}
              className="flex-1 px-2.5 py-1.5 text-left text-sm outline-none transition-colors truncate"
            >
              {slicer.name}
              {slicer.scheme === preferred && (
                <span className="text-xs text-muted-foreground">{uiText(" (preferred)")}</span>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRemoveSlicer(slicer);
              }}
              title={uiText("Remove {value1} from PrintStash", { value1: slicer.name })}
              aria-label={uiText("Remove {value1} from PrintStash", { value1: slicer.name })}
              className="shrink-0 mr-1 p-1 rounded border border-red-500/30 bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}

        {ORCA_TYPES.has(fileType) && fileType !== "gcode" && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setHasSliced(false);
              setIsWebSlicerOpen(true);
            }}
            className="block w-full rounded px-2.5 py-1.5 text-left text-sm font-medium text-emerald-600 dark:text-emerald-400 hover:bg-popover-hover focus-visible:bg-popover-hover outline-none transition-colors"
          >
            OrcaSlicer Web
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          onClick={() => void download()}
          className="block w-full rounded px-2.5 py-1.5 text-left text-sm hover:bg-popover-hover focus-visible:bg-popover-hover outline-none transition-colors"
        >
          {uiText("Download original file")}
        </button>

        {formatCompatibleSlicers.length > 0 && (
          <div className="mt-1 border-t border-border/60 pt-1">
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                role="menuitem"
                disabled={detecting}
                onClick={() => void detectClientSlicers()}
                className="min-w-0 flex-1 flex items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] text-muted-foreground hover:text-foreground hover:bg-popover-hover outline-none transition-colors"
              >
                <RefreshCw className={`h-3 w-3 shrink-0 ${detecting ? "animate-spin" : ""}`} />
                <span className="truncate">
                  {detecting
                    ? uiText("Detecting slicers...")
                    : installedSchemes !== null
                    ? uiText("Re-detect local slicers")
                    : uiText("Detect installed slicers")}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRegExePath(getSavedExePath(regScheme));
                  setProtocolNotice(null);
                  setOpen(false);
                  setShowRegisterModal(true);
                }}
                title={uiText("Register slicer")}
                aria-label={uiText("Register slicer")}
                className="shrink-0 inline-flex items-center justify-center p-1.5 rounded border border-border bg-muted/50 text-foreground hover:bg-muted transition-colors"
              >
                <Wrench className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </DropdownMenu>

      {/* Modal centrado para registrar laminador y avisos de .reg (amarillo / rojo) */}
      {(showRegisterModal || protocolNotice) && !isExeModalOpen && (
        <div
          onClick={() => {
            setShowRegisterModal(false);
            setProtocolNotice(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-lg border border-border bg-background text-foreground shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between border-b border-border bg-muted/60 px-3.5 py-2.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Wrench className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>{uiText("Register slicer")}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowRegisterModal(false);
                  setProtocolNotice(null);
                }}
                className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-3">
              {showRegisterModal && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      {uiText("Slicer type")}
                    </label>
                    <select
                      value={regScheme}
                      onChange={(e) => {
                        const nextScheme = e.target.value;
                        setRegScheme(nextScheme);
                        setRegExePath(getSavedExePath(nextScheme));
                      }}
                      className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                    >
                      <option value="orcaslicer">OrcaSlicer</option>
                      <option value="bambustudio">Bambu Studio</option>
                      <option value="prusaslicer">PrusaSlicer</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      {uiText("Executable path (.exe)")}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="D:\Apps\OrcaSlicer\orca-slicer.exe"
                        value={regExePath}
                        onChange={(e) => setRegExePath(e.target.value)}
                        className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const initialDrive = /^[a-zA-Z]:\\/.test(regExePath)
                            ? regExePath.slice(0, 3)
                            : "D:\\";
                          resetExeExplorer(initialDrive);
                          setIsExeModalOpen(true);
                        }}
                        title={uiText("Select executable")}
                        className="shrink-0 p-1.5 rounded border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <FolderOpen className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowRegisterModal(false);
                        setProtocolNotice(null);
                      }}
                      className="rounded border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
                    >
                      {uiText("Cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRegisterPortable()}
                      className="rounded bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-medium transition-colors"
                    >
                      {uiText("Register slicer")}
                    </button>
                  </div>
                </>
              )}

              {protocolNotice && (
                <div
                  className={`p-3 rounded-md border text-xs space-y-2 ${
                    protocolNotice.type === "register"
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                      : "border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-300"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <Info className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      {protocolNotice.type === "register" ? (
                        <>
                          <p className="font-semibold">
                            {uiText("Protocol {value1}:// not registered", {
                              value1: protocolNotice.scheme,
                            })}
                          </p>
                          <p className="leading-relaxed">
                            {uiText(
                              "For Windows to launch the portable slicer, download the .reg file and double-click it to add it to the Registry:"
                            )}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold">
                            {uiText("{value1} removed from PrintStash", {
                              value1: protocolNotice.name,
                            })}
                          </p>
                          <p className="leading-relaxed">
                            {uiText(
                              "If you also want to remove the {value1}:// protocol from the Windows Registry, download and run this .reg file:",
                              { value1: protocolNotice.scheme }
                            )}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        downloadWindowsRegFile(
                          protocolNotice.type,
                          protocolNotice.scheme,
                          protocolNotice.exePath || getSavedExePath(protocolNotice.scheme)
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium bg-background border border-border hover:bg-muted text-foreground transition-colors"
                    >
                      <Download className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      {uiText("Download {value1}", {
                        value1: `${
                          protocolNotice.type === "register" ? "registrar" : "eliminar"
                        }_${protocolNotice.scheme}.reg`,
                      })}
                    </button>

                    <button
                      type="button"
                      onClick={() => setProtocolNotice(null)}
                      className="rounded px-2 py-1 text-xs opacity-75 hover:opacity-100"
                    >
                      {uiText("Cancel")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal explorador de carpetas y ejecutables (.exe) */}
      {isExeModalOpen && (
        <div
          onClick={() => closeExeModalReturnToRegister()}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-lg border border-border bg-background text-foreground shadow-2xl overflow-hidden text-xs"
          >
            {/* Cabecera estilo ventana */}
            <div className="flex items-center justify-between border-b border-border bg-muted/60 px-3 py-2">
              <div className="flex items-center gap-2 font-semibold">
                <FolderOpen className="h-4 w-4 text-amber-500" />
                <span>{uiText("Select executable")}</span>
              </div>
              <button
                type="button"
                onClick={() => closeExeModalReturnToRegister()}
                className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {/* Barra de ruta base con leyenda superior y nota informativa inferior + selector de unidad + botón explorar raíz */}
            <div className="border-b border-border bg-muted/20 p-2 space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <label className="text-[10px] font-medium text-muted-foreground">
                  {uiText("Path from...")}
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <HardDrive className="h-4 w-4 shrink-0 text-muted-foreground" />
                <select
                  value={modalBasePath.slice(0, 3).toUpperCase()}
                  onChange={(e) => {
                    resetExeExplorer(e.target.value);
                  }}
                  className="rounded border border-border bg-background px-1.5 py-1 font-mono text-[11px]"
                >
                  <option value="C:\">C:\</option>
                  <option value="D:\">D:\</option>
                  <option value="E:\">E:\</option>
                  <option value="F:\">F:\</option>
                </select>
                <input
                  type="text"
                  value={modalBasePath}
                  onChange={(e) => {
                    setModalBasePath(e.target.value);
                    setIsTypingPath(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void navigateToTypedPath(modalBasePath);
                    }
                  }}
                  placeholder="D:\Apps"
                  className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => void handleChooseRootFolder()}
                  className="shrink-0 inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] font-medium hover:bg-muted transition-colors"
                >
                  <Folder className="h-3.5 w-3.5 text-amber-500" />
                  <span>{uiText("Browse folder...")}</span>
                </button>
              </div>

              <p className="text-[10px] leading-snug text-muted-foreground px-0.5">
                {uiText(
                  "Note: Select Unit before. Browsers block browsing system folders like C:\\ or C:\\Program Files. For those paths, type the full .exe path above and click Select."
                )}
              </p>
            </div>

            {/* Migas de pan para navegar entre subcarpetas y subir de nivel */}
            {dirStack.length > 0 && (
              <div
                className={`flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 px-2.5 py-1.5 font-mono text-[11px] transition-opacity ${
                  isTypingPath ? "opacity-40 pointer-events-none" : ""
                }`}
              >
                <button
                  type="button"
                  disabled={dirStack.length < 2}
                  onClick={() => {
                    if (dirStack.length > 1) {
                      const nextStack = dirStack.slice(0, dirStack.length - 1);
                      setDirStack(nextStack);
                      setModalBasePath(buildWindowsPath(rootBasePath, nextStack));
                      setSelectedExeFile(null);
                    }
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                {dirStack.map((crumb, idx) => (
                  <span key={`${crumb.name}-${idx}`} className="inline-flex items-center gap-1">
                    {idx > 0 && <span className="text-muted-foreground">\</span>}
                    <button
                      type="button"
                      onClick={() => {
                        const nextStack = dirStack.slice(0, idx + 1);
                        setDirStack(nextStack);
                        setModalBasePath(buildWindowsPath(rootBasePath, nextStack));
                        setSelectedExeFile(null);
                      }}
                      className="text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      {crumb.name || rootBasePath.replace(/[\\/]+$/, "")}
                    </button>
                  </span>
                ))}
              </div>
            )}


            {/* Lista única de carpetas y ejecutables (.exe) */}
            <div
              className={`h-[220px] overflow-y-auto p-2 space-y-0.5 transition-opacity ${
                isTypingPath ? "opacity-40 pointer-events-none select-none bg-muted/30" : ""
              }`}
            >
              {!dirStack.length && (
                <div className="flex h-full items-center justify-center text-center text-muted-foreground">
                  {uiText("Browse folder...")}
                </div>
              )}

              {dirError && (
                <div className="p-2 text-center text-red-600 dark:text-red-400">{dirError}</div>
              )}

              {dirStack.length > 0 && dirEntries.length === 0 && !dirError && (
                <div className="flex h-full items-center justify-center text-center text-muted-foreground">
                  {uiText("No .exe files were found inside {value1}.", {
                    value1: currentDirCrumb?.name || "",
                  })}
                </div>
              )}

              {dirEntries.map((entry) => {
                const isDir = entry.kind === "directory";
                const isSelected = !isDir && selectedExeFile === entry.name;

                return (
                  <button
                    key={entry.name}
                    type="button"
                    onClick={() => {
                      if (isDir) {
                        const nextStack = [
                          ...dirStack,
                          {
                            name: entry.name,
                            handle: entry.handle as FileSystemDirectoryHandle,
                          },
                        ];
                        setDirStack(nextStack);
                        setModalBasePath(buildWindowsPath(rootBasePath, nextStack));
                        setSelectedExeFile(null);
                      } else {
                        setSelectedExeFile(entry.name);
                      }
                    }}
                    onDoubleClick={() => {
                      if (!isDir) {
                        const resolved = buildWindowsPath(rootBasePath, dirStack, entry.name);
                        setSelectedExeFile(entry.name);
                        setRegExePath(resolved);
                        closeExeModalReturnToRegister();
                      }
                    }}
                    className={`w-full flex items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? "bg-emerald-600 text-white font-medium"
                        : "hover:bg-muted text-foreground"
                    }`}
                  >
                    {isDir ? (
                      <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                    ) : (
                      <FileCode2
                        className={`h-4 w-4 shrink-0 ${
                          isSelected ? "text-white" : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      />
                    )}
                    <span className="truncate font-mono">{entry.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Pie con ruta resultante en tiempo real y botones Cancelar / Seleccionar */}
            <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/40 px-3 py-2">
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {modalFullPath}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => closeExeModalReturnToRegister()}
                  className="rounded border border-border bg-background px-2.5 py-1 text-[11px] hover:bg-muted"
                >
                  {uiText("Cancel")}
                </button>
                <button
                  type="button"
                  disabled={!selectedExeFile && !modalFullPath.toLowerCase().endsWith(".exe")}
                  onClick={() => {
                    if (selectedExeFile || modalFullPath.toLowerCase().endsWith(".exe")) {
                      setRegExePath(modalFullPath);
                      closeExeModalReturnToRegister();
                    }
                  }}
                  className="rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white px-3 py-1 text-[11px] font-medium"
                >
                  {uiText("Select")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isWebSlicerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-3">
          <div
            className={`bg-white dark:bg-gray-900 rounded-lg shadow-xl relative transition-all duration-200 flex flex-col ${
              hasSliced
                ? "w-[94vw] max-w-[94vw] h-[94vh] max-h-[94vh] overflow-y-auto lg:overflow-hidden"
                : "max-w-3xl w-full max-h-[94vh] overflow-y-auto"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setIsWebSlicerOpen(false);
                setHasSliced(false);
              }}
              className="absolute top-3 right-3 z-20 text-gray-500 hover:text-gray-800 dark:hover:text-white font-bold px-2 py-1"
            >
              ✕
            </button>
            <SlicerDrawer
              fileId={fileId}
              onSliceComplete={() => setHasSliced(true)}
            />
          </div>
        </div>
      )}

    </>
  );
}
