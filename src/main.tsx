/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
import './styles.css';

import React, {useState} from 'react';
import ReactDOM from 'react-dom/client';

import Editor from './Editor.tsx';
import {ThemeToggle} from './ThemeToggle.tsx';

function Blog() {
  // Receives the HTML content from the editor on every update
  const [blog, setBlog] = useState('');

  return (
    <div className="flex w-full max-w-6xl flex-col gap-4">
      {/* Editor — shown directly, no toggle needed */}
      <Editor
        onUpdate={(html) => {
          // onupdate → Blog = "<html content>"
          setBlog(html);
        }}
      />

      {/* Debug preview — shows the current blog state */}
      {blog && (
        <details className="rounded-lg border border-zinc-200 p-3 text-xs dark:border-zinc-700">
          <summary className="cursor-pointer font-medium text-zinc-500">
            blog state (HTML)
          </summary>
          <pre className="mt-2 overflow-auto whitespace-pre-wrap break-all text-zinc-400">
            {blog}
          </pre>
        </details>
      )}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div className="relative flex min-h-screen items-center justify-center bg-white p-8 text-[#1c1e21] dark:bg-zinc-900 dark:text-[#e3e3e3]">
      <ThemeToggle />
      <Blog />
    </div>
  </React.StrictMode>,
);
