/** The path readers a registry's parser shares, each throwing the registry's own error, which names the path. */
interface RegistryReaders {
  requireRecord: (value: unknown, path: string) => Record<string, unknown>;
  requireArray: (value: unknown, path: string) => unknown[];
  requireNonEmptyString: (value: unknown, path: string) => string;
  requireUniqueIds: (ids: readonly string[], path: string) => void;
  requireOneOf: <Member extends string>(value: unknown, members: readonly Member[], path: string) => Member;
  /** A mark that is `true` or left out. */
  requireMark: (value: unknown, path: string) => boolean;
}

export function registryReaders(RegistryError: new (message: string) => Error): RegistryReaders {
  return {
    requireRecord(value, path): Record<string, unknown> {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new RegistryError(`${path}: expected an object`);
      }
      return value as Record<string, unknown>;
    },
    requireArray(value, path): unknown[] {
      if (!Array.isArray(value)) throw new RegistryError(`${path}: expected an array`);
      return value;
    },
    requireNonEmptyString(value, path): string {
      if (typeof value !== 'string' || value.length === 0) {
        throw new RegistryError(`${path}: expected a non-empty string`);
      }
      return value;
    },
    requireUniqueIds(ids, path): void {
      const seen = new Set<string>();
      for (const id of ids) {
        if (seen.has(id)) throw new RegistryError(`${path}: duplicate id "${id}"`);
        seen.add(id);
      }
    },
    requireOneOf<Member extends string>(value: unknown, members: readonly Member[], path: string): Member {
      if (!members.includes(value as Member)) throw new RegistryError(`${path}: expected one of ${members.join(', ')}`);
      return value as Member;
    },
    requireMark(value, path): boolean {
      if (value !== undefined && value !== true) throw new RegistryError(`${path}: expected true, or no key at all`);
      return value === true;
    },
  };
}
