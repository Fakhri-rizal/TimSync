import React from 'react';
import { Loader2 } from 'lucide-react';

export default function DashboardLoading() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-sm text-[#6B7280]">
      <Loader2 className="h-7 w-7 animate-spin text-[#1E3A5F]" />
      <p>Memuat halaman...</p>
    </div>
  );
}
