/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {TabIndentationExtension} from '@lexical/extension';
import {HistoryExtension} from '@lexical/history';
import {$generateHtmlFromNodes} from '@lexical/html';
import {ListNode, ListItemNode} from '@lexical/list';
import {ListPlugin} from '@lexical/react/LexicalListPlugin';
import {ContentEditable} from '@lexical/react/LexicalContentEditable';
import {LexicalExtensionComposer} from '@lexical/react/LexicalExtensionComposer';
import {OnChangePlugin} from '@lexical/react/LexicalOnChangePlugin';
import {MarkdownShortcutPlugin} from '@lexical/react/LexicalMarkdownShortcutPlugin';
import {RichTextExtension} from '@lexical/rich-text';
import {ORDERED_LIST, UNORDERED_LIST} from '@lexical/markdown';
import {defineExtension} from 'lexical';

import {ImageNode} from './ImageNode';
import {ToolbarPlugin} from './plugins/ToolbarPlugin';

// ─── Markdown transformers ────────────────────────────────────────────────────
//
// ORDERED_LIST:   Typing "1. " at the start of a paragraph converts it to an
//                 ordered list.  After that, pressing Enter continues with 2., 3. …
//                 (handled by ListPlugin).
//
// UNORDERED_LIST: Typing "- " or "* " starts a bullet list the same way.
//
const LIST_TRANSFORMERS = [ORDERED_LIST, UNORDERED_LIST];

const theme = {
  heading: {
    h1: 'mb-2 text-3xl font-bold',
    h2: 'mb-2 text-2xl font-bold',
    h3: 'mb-1 text-xl font-semibold',
  },
  list: {
    // `select-text` ensures the browser allows click-drag text selection inside list items
    ul: 'my-2 ml-6 list-disc',
    ol: 'my-2 ml-6 list-decimal',
    listitem: 'my-0.5 select-text [list-style-position:inside]',
    nested: {
      listitem: 'list-none',
    },
  },
  paragraph: 'my-0',
  quote:
    'my-2 border-l-4 [border-left-style:solid] border-zinc-300 pl-4 italic text-zinc-500 dark:border-zinc-600 dark:text-zinc-400',
  text: {
    bold: 'font-bold',
    italic: 'italic',
    underline: 'underline',
    strikethrough: 'line-through',
    underlineStrikethrough: '[text-decoration-line:underline_line-through]',
  },
};

const landingHeroExtension = defineExtension({
  dependencies: [RichTextExtension, HistoryExtension, TabIndentationExtension],
  name: '@lexical/website/landing-hero-editor',
  namespace: '@lexical/website/landing-hero-editor',
  nodes: [ListNode, ListItemNode, ImageNode],
  theme,
});

interface EditorProps {
  /** Called on every content change with the current HTML string. */
  onUpdate?: (html: string) => void;
}

export default function Editor({onUpdate}: EditorProps) {
  return (
    <LexicalExtensionComposer
      extension={landingHeroExtension}
      contentEditable={null}>
      <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-solid border-black/10 dark:border-white/10 dark:bg-stone-800">
        <ToolbarPlugin />

        {/*
          IMPORTANT: `relative` on ContentEditable makes it the CSS containing
          block for all `position: absolute` image nodes (front / behind modes).
          This means images scroll correctly with the editor content, and their
          offsetX/offsetY are measured from the top-left of the editable area.
        */}
        <ContentEditable
          className="relative min-h-[320px] overflow-y-auto p-4 text-base leading-relaxed text-wrap outline-none"
          aria-label="Rich text editor"
          aria-placeholder="Enter some text..."
          placeholder={
            <div className="pointer-events-none absolute top-4 left-4 text-zinc-400 select-none">
              Enter some text...
            </div>
          }
        />
      </div>

      {/* Enable list behaviour (keyboard shortcuts, tab-indent nesting, etc.) */}
      <ListPlugin />

      {/*
        Auto-convert markdown-style list prefixes typed directly by the user:
          "1. "  →  ordered list   (and Enter continues with 2., 3. …)
          "- "   →  bullet list
          "* "   →  bullet list
      */}
      <MarkdownShortcutPlugin transformers={LIST_TRANSFORMERS} />

      {/* Fires onUpdate with the HTML string every time the editor state changes */}
      {onUpdate && (
        <OnChangePlugin
          onChange={(editorState, editor) => {
            editorState.read(() => {
              const html = $generateHtmlFromNodes(editor, null);
              onUpdate(html);
            });
          }}
        />
      )}
    </LexicalExtensionComposer>
  );
}
