export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-4 border-b border-line bg-surface px-4 py-5 dark:border-line-dark dark:bg-surface-dark sm:px-6 sm:py-6">
      <div className="min-w-0">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight tracking-tight text-ink dark:text-ink-dark sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-ink-muted dark:text-ink-dark-muted">{description}</p>
        )}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
