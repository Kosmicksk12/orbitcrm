import { Skeleton } from "@/components/ui/States";

export default function DashboardLoading() {
  return (
    <div aria-busy="true" aria-label="Cargando panel" className="mx-auto max-w-screen-2xl space-y-6 px-4 py-5 sm:px-6 sm:py-7 xl:px-8">
      <Skeleton className="h-40 rounded-2xl sm:h-36" />
      <Skeleton className="h-6 w-44" />
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  );
}
