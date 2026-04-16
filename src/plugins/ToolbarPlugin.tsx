/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListNode,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
} from '@lexical/rich-text';
import {$patchStyleText, $setBlocksType} from '@lexical/selection';
import {$findMatchingParent, $getNearestNodeOfType, mergeRegister} from '@lexical/utils';
import {
  $createParagraphNode,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $isTextNode,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  LexicalEditor,
  REDO_COMMAND,
  TextNode,
  UNDO_COMMAND,
} from 'lexical';
import React, {useCallback, useEffect, useRef, useState} from 'react';

import { $createImageNode } from "../ImageNode";

// ─── Constants ────────────────────────────────────────────────────────────────

const BLOCK_TYPES = [
  {label: 'Normal', value: 'paragraph'},
  {label: 'Heading 1', value: 'h1'},
  {label: 'Heading 2', value: 'h2'},
  {label: 'Heading 3', value: 'h3'},
  {label: 'Quote', value: 'quote'},
];

const FONT_SIZES = ['12', '14', '16', '18', '20', '24', '28', '32', '36', '48'];

const FONT_FAMILIES = [
  {label: 'Default', value: ''},
  {label: 'Arial', value: 'Arial'},
  {label: 'Courier New', value: 'Courier New'},
  {label: 'Georgia', value: 'Georgia'},
  {label: 'Times New Roman', value: 'Times New Roman'},
  {label: 'Trebuchet MS', value: 'Trebuchet MS'},
  {label: 'Verdana', value: 'Verdana'},
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatParagraph(editor: LexicalEditor) {
  editor.update(() => {
    const selection = $getSelection();
    $setBlocksType(selection, () => $createParagraphNode());
  });
}

function formatHeading(editor: LexicalEditor, headingTag: 'h1' | 'h2' | 'h3') {
  editor.update(() => {
    const selection = $getSelection();
    $setBlocksType(selection, () => $createHeadingNode(headingTag));
  });
}

function formatQuote(editor: LexicalEditor) {
  editor.update(() => {
    const selection = $getSelection();
    $setBlocksType(selection, () => $createQuoteNode());
  });
}

function applyBlockType(
  editor: LexicalEditor,
  type: string,
  currentBlockType: string,
) {
  if (type === 'paragraph') {
    formatParagraph(editor);
  } else if (type === 'quote') {
    formatQuote(editor);
  } else if (type === 'bullet') {
    if (currentBlockType === 'bullet') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    }
  } else if (type === 'number') {
    if (currentBlockType === 'number') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    }
  } else {
    formatHeading(editor, type as 'h1' | 'h2' | 'h3');
  }
}

function maskStyle(url: string): React.CSSProperties {
  return {
    WebkitMaskImage: `url('${url}')`,
    WebkitMaskPosition: 'center',
    WebkitMaskRepeat: 'no-repeat',
    WebkitMaskSize: 'contain',
    maskImage: `url('${url}')`,
    maskPosition: 'center',
    maskRepeat: 'no-repeat',
    maskSize: 'contain',
  };
}

function Divider() {
  return (
    <div className="mx-1 w-px self-stretch bg-zinc-200 dark:bg-zinc-600" />
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ToolbarPlugin() {
  const [editor] = useLexicalComposerContext();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // ── Pending inline styles ref (applied to next typed TextNode) ────────────
  // When the cursor is in an empty paragraph and user changes font size/family,
  // $patchStyleText has no TextNode to patch. We store the pending style here
  // and apply it via a MutationListener the moment a new TextNode is created.
  const pendingStylesRef = useRef<Record<string, string>>({});
  // Guard to prevent the style-application update from recursing.
  const applyingPendingRef = useRef(false);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [blockType, setBlockType] = useState('paragraph');
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [isStrikethrough, setIsStrikethrough] = useState(false);
  const [fontSize, setFontSize] = useState('16');
  const [fontFamily, setFontFamily] = useState('');

  // ── Toolbar state sync ────────────────────────────────────────────────────

  const $updateToolbar = useCallback(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;

    // Text format
    setIsBold(selection.hasFormat('bold'));
    setIsItalic(selection.hasFormat('italic'));
    setIsUnderline(selection.hasFormat('underline'));
    setIsStrikethrough(selection.hasFormat('strikethrough'));

    // Font styles — read from the anchor text node's inline style
    const anchorNode = selection.anchor.getNode();
    const rawStyle: string =
      typeof (anchorNode as any).getStyle === 'function'
        ? (anchorNode as any).getStyle()
        : '';

    // Only update font size from DOM if no pending size change is in-flight.
    // This prevents $updateToolbar from overwriting the optimistic dropdown value.
    if (!pendingStylesRef.current['font-size']) {
      const sizeMatch = rawStyle.match(/font-size:\s*(\d+)px/);
      setFontSize(sizeMatch ? sizeMatch[1] : '16');
    }

    if (!pendingStylesRef.current['font-family']) {
      const familyMatch = rawStyle.match(/font-family:\s*([^;]+)/);
      setFontFamily(familyMatch ? familyMatch[1].trim() : '');
    }

    // Block type — handle lists separately
    let topLevelElement = $findMatchingParent(anchorNode, (e) => {
      const parent = e.getParent();
      return parent !== null && $isRootOrShadowRoot(parent);
    });
    if (topLevelElement === null) {
      topLevelElement = anchorNode.getTopLevelElementOrThrow();
    }

    if ($isListNode(topLevelElement)) {
      const parentList = $getNearestNodeOfType<ListNode>(anchorNode, ListNode);
      const listType = parentList
        ? parentList.getListType()
        : topLevelElement.getListType();
      setBlockType(listType === 'bullet' ? 'bullet' : 'number');
    } else if ($isHeadingNode(topLevelElement)) {
      setBlockType(topLevelElement.getTag());
    } else {
      setBlockType(topLevelElement.getType());
    }
  }, []);

  useEffect(() => {
    return mergeRegister(
      editor.registerUpdateListener(({editorState}) => {
        editorState.read(() => {
          $updateToolbar();
        }, {editor});
      }),
      editor.registerCommand(
        CAN_UNDO_COMMAND,
        (payload) => {
          setCanUndo(payload);
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        CAN_REDO_COMMAND,
        (payload) => {
          setCanRedo(payload);
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
  }, [editor, $updateToolbar]);

  // ── Mutation listener: apply pending inline styles to new TextNodes ────────
  // Fires whenever TextNodes are created or updated. If there are pending styles
  // (set by applyFontSize / applyFontFamily when the selection was collapsed in
  // an empty paragraph), we inject them into the freshly created TextNode.
  useEffect(() => {
    return editor.registerMutationListener(TextNode, (mutatedNodes) => {
      const pending = pendingStylesRef.current;
      if (!Object.keys(pending).length || applyingPendingRef.current) return;

      applyingPendingRef.current = true;
      editor.update(
        () => {
          for (const [key] of mutatedNodes) {
            const node = $getNodeByKey(key);
            if (!$isTextNode(node)) continue;

            const currentStyle = (node as TextNode).getStyle();
            let newStyle = currentStyle;
            for (const [prop, val] of Object.entries(pending)) {
              // Only inject the style if it isn't already present on this node
              const escaped = prop.replace(/[-]/g, '\\$&');
              if (!new RegExp(escaped + '\\s*:').test(newStyle)) {
                newStyle += ` ${prop}: ${val};`;
              }
            }
            if (newStyle !== currentStyle) {
              (node as TextNode).setStyle(newStyle.trim());
            }
          }
        },
        {
          onUpdate: () => {
            applyingPendingRef.current = false;
            // Clear pending — they've been applied (or skipped) for this mutation.
            pendingStylesRef.current = {};
          },
        },
      );
    });
  }, [editor]);

  // ── Font size ─────────────────────────────────────────────────────────────

  const applyFontSize = (size: string) => {
    // 1. Update the dropdown immediately so it doesn't visually snap back.
    setFontSize(size);

    // 2. Store as pending so the mutation listener can pick it up if the
    //    cursor is in an empty paragraph (no TextNode to patch yet).
    pendingStylesRef.current['font-size'] = `${size}px`;

    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      $patchStyleText(selection, {'font-size': `${size}px`});
      // If text was selected, the style is already applied — no need to wait.
      if (!selection.isCollapsed()) {
        delete pendingStylesRef.current['font-size'];
      }
    });
  };

  // ── Font family ───────────────────────────────────────────────────────────

  const applyFontFamily = (family: string) => {
    setFontFamily(family);

    if (family) {
      pendingStylesRef.current['font-family'] = family;
    } else {
      delete pendingStylesRef.current['font-family'];
    }

    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      // Pass null to remove the property when resetting to Default
      $patchStyleText(selection, {'font-family': family || null});
      if (!selection.isCollapsed()) {
        delete pendingStylesRef.current['font-family'];
      }
    });
  };

  // ── Image insert ──────────────────────────────────────────────────────────

  const insertImageFromFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = reader.result as string;
      editor.update(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          const imageNode = $createImageNode(src, file.name);
          selection.insertNodes([imageNode]);

          // After inserting the block decorator, make sure there is a paragraph
          // after it and move the cursor there so the user can keep typing.
          const nextSibling = imageNode.getNextSibling();
          if (nextSibling) {
            // ElementNode (paragraph/heading/etc.) has selectStart()
            if (typeof (nextSibling as any).selectStart === 'function') {
              (nextSibling as any).selectStart();
            }
          } else {
            const para = $createParagraphNode();
            imageNode.insertAfter(para);
            para.selectStart();
          }
        }
      });
      // Re-focus the editor in case the file dialog stole focus.
      setTimeout(() => editor.focus(), 0);
    };
    reader.readAsDataURL(file);
  };

  // ── Styles ────────────────────────────────────────────────────────────────

  const btnBase =
    'group flex cursor-pointer items-center justify-center rounded-md border-0 p-1.5 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500';
  const btnInactive =
    'bg-transparent text-zinc-700 enabled:hover:bg-zinc-200 dark:text-zinc-200 dark:enabled:hover:bg-zinc-700';
  const btnActive =
    'bg-blue-500 text-white enabled:hover:bg-blue-600 dark:bg-blue-600 dark:enabled:hover:bg-blue-700';
  const iconBase =
    'flex h-[18px] w-[18px] shrink-0 bg-current group-hover:opacity-100';

  const selectCls =
    'cursor-pointer appearance-none rounded-md border border-solid border-transparent bg-transparent px-2 py-1 text-sm font-medium text-zinc-700 transition-colors duration-150 hover:bg-zinc-200 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-zinc-200 dark:hover:bg-zinc-700';

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div
      className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 overflow-x-auto border-b [border-bottom-style:solid] border-b-black/10 bg-zinc-50 px-2 py-1.5 md:justify-evenly dark:border-b-white/10 dark:bg-zinc-800"
      ref={toolbarRef}>

      {/* Block type */}
      <select
        className={selectCls}
        value={blockType}
        onChange={(e) => applyBlockType(editor, e.target.value, blockType)}
        aria-label="Block type"
        title="Style">
        {BLOCK_TYPES.map(({label, value}) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>

      <Divider />

      {/* Font family */}
      <select
        className={selectCls}
        value={fontFamily}
        onChange={(e) => applyFontFamily(e.target.value)}
        aria-label="Font family"
        title="Font">
        {FONT_FAMILIES.map(({label, value}) => (
          <option key={value} value={value} style={value ? {fontFamily: value} : undefined}>
            {label}
          </option>
        ))}
      </select>

      <Divider />

      {/* Font size */}
      <select
        className={selectCls}
        value={fontSize}
        onChange={(e) => applyFontSize(e.target.value)}
        aria-label="Font size"
        title="Font size">
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {s}px
          </option>
        ))}
      </select>

      <Divider />

      {/* Undo / Redo */}
      <button
        disabled={!canUndo}
        onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
        className={`${btnBase} ${btnInactive} mr-0.5`}
        aria-label="Undo"
        title="Undo (Ctrl + Z)">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/undo.svg')} />
      </button>
      <button
        disabled={!canRedo}
        onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
        className={`${btnBase} ${btnInactive}`}
        aria-label="Redo"
        title="Redo (Ctrl + Y)">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/redo.svg')} />
      </button>

      <Divider />

      {/* Bold / Italic / Underline / Strikethrough */}
      <button
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold')}
        className={`${btnBase} mr-0.5 ${isBold ? btnActive : btnInactive}`}
        aria-label="Format Bold"
        aria-pressed={isBold}
        title="Bold (Ctrl + B)">
        <i
          className={`${iconBase} ${isBold ? 'opacity-100' : 'opacity-70'}`}
          style={maskStyle('/img/bold.svg')}
        />
      </button>
      <button
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic')}
        className={`${btnBase} mr-0.5 ${isItalic ? btnActive : btnInactive}`}
        aria-label="Format Italics"
        aria-pressed={isItalic}
        title="Italics (Ctrl + I)">
        <i
          className={`${iconBase} ${isItalic ? 'opacity-100' : 'opacity-70'}`}
          style={maskStyle('/img/italic.svg')}
        />
      </button>
      <button
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'underline')}
        className={`${btnBase} mr-0.5 ${isUnderline ? btnActive : btnInactive}`}
        aria-label="Format Underline"
        aria-pressed={isUnderline}
        title="Underline (Ctrl + U)">
        <i
          className={`${iconBase} ${isUnderline ? 'opacity-100' : 'opacity-70'}`}
          style={maskStyle('/img/underline.svg')}
        />
      </button>
      <button
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'strikethrough')}
        className={`${btnBase} mr-0.5 ${isStrikethrough ? btnActive : btnInactive}`}
        aria-label="Format Strikethrough"
        aria-pressed={isStrikethrough}
        title="Strikethrough">
        <i
          className={`${iconBase} ${isStrikethrough ? 'opacity-100' : 'opacity-70'}`}
          style={maskStyle('/img/strikethrough.svg')}
        />
      </button>

      <Divider />

      {/* Lists */}
      <button
        onClick={() => applyBlockType(editor, 'bullet', blockType)}
        className={`${btnBase} mr-0.5 ${blockType === 'bullet' ? btnActive : btnInactive}`}
        aria-label="Bullet List"
        aria-pressed={blockType === 'bullet'}
        title="Bullets">
        <i
          className={`${iconBase} ${blockType === 'bullet' ? 'opacity-100' : 'opacity-70'}`}
          style={maskStyle('/img/unordered-list.svg')}
        />
      </button>
      <button
        onClick={() => applyBlockType(editor, 'number', blockType)}
        className={`${btnBase} ${blockType === 'number' ? btnActive : btnInactive}`}
        aria-label="Numbered List"
        aria-pressed={blockType === 'number'}
        title="Numbered List">
        <i
          className={`${iconBase} ${blockType === 'number' ? 'opacity-100' : 'opacity-70'}`}
          style={maskStyle('/img/ordered-list.svg')}
        />
      </button>

      <Divider />

      {/* Alignment */}
      <button
        onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'left')}
        className={`${btnBase} ${btnInactive} mr-0.5`}
        aria-label="Left Align"
        title="Left Align">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/text-align-start.svg')} />
      </button>
      <button
        onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'center')}
        className={`${btnBase} ${btnInactive} mr-0.5`}
        aria-label="Center Align"
        title="Center ">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/text-align-center.svg')} />
      </button>
      <button
        onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'right')}
        className={`${btnBase} ${btnInactive} mr-0.5`}
        aria-label="Right Align"
        title="Right Align">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/text-align-end.svg')} />
      </button>
      <button
        onClick={() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, 'justify')}
        className={`${btnBase} ${btnInactive} mr-0.5`}
        aria-label="Justify Align"
        title="Justify">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/text-align-justify.svg')} />
      </button>

      <Divider />

      {/* Image upload */}
      <button
        onClick={() => imageInputRef.current?.click()}
        className={`${btnBase} ${btnInactive}`}
        aria-label="Insert Image"
        title="Insert Image">
        <i className={`${iconBase} opacity-70`} style={maskStyle('/img/image-upload.svg')} />
      </button>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) insertImageFromFile(file);
          // reset so the same file can be re-selected
          e.target.value = '';
        }}
      />
    </div>
  );
}
