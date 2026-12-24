export function Alert({ error }: { error: Error | null | undefined }) {
  if (!error) return null
  return (
    <p role="alert" className="mt-3 text-alert">
      {error.message}
    </p>
  )
}
