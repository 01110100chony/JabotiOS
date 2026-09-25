import { redirect } from "next/navigation";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/**
 * A rendered form owns its operation id. Retrying that same form submits the
 * same id, while a redirect renders a genuinely new operation with a new id.
 */
export function requiredClientOperationId(
  formData: FormData,
  errorPath: string,
): string {
  const value = formData.get("clientOperationId");
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    redirect(`${errorPath}?error=invalid_operation`);
  }
  return value;
}
