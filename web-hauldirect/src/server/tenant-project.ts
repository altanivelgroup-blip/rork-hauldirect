// Accept only a deliberately named, separate HaulDirect sandbox project.
export function isTenantSandboxProject(value: unknown): value is string {
  return typeof value === "string" && /^hauldirect-tenant-test-[a-z0-9]{1,8}$/.test(value);
}
