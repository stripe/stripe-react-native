/**
 * Allows using types that codegen doesn't support, which will be generated
 * as object, but keeping the TS type for type-checking.
 */
export type UnsafeObject<T> = T;
