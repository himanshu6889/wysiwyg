/**
 * ImageNode — Lexical decorator node with Word-style image controls:
 *  • 8-handle resize (corners lock aspect ratio)
 *  • Word-style Layout Options panel (wrap modes: inline, float-left, center, float-right)
 *  • Rotate ±90°
 *  • Drag to reposition in Center mode (transform offset)
 *  • Delete button + Backspace / Delete key support
 *
 * FIXES in this version:
 *  1. Center wrap mode now actually centers the image (display:block on host span, text-align:center).
 *  2. Drag-to-reposition re-implemented for Center mode — updates offsetX/offsetY which are
 *     applied as a CSS transform on the inner React container span.
 *  3. Dead 'front'/'behind' code removed from exportDOM & _applyContainerStyles.
 *  4. Backspace / Delete key deletes the image when it is visually selected, using a
 *     document-level keydown capture listener (works even when the editor caret isn't on the node).
 */

import type {
  DOMConversionMap,
  DOMExportOutput,
  EditorConfig,
  LexicalNode,
  NodeKey,
  SerializedLexicalNode,
  Spread,
} from 'lexical';
import {$getNodeByKey, DecoratorNode} from 'lexical';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {JSX, useEffect, useLayoutEffect, useRef, useState} from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────

export type WrapMode = 'inline' | 'float-left' | 'float-right' | 'center';

export type SerializedImageNode = Spread<
  {
    src: string;
    altText: string;
    width?: number;
    height?: number;
    rotation: number;
    wrapMode: WrapMode;
    offsetX: number;
    offsetY: number;
  },
  SerializedLexicalNode
>;

// ─── Resize handles ───────────────────────────────────────────────────────────

type HandleDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
const ALL_HANDLES: HandleDir[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

const HANDLE_POS: Record<HandleDir, React.CSSProperties> = {
  n:  {top: -5,    left: '50%', transform: 'translateX(-50%)', cursor: 'n-resize'},
  ne: {top: -5,    right: -5,                                  cursor: 'ne-resize'},
  e:  {top: '50%', right: -5,   transform: 'translateY(-50%)', cursor: 'e-resize'},
  se: {bottom: -5, right: -5,                                  cursor: 'se-resize'},
  s:  {bottom: -5, left: '50%', transform: 'translateX(-50%)', cursor: 's-resize'},
  sw: {bottom: -5, left: -5,                                   cursor: 'sw-resize'},
  w:  {top: '50%', left: -5,    transform: 'translateY(-50%)', cursor: 'w-resize'},
  nw: {top: -5,    left: -5,                                   cursor: 'nw-resize'},
};

// ─── Layout panel wrap-mode definitions ──────────────────────────────────────

const INLINE_MODE: {mode: WrapMode; title: string; svg: JSX.Element} = {
  mode: 'inline',
  title: 'In Line with Text',
  svg: (
    <svg width="42" height="34" viewBox="0 0 42 34" fill="none">
      <rect x="1" y="1" width="40" height="32" rx="3" fill="#e8f0fe" stroke="#4285f4" strokeWidth="1.5"/>
      <rect x="5"  y="6"  width="32" height="3" rx="1" fill="#4285f4" opacity=".3"/>
      <rect x="5"  y="11" width="14" height="11" rx="1" fill="#4285f4"/>
      <rect x="21" y="11" width="16" height="3"  rx="1" fill="#4285f4" opacity=".3"/>
      <rect x="21" y="16" width="16" height="3"  rx="1" fill="#4285f4" opacity=".3"/>
      <rect x="5"  y="24" width="32" height="3"  rx="1" fill="#4285f4" opacity=".3"/>
    </svg>
  ),
};

const WRAP_MODES: {mode: WrapMode; title: string; label: string; svg: JSX.Element}[] = [
  {
    mode: 'float-left',
    title: 'Wrap Text – Float Left',
    label: 'Float Left',
    svg: (
      <svg width="42" height="34" viewBox="0 0 42 34" fill="none">
        <rect x="1" y="1" width="40" height="32" rx="3" fill="white" stroke="#d1d5db" strokeWidth="1"/>
        <rect x="4"  y="4"  width="16" height="13" rx="1" fill="#9ca3af"/>
        <rect x="22" y="4"  width="16" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="22" y="9"  width="16" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="22" y="14" width="16" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="19" width="34" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="24" width="34" height="3"  rx="1" fill="#d1d5db"/>
      </svg>
    ),
  },
  {
    mode: 'center',
    title: 'Wrap Text – Center',
    label: 'Center',
    svg: (
      <svg width="42" height="34" viewBox="0 0 42 34" fill="none">
        <rect x="1" y="1" width="40" height="32" rx="3" fill="white" stroke="#d1d5db" strokeWidth="1"/>
        <rect x="13" y="8" width="16" height="13" rx="1" fill="#9ca3af"/>
        <rect x="4"  y="4"  width="34" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="24" width="34" height="3"  rx="1" fill="#d1d5db"/>
      </svg>
    ),
  },
  {
    mode: 'float-right',
    title: 'Wrap Text – Float Right',
    label: 'Float Right',
    svg: (
      <svg width="42" height="34" viewBox="0 0 42 34" fill="none">
        <rect x="1" y="1" width="40" height="32" rx="3" fill="white" stroke="#d1d5db" strokeWidth="1"/>
        <rect x="22" y="4"  width="16" height="13" rx="1" fill="#9ca3af"/>
        <rect x="4"  y="4"  width="16" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="9"  width="16" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="14" width="16" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="19" width="34" height="3"  rx="1" fill="#d1d5db"/>
        <rect x="4"  y="24" width="34" height="3"  rx="1" fill="#d1d5db"/>
      </svg>
    ),
  },
];

// ─── React component ──────────────────────────────────────────────────────────

interface ImageComponentProps {
  src: string;
  altText: string;
  width: number | undefined;
  height: number | undefined;
  rotation: number;
  wrapMode: WrapMode;
  offsetX: number;
  offsetY: number;
  nodeKey: NodeKey;
}

function ImageComponent({
  src, altText, width, height, rotation, wrapMode, offsetX, offsetY, nodeKey,
}: ImageComponentProps): JSX.Element {
  const [editor] = useLexicalComposerContext();
  const [isSelected, setIsSelected] = useState(false);
  const [showPanel, setShowPanel]   = useState(false);
  const [panelFlip, setPanelFlip]   = useState(false);
  const [miniShift, setMiniShift]   = useState(0);

  const containerRef = useRef<HTMLSpanElement>(null);
  const panelRef     = useRef<HTMLDivElement>(null);
  const miniRef      = useRef<HTMLSpanElement>(null);

  // ── Center mode is the draggable one ─────────────────────────────────────
  const isDraggable = true; // drag is available in every wrap mode

  // Used to detect double-click (two pointerdowns within 400 ms)
  const lastClickTimeRef = useRef(0);

  // ── Deselect on outside click ─────────────────────────────────────────────
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setIsSelected(false);
        setShowPanel(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => { if (!isSelected) setShowPanel(false); }, [isSelected]);

  // ── Backspace / Delete key removes the image when selected ───────────────
  // Uses a capture-phase listener so it fires before the editor's own handler.
  useEffect(() => {
    if (!isSelected) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        // Don't intercept if focus is inside a real input / textarea
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          (active instanceof HTMLElement && active.isContentEditable && active !== containerRef.current?.closest('[contenteditable]'))
        ) return;
        e.preventDefault();
        editor.update(() => { $getNodeByKey(nodeKey)?.remove(); });
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [editor, isSelected, nodeKey]);

  // ── Clamp mini toolbar horizontally within editor ─────────────────────────
  useLayoutEffect(() => {
    if (!isSelected) { setMiniShift(0); return; }
    const id = requestAnimationFrame(() => {
      const mini = miniRef.current;
      const cont = containerRef.current;
      if (!mini || !cont) return;
      const mRect = mini.getBoundingClientRect();
      const host  = (cont.closest('[contenteditable="true"]') as HTMLElement | null)
                 ?? (cont.offsetParent as HTMLElement | null);
      if (!host) return;
      const hRect = host.getBoundingClientRect();
      let shift = 0;
      if (mRect.right > hRect.right - 8) shift = hRect.right - 8 - mRect.right;
      if (mRect.left  < hRect.left  + 8) shift = hRect.left  + 8 - mRect.left;
      setMiniShift(shift);
    });
    return () => cancelAnimationFrame(id);
  }, [isSelected]);

  // ── Flip layout panel to the left if it would overflow the editor right edge
  useLayoutEffect(() => {
    if (!showPanel || !panelRef.current || !containerRef.current) return;
    const id = requestAnimationFrame(() => {
      const panel = panelRef.current;
      const cont  = containerRef.current;
      if (!panel || !cont) return;
      const pRect = panel.getBoundingClientRect();
      const host  = (cont.closest('[contenteditable="true"]') as HTMLElement | null)
                 ?? (cont.offsetParent as HTMLElement | null);
      if (!host) return;
      setPanelFlip(pRect.right > host.getBoundingClientRect().right - 4);
    });
    return () => cancelAnimationFrame(id);
  }, [showPanel]);

  // ── Patch helpers ─────────────────────────────────────────────────────────
  type Patches = Partial<{
    __width: number; __height: number; __rotation: number;
    __wrapMode: WrapMode; __offsetX: number; __offsetY: number;
  }>;
  const patch = (patches: Patches) => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isImageNode(node)) Object.assign(node.getWritable(), patches);
    });
  };

  // ── Resize ────────────────────────────────────────────────────────────────
  const startResize = (e: React.MouseEvent, dir: HandleDir) => {
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX, startY = e.clientY;
    const startW = width  ?? containerRef.current?.offsetWidth  ?? 300;
    const startH = height ?? containerRef.current?.offsetHeight ?? 200;
    const ratio  = startW / startH;
    const isCorner = dir.length === 2;
    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      let newW = startW, newH = startH;
      if (dir.includes('e')) newW = Math.max(40, startW + dx);
      if (dir.includes('w')) newW = Math.max(40, startW - dx);
      if (dir.includes('s')) newH = Math.max(40, startH + dy);
      if (dir.includes('n')) newH = Math.max(40, startH - dy);
      if (isCorner) {
        if (dir.includes('e') || dir.includes('w')) newH = Math.round(newW / ratio);
        else newW = Math.round(newH * ratio);
      }
      patch({__width: Math.round(newW), __height: Math.round(newH)});
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ── Delete (toolbar button) ───────────────────────────────────────────────
  const deleteImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    editor.update(() => { $getNodeByKey(nodeKey)?.remove(); });
  };

  // ── Drag to reposition (Center mode only) ────────────────────────────────
  // First click selects; once selected, pointerdown on the image starts a drag.
  // The drag updates __offsetX / __offsetY which are applied as a CSS transform
  // on the inner container span, shifting the image from its centered position.
  const startDrag = (e: React.MouseEvent) => {
    if (!isDraggable) return;
    e.preventDefault(); e.stopPropagation();
    const startX   = e.clientX, startY   = e.clientY;
    const startOX  = offsetX,   startOY  = offsetY;

    // Clamp helper — keep image inside the editor's content area
    const host = containerRef.current?.closest('[contenteditable="true"]') as HTMLElement | null;

    const onMove = (ev: MouseEvent) => {
      let newOX = Math.round(startOX + ev.clientX - startX);
      let newOY = Math.round(startOY + ev.clientY - startY);

      if (host && containerRef.current) {
        const hRect = host.getBoundingClientRect();
        const cRect = containerRef.current.getBoundingClientRect();
        // Horizontal clamp
        const minX = Math.round(hRect.left - cRect.left + offsetX + 4);
        const maxX = Math.round(hRect.right - cRect.right + offsetX - 4);
        newOX = Math.min(maxX, Math.max(minX, newOX));
        // Vertical clamp — allow up to full scrollHeight
        const minY = Math.round(hRect.top - cRect.top + offsetY + 4);
        const maxY = Math.round(host.scrollHeight - (cRect.top - hRect.top) - cRect.height + offsetY - 4);
        newOY = Math.max(minY, Math.min(maxY, newOY));
      }

      patch({__offsetX: newOX, __offsetY: newOY});
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ── Compute transform for center mode drag offset ─────────────────────────
  // The host span handles display:block + text-align:center (see createDOM).
  // We apply the drag offset as a transform on the inner React span so the
  // image can be repositioned freely while still belonging to the text flow.
  const dragTransform =
    isDraggable && (offsetX !== 0 || offsetY !== 0)
      ? `translate(${offsetX}px, ${offsetY}px)`
      : undefined;

  return (
    <span
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-block',
        lineHeight: 0,
        cursor: isSelected && isDraggable ? 'move' : 'default',
        ...(dragTransform ? {transform: dragTransform} : {}),
      }}
      onPointerDown={(e) => {
        if (!isSelected) {
          // First click → select the image; record the time for double-click detection
          e.stopPropagation();
          setIsSelected(true);
          lastClickTimeRef.current = Date.now();
        } else if (isDraggable) {
          // Second click within 400 ms → double-click, start drag
          const now = Date.now();
          if (now - lastClickTimeRef.current < 400) {
            startDrag(e as unknown as React.MouseEvent);
          }
          lastClickTimeRef.current = now;
        }
      }}
    >
      {/* ── Image ── */}
      <img
        src={src} alt={altText} draggable={false}
        style={{
          display: 'block',
          width:  width  ? `${width}px`  : 'auto',
          height: height ? `${height}px` : 'auto',
          maxWidth: '100%',
          transform: `rotate(${rotation}deg)`,
          outline: isSelected ? '2px solid #3b82f6' : '2px solid transparent',
          outlineOffset: 2, borderRadius: 3,
          pointerEvents: 'none',
          transition: 'outline 0.1s',
          userSelect: 'none',
        }}
      />

      {/* ── Resize handles ── */}
      {isSelected && ALL_HANDLES.map((dir) => (
        <span
          key={dir}
          style={{
            position: 'absolute', width: 10, height: 10,
            background: '#3b82f6', border: '2px solid #fff',
            borderRadius: 2, zIndex: 20,
            boxShadow: '0 1px 3px rgba(0,0,0,.35)',
            ...HANDLE_POS[dir],
          }}
          onMouseDown={(e) => startResize(e, dir)}
        />
      ))}

      {/*
        ── Layout Options trigger button ──────────────────────────────────────
        Positioned INSIDE the image (top-right corner, inset 6px) so it stays
        visible even when the image is near the right edge of the editor.
      */}
      {isSelected && (
        <button
          title="Layout Options"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); setShowPanel(p => !p); setPanelFlip(false); }}
          style={{
            position: 'absolute',
            top: 6, right: 6,
            width: 26, height: 26,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: showPanel ? '#3b82f6' : 'rgba(255,255,255,0.92)',
            color: showPanel ? '#ffffff' : '#374151',
            border: `1px solid ${showPanel ? '#3b82f6' : 'rgba(209,213,219,0.8)'}`,
            borderRadius: 5, cursor: 'pointer',
            boxShadow: '0 1px 4px rgba(0,0,0,.2)',
            zIndex: 30, padding: 0,
            transition: 'background .15s, color .15s, border-color .15s',
            backdropFilter: 'blur(2px)',
          }}
        >
          {/* Word-style layout icon */}
          <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
            <rect x="1" y="1" width="6" height="8" rx="1"/>
            <rect x="9" y="1" width="6" height="2" rx="1" opacity=".55"/>
            <rect x="9" y="4.5" width="6" height="2" rx="1" opacity=".55"/>
            <rect x="9" y="8" width="6" height="2" rx="1" opacity=".55"/>
            <rect x="1" y="11" width="14" height="2" rx="1" opacity=".55"/>
            <rect x="1" y="14" width="9"  height="1.5" rx=".75" opacity=".55"/>
          </svg>
        </button>
      )}

      {/*
        ── Layout Options panel ───────────────────────────────────────────────
        Opens to the RIGHT of the image by default; flips to the LEFT when the
        image is near the right edge of the editor (panelFlip=true).
      */}
      {isSelected && showPanel && (
        <div
          ref={panelRef}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 0,
            ...(panelFlip
              ? {right: 'calc(100% + 8px)'}
              : {left: 'calc(100% + 8px)'}),
            width: 210,
            background: '#ffffff',
            border: '1px solid #d1d5db',
            borderRadius: 8,
            boxShadow: '0 6px 24px rgba(0,0,0,.15)',
            zIndex: 50,
            fontFamily: 'system-ui,-apple-system,sans-serif',
          }}
        >
          {/* Header */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '9px 12px 7px',
            borderBottom: '1px solid #f3f4f6',
          }}>
            <span style={{fontSize: 12, fontWeight: 600, color: '#111827', letterSpacing: '.01em'}}>
              Layout Options
            </span>
            <button
              onClick={(e) => { e.stopPropagation(); setShowPanel(false); }}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: '#9ca3af', fontSize: 15, padding: '0 1px',
                lineHeight: 1, borderRadius: 3, display: 'flex',
              }}
            >✕</button>
          </div>

          <div style={{padding: '9px 12px 12px'}}>

            {/* In Line with Text */}
            <p style={{
              fontSize: 10, fontWeight: 600, color: '#6b7280',
              margin: '0 0 7px', textTransform: 'uppercase', letterSpacing: '.05em',
            }}>
              In Line with Text
            </p>
            <div style={{marginBottom: 14}}>
              <button
                title={INLINE_MODE.title}
                onClick={(e) => {
                  e.stopPropagation();
                  patch({__wrapMode: 'inline', __offsetX: 0, __offsetY: 0});
                }}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
                  padding: '6px 8px 5px',
                  background: wrapMode === 'inline' ? '#eff6ff' : '#f9fafb',
                  border: 'none', borderRadius: 6, cursor: 'pointer',
                  outline: wrapMode === 'inline' ? '2px solid #3b82f6' : '2px solid transparent',
                  outlineOffset: 2, transition: 'outline .12s, background .12s',
                }}
              >
                {INLINE_MODE.svg}
                <span style={{fontSize: 9, color: '#6b7280', textAlign: 'center', lineHeight: 1.2}}>
                  In Line with Text
                </span>
              </button>
            </div>

            {/* With Text Wrapping */}
            <p style={{
              fontSize: 10, fontWeight: 600, color: '#6b7280',
              margin: '0 0 7px', textTransform: 'uppercase', letterSpacing: '.05em',
            }}>
              With Text Wrapping
            </p>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6}}>
              {WRAP_MODES.map(({mode, title, label, svg}) => (
                <button
                  key={mode}
                  title={title}
                  onClick={(e) => {
                    e.stopPropagation();
                    // Reset offset when switching to non-center modes
                    patch({
                      __wrapMode: mode,
                      __offsetX: 0,
                      __offsetY: 0,
                    });
                  }}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
                    padding: '6px 4px 5px',
                    background: wrapMode === mode ? '#eff6ff' : '#f9fafb',
                    border: 'none', borderRadius: 6, cursor: 'pointer',
                    outline: wrapMode === mode ? '2px solid #3b82f6' : '2px solid transparent',
                    outlineOffset: 2, transition: 'outline .12s, background .12s',
                  }}
                >
                  {svg}
                  <span style={{fontSize: 9, color: '#6b7280', textAlign: 'center', lineHeight: 1.2}}>
                    {label}
                  </span>
                </button>
              ))}
            </div>

            {/* Drag hint — shown for every mode */}
            <p style={{
              fontSize: 10, color: '#9ca3af', margin: '10px 0 0',
              textAlign: 'center', lineHeight: 1.4,
            }}>
              Click to select, then double-click to drag and reposition
            </p>
          </div>
        </div>
      )}

      {/* ── Mini bottom toolbar: Rotate Left | Rotate Right | Delete ── */}
      {isSelected && (
        <span
          ref={miniRef}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: '100%',
            left: '50%',
            transform: `translate(calc(-50% + ${miniShift}px), 8px)`,
            display: 'inline-flex', alignItems: 'center', gap: 2,
            background: '#111827',
            border: '1px solid rgba(255,255,255,.1)',
            borderRadius: 8,
            padding: '4px 6px',
            zIndex: 40,
            whiteSpace: 'nowrap',
            boxShadow: '0 6px 18px rgba(0,0,0,.4)',
          }}
        >
          {/* Rotate left */}
          <button
            title="Rotate 90° left"
            onClick={(e) => { e.stopPropagation(); patch({__rotation: ((rotation - 90) + 360) % 360}); }}
            style={miniBtnStyle}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M4.5 3.5A6 6 0 1 1 2.27 8H4a.5.5 0 0 0 0-1H1.5a.5.5 0 0 0-.5.5V10a.5.5 0 0 0 1 0V8.41A7 7 0 1 0 4.5 3.5z"/>
            </svg>
          </button>

          {/* Rotate right */}
          <button
            title="Rotate 90° right"
            onClick={(e) => { e.stopPropagation(); patch({__rotation: (rotation + 90) % 360}); }}
            style={miniBtnStyle}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style={{transform: 'scaleX(-1)'}}>
              <path d="M4.5 3.5A6 6 0 1 1 2.27 8H4a.5.5 0 0 0 0-1H1.5a.5.5 0 0 0-.5.5V10a.5.5 0 0 0 1 0V8.41A7 7 0 1 0 4.5 3.5z"/>
            </svg>
          </button>

          {/* Divider */}
          <span style={{width: 1, height: 16, background: 'rgba(255,255,255,.15)', margin: '0 3px'}} />

          {/* Delete */}
          <button
            title="Delete image (or press Backspace)"
            onClick={deleteImage}
            style={{...miniBtnStyle, color: '#f87171'}}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
              <path d="M5.5 1a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5V2H5.5V1zM4 2H2a.5.5 0 0 0 0 1h.5l.812 9.351A1.5 1.5 0 0 0 4.81 13.5h6.38a1.5 1.5 0 0 0 1.498-1.149L13.5 3H14a.5.5 0 0 0 0-1h-2V1.5A1.5 1.5 0 0 0 10.5 0h-5A1.5 1.5 0 0 0 4 1.5V2zm1 0h6v-.5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0-.5.5V2zm-.312 10.149L3.88 3h8.24l-.808 9.149a.5.5 0 0 1-.499.351H4.81a.5.5 0 0 1-.122-.351z"/>
            </svg>
          </button>

          {/* Drag hint (all modes) */}
          {isDraggable && (
            <>
              <span style={{width: 1, height: 16, background: 'rgba(255,255,255,.15)', margin: '0 3px'}} />
              <span style={{fontSize: 10, color: '#6b7280', padding: '0 2px', userSelect: 'none'}}>
                double-click to drag
              </span>
            </>
          )}
        </span>
      )}
    </span>
  );
}

// ─── Shared button styles ─────────────────────────────────────────────────────

const miniBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', color: '#9ca3af',
  border: 'none', borderRadius: 5,
  width: 26, height: 26, cursor: 'pointer',
};

// ─── Lexical node ─────────────────────────────────────────────────────────────

export class ImageNode extends DecoratorNode<JSX.Element> {
  __src: string;
  __altText: string;
  __width: number | undefined;
  __height: number | undefined;
  __rotation: number;
  __wrapMode: WrapMode;
  __offsetX: number;
  __offsetY: number;

  static getType(): string { return 'image'; }

  static clone(node: ImageNode): ImageNode {
    return new ImageNode(
      node.__src, node.__altText, node.__width, node.__height,
      node.__rotation, node.__wrapMode, node.__offsetX, node.__offsetY, node.__key,
    );
  }

  constructor(
    src: string, altText: string,
    width?: number, height?: number,
    rotation = 0, wrapMode: WrapMode = 'inline',
    offsetX = 0, offsetY = 0, key?: NodeKey,
  ) {
    super(key);
    this.__src = src; this.__altText = altText;
    this.__width = width; this.__height = height;
    this.__rotation = rotation; this.__wrapMode = wrapMode;
    this.__offsetX = offsetX; this.__offsetY = offsetY;
  }

  static importJSON(s: SerializedImageNode): ImageNode {
    return new ImageNode(
      s.src, s.altText, s.width, s.height,
      s.rotation ?? 0, s.wrapMode ?? 'inline', s.offsetX ?? 0, s.offsetY ?? 0,
    );
  }

  exportJSON(): SerializedImageNode {
    return {
      type: 'image', version: 1,
      src: this.__src, altText: this.__altText,
      width: this.__width, height: this.__height,
      rotation: this.__rotation, wrapMode: this.__wrapMode,
      offsetX: this.__offsetX, offsetY: this.__offsetY,
    };
  }

  static importDOM(): DOMConversionMap | null {
    return {
      img: () => ({
        conversion: (domNode) => {
          if (domNode instanceof HTMLImageElement)
            return {node: $createImageNode(domNode.src, domNode.alt)};
          return null;
        },
        priority: 0,
      }),
    };
  }

  exportDOM(): DOMExportOutput {
    const img = document.createElement('img');
    img.src = this.__src; img.alt = this.__altText;
    if (this.__width)  img.width  = this.__width;
    if (this.__height) img.height = this.__height;
    img.style.maxWidth = '100%';
    if (this.__rotation) img.style.transform = `rotate(${this.__rotation}deg)`;
    if (this.__wrapMode === 'float-left') {
      img.style.float = 'left'; img.style.marginRight = '12px'; img.style.marginBottom = '8px';
    } else if (this.__wrapMode === 'float-right') {
      img.style.float = 'right'; img.style.marginLeft = '12px'; img.style.marginBottom = '8px';
    } else if (this.__wrapMode === 'center') {
      img.style.display = 'block'; img.style.margin = '4px auto';
    }
    return {element: img};
  }

  /**
   * Apply layout-specific styles to the Lexical host span element.
   * Called from both createDOM (initial render) and updateDOM (on wrapMode change).
   *
   * CENTER: host span becomes display:block with text-align:center so the
   * inline-block React container naturally centres inside it.
   */
  _applyContainerStyles(el: HTMLElement): void {
    // Clear everything that any previous mode might have set
    el.style.float        = '';
    el.style.position     = '';
    el.style.zIndex       = '';
    el.style.left         = '';
    el.style.top          = '';
    el.style.marginRight  = '';
    el.style.marginLeft   = '';
    el.style.marginBottom = '';
    el.style.textAlign    = '';
    el.style.margin       = '';
    // Don't clear display here — handled per-mode below + in createDOM/updateDOM

    if (this.__wrapMode === 'float-left') {
      el.style.float         = 'left';
      el.style.marginRight   = '12px';
      el.style.marginBottom  = '8px';
    } else if (this.__wrapMode === 'float-right') {
      el.style.float         = 'right';
      el.style.marginLeft    = '12px';
      el.style.marginBottom  = '8px';
    } else if (this.__wrapMode === 'center') {
      // Override display to block so the image sits on its own line
      el.style.display    = 'block';
      el.style.textAlign  = 'center';
      el.style.margin     = '4px 0';
    }
    // 'inline': no extra styles needed — display:inline-block is set by createDOM/updateDOM
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const span = document.createElement('span');
    // Default display for inline / float modes; center overrides in _applyContainerStyles
    span.style.display = 'inline-block';
    this._applyContainerStyles(span);
    return span;
  }

  updateDOM(prevNode: ImageNode, dom: HTMLElement): boolean {
    const changed =
      prevNode.__wrapMode !== this.__wrapMode ||
      prevNode.__offsetX  !== this.__offsetX  ||
      prevNode.__offsetY  !== this.__offsetY;

    if (changed) {
      // Reset to inline-block first; _applyContainerStyles will override for center
      dom.style.cssText = 'display: inline-block;';
      this._applyContainerStyles(dom);
    }
    return false;
  }

  isInline(): false { return false; }

  decorate(): JSX.Element {
    return (
      <ImageComponent
        src={this.__src} altText={this.__altText}
        width={this.__width} height={this.__height}
        rotation={this.__rotation} wrapMode={this.__wrapMode}
        offsetX={this.__offsetX} offsetY={this.__offsetY}
        nodeKey={this.__key}
      />
    );
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function $createImageNode(src: string, altText = '', width?: number, height?: number): ImageNode {
  return new ImageNode(src, altText, width, height, 0, 'center');
}

export function $isImageNode(node: LexicalNode | null | undefined): node is ImageNode {
  return node instanceof ImageNode;
}
