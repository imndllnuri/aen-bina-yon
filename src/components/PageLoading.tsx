/** What shows for the moment a page file is still arriving (see src/app/lazy-page.tsx). */
export function PageLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex min-h-[40vh] items-center justify-center">
      <span className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  )
}
