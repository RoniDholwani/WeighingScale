import { StatusBadge } from "./StatusBadge";

export function Header() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">ScaleConnect</h1>
          <p className="text-sm text-slate-600">Electronic Weighing Scale Integration Tester</p>
        </div>
        <StatusBadge tone="success">Ready for Testing</StatusBadge>
      </div>
    </header>
  );
}
