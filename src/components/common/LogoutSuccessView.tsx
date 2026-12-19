import React from 'react';
import { CheckCircle2 } from 'lucide-react';

export const LogoutSuccessView: React.FC = () => (
  <main
    role="status"
    aria-live="polite"
    className="select-none-ui flex h-[100dvh] w-full items-center justify-center bg-[#111216] p-5 font-sans antialiased"
  >
    <div className="button-success-enter w-full max-w-sm rounded-[28px] border border-stone-200 bg-[#F5F6F9] px-7 py-9 text-center shadow-2xl">
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#087F5B]/10 text-[#087F5B]">
        <CheckCircle2 className="h-9 w-9" />
      </div>
      <h1 className="font-display text-xl font-bold text-[#172B4D]">Logged out successfully</h1>
      <p className="mt-2 text-sm text-slate-500">Redirecting you now...</p>
    </div>
  </main>
);
