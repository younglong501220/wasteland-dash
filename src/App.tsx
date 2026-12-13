/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { DinoGame } from './components/DinoGame';

export default function App() {
  return (
    <div className="min-h-screen bg-[#f7f7f7] text-[#535353] flex flex-col items-center justify-center p-4 sm:p-8 font-mono select-none">
      <main data-lf="frame" className="w-full max-w-3xl flex flex-col items-center">
        <DinoGame />
      </main>
      <footer className="mt-8 text-center text-xs text-neutral-400 font-mono">
        Retro Endless Runner • Built with Canvas 2D & Web Audio API
      </footer>
    </div>
  );
}

