/**
 * Codegen reads this name as an object. The type argument stays for
 * TypeScript. It stays out of src/specs so the codegen parser never sees `T`.
 */
export type UnsafeObject<T> = T;
